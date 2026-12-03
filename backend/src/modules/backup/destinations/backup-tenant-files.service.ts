import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { BunnyStorageService } from "../../../common/bunny/bunny-storage.service";
import {
  PRIVATE_ATTACHMENTS_DIR,
  isOwnAttachment,
} from "../../../common/utils/store-private-attachment.util";
import { MAX_BACKUP_JSON_BYTES } from "../backup-archive.util";
import {
  ArchivedFile,
  FILES_ARCHIVE_FORMAT,
  FilesArchive,
  MAX_TENANT_FILES_BYTES,
  StoredFileRef,
  contentTypeOf,
  filesFingerprint,
  findFileReferences,
  isPublicFileKey,
  sha256Hex,
  unpackFilesArchive,
} from "./backup-tenant-files.util";

const gunzipAsync = promisify(gunzip);

/** Imágenes y adjuntos de un restaurante, listos para copiarlos. */
export interface TenantFiles {
  archive: FilesArchive;
  fingerprint: string;
  /** Algo que contar al restaurante aunque la copia salga bien. */
  warning: string | null;
}

export interface FilesRestoreSummary {
  restored: number;
  alreadyPresent: number;
  skipped: number;
}

/**
 * Segunda copia de las imágenes y los adjuntos de cada restaurante. Los
 * archivos se buscan en su propia copia de datos, nunca recorriendo carpetas
 * compartidas: las imágenes de todos los restaurantes están mezcladas.
 */
@Injectable()
export class BackupTenantFilesService {
  private readonly logger = new Logger(BackupTenantFilesService.name);

  constructor(private readonly bunny: BunnyStorageService) {}

  /** `null` si el restaurante no tiene archivos propios. */
  async collect(
    tenantId: string,
    exportedGz: Buffer,
  ): Promise<TenantFiles | null> {
    const json = (
      await gunzipAsync(exportedGz, { maxOutputLength: MAX_BACKUP_JSON_BYTES })
    ).toString("utf8");
    const refs = findFileReferences(
      json,
      tenantId,
      process.env.BUNNY_CDN_URL ?? "",
    );
    if (refs.length === 0) {
      return null;
    }
    const files: ArchivedFile[] = [];
    const missing: StoredFileRef[] = [];
    let total = 0;
    for (const ref of refs) {
      const data = await this.read(ref);
      if (!data) {
        missing.push(ref);
        continue;
      }
      total += data.length;
      if (total > MAX_TENANT_FILES_BYTES) {
        throw new BadRequestException(
          "Las imágenes y adjuntos ocupan más de 200 MB y no se han copiado. Avisa a ChefChek.",
        );
      }
      files.push({
        ...ref,
        sha256: sha256Hex(data),
        size: data.length,
        data: data.toString("base64"),
      });
    }
    if (missing.length > 0) {
      this.logger.warn(
        `Restaurante ${tenantId}: faltan ${missing.length} archivo(s) en el almacenamiento.`,
      );
    }
    return {
      archive: {
        format: FILES_ARCHIVE_FORMAT,
        version: 1,
        tenantId,
        createdAt: new Date().toISOString(),
        files,
        missing,
      },
      fingerprint: filesFingerprint(files, missing),
      warning:
        missing.length > 0
          ? `Faltan ${missing.length} imagen(es) o adjunto(s) en ChefChek; el resto se ha copiado.`
          : null,
    };
  }

  /**
   * Devuelve a ChefChek los archivos que falten. Nunca sobrescribe uno que ya
   * existe (la ruta podría ser de otro restaurante) y los adjuntos privados
   * solo vuelven si son de este restaurante.
   */
  async restore(
    tenantId: string,
    decrypted: Buffer,
  ): Promise<FilesRestoreSummary> {
    const archive = await unpackFilesArchive(decrypted);
    if (!archive) {
      throw new BadRequestException(
        "El archivo no es una copia de imágenes y adjuntos de ChefChek.",
      );
    }
    const summary: FilesRestoreSummary = {
      restored: 0,
      alreadyPresent: 0,
      skipped: 0,
    };
    for (const file of archive.files) {
      const data = Buffer.from(file.data ?? "", "base64");
      const valid =
        (file.kind === "public"
          ? isPublicFileKey(file.key)
          : file.kind === "private" && isOwnAttachment(file.key, tenantId)) &&
        sha256Hex(data) === file.sha256;
      if (!valid) {
        summary.skipped += 1;
        continue;
      }
      if (await this.read(file)) {
        summary.alreadyPresent += 1;
        continue;
      }
      await this.write(file, data);
      summary.restored += 1;
    }
    return summary;
  }

  private async read(ref: StoredFileRef): Promise<Buffer | null> {
    if (ref.kind === "public") {
      return this.bunny.imagesEnabled
        ? this.bunny.readImage(ref.key)
        : readLocal(path.join(process.cwd(), ref.key));
    }
    return this.bunny.backupsEnabled
      ? this.bunny.readPrivateFile(ref.key)
      : readLocal(path.join(process.cwd(), PRIVATE_ATTACHMENTS_DIR, ref.key));
  }

  private async write(ref: StoredFileRef, data: Buffer): Promise<void> {
    const type = contentTypeOf(ref.key);
    if (ref.kind === "public" && this.bunny.imagesEnabled) {
      await this.bunny.uploadImage(ref.key, data, type);
    } else if (ref.kind === "private" && this.bunny.backupsEnabled) {
      await this.bunny.uploadPrivateFile(ref.key, data, type);
    } else {
      const base =
        ref.kind === "public"
          ? process.cwd()
          : path.join(process.cwd(), PRIVATE_ATTACHMENTS_DIR);
      const target = path.join(base, ref.key);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, data);
    }
  }
}

async function readLocal(file: string): Promise<Buffer | null> {
  try {
    return await readFile(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return null;
    }
    throw error;
  }
}
