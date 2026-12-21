import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { BackupDestination, BackupDestinationProvider } from "@prisma/client";
import { PrismaService } from "../../../common/services/prisma.service";
import { BackupService } from "../backup.service";
import { encryptForRecipient } from "./backup-encryption.util";
import { BackupDestinationAlertsService } from "./backup-destination-alerts.service";
import { BackupDestinationsService } from "./backup-destinations.service";
import { TenantBunnyError } from "./tenant-bunny-storage.client";
import { BackupGoogleDriveService } from "./backup-google-drive.service";
import {
  GoogleDriveError,
  driveFolderName,
} from "./tenant-google-drive.client";
import { BackupDropboxService, DROPBOX_FOLDER } from "./backup-dropbox.service";
import { DropboxError } from "./tenant-dropbox.client";
import { BackupS3Service } from "./backup-s3.service";
import { S3StorageError } from "./tenant-s3-storage.client";
import {
  BackupTenantFilesService,
  TenantFiles,
} from "./backup-tenant-files.service";
import { packFilesArchive } from "./backup-tenant-files.util";

export type DestinationRunTrigger = "SCHEDULED" | "MANUAL";

interface PreparedCopy {
  encrypted: Buffer;
  filename: string;
  backupId: string;
  tenantSlug: string;
}

/** Imágenes y adjuntos: el paquete se cifra solo si algún destino lo necesita. */
interface PreparedFiles {
  files: TenantFiles | null;
  /** Por qué no se pudieron preparar; la copia de datos sigue igual. */
  problem: string | null;
  encrypted?: Buffer;
  filename: string;
}

/** Más que la copia más lenta: pasado este tiempo, el bloqueo se considera huérfano. */
const LOCK_EXPIRES_MS = 2 * 60 * 60_000;
const RETRY_DELAYS_MS = [30_000, 2 * 60_000];

/**
 * Copia diaria en la cuenta de cada restaurante. Se hace la copia una vez, se
 * guarda primero en el Bunny de ChefChek (como cualquier otra) y después se
 * cifra y se sube a cada destino suyo (Bunny, Google Drive). Si falla uno, la
 * de ChefChek ya está hecha y los demás destinos siguen.
 */
@Injectable()
export class BackupDestinationRunnerService {
  private readonly logger = new Logger(BackupDestinationRunnerService.name);
  private cronRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly backups: BackupService,
    private readonly destinations: BackupDestinationsService,
    private readonly alerts: BackupDestinationAlertsService,
    private readonly drive: BackupGoogleDriveService,
    private readonly dropbox: BackupDropboxService,
    private readonly tenantFiles: BackupTenantFilesService,
    private readonly s3: BackupS3Service,
  ) {}

  // De madrugada en España, después del volcado del servidor (03:30 UTC).
  @Cron("15 5 * * *", { timeZone: "Europe/Madrid" })
  async runScheduled(): Promise<void> {
    // Fuera de producción no se sube nada a cuentas de restaurantes.
    if (process.env.NODE_ENV !== "production" || this.cronRunning) {
      return;
    }
    this.cronRunning = true;
    try {
      const pending = await this.prisma.backupDestination.findMany({
        where: { enabled: true, tenant: { isActive: true, deletedAt: null } },
        select: { tenantId: true },
        distinct: ["tenantId"],
        orderBy: { tenantId: "asc" },
      });
      // Uno detrás de otro: exportar un restaurante usa bastante memoria.
      for (const { tenantId } of pending) {
        await this.runForTenant(tenantId, null, "SCHEDULED").catch((error) =>
          this.logger.error(
            `Copia en la cuenta del restaurante ${tenantId} fallida: ${errorName(error)}`,
          ),
        );
      }
    } finally {
      this.cronRunning = false;
    }
  }

  /**
   * «Copiar ahora» en un solo destino: responde enseguida y la copia sigue en
   * segundo plano. Los demás destinos no se tocan.
   */
  async startManual(
    tenantId: string,
    userId: string | null,
    provider: BackupDestinationProvider,
  ): Promise<void> {
    const destinations = await this.lock(tenantId, provider);
    if (destinations.length === 0) {
      throw new BadRequestException(
        "Ya hay una copia en curso o ese destino no está conectado.",
      );
    }
    void this.runLocked(tenantId, destinations, userId, "MANUAL").catch(
      (error) => this.logger.error(`Copia manual fallida: ${errorName(error)}`),
    );
  }

  async runForTenant(
    tenantId: string,
    userId: string | null,
    trigger: DestinationRunTrigger,
  ): Promise<void> {
    const destinations = await this.lock(tenantId);
    if (destinations.length > 0) {
      await this.runLocked(tenantId, destinations, userId, trigger);
    }
  }

  /**
   * Bloqueo en BD: solo una copia a la vez por destino. Se bloquean a la vez
   * los destinos pedidos (todos, o solo `provider`) y se devuelven los que ha
   * bloqueado esta llamada.
   */
  private async lock(
    tenantId: string,
    provider?: BackupDestinationProvider,
  ): Promise<BackupDestination[]> {
    const now = new Date();
    const { count } = await this.prisma.backupDestination.updateMany({
      where: {
        tenantId,
        enabled: true,
        ...(provider ? { provider } : {}),
        OR: [
          { runningSince: null },
          { runningSince: { lt: new Date(now.getTime() - LOCK_EXPIRES_MS) } },
        ],
      },
      data: { runningSince: now, lastAttemptAt: now },
    });
    if (count === 0) {
      return [];
    }
    return this.prisma.backupDestination.findMany({
      where: {
        tenantId,
        enabled: true,
        runningSince: now,
        ...(provider ? { provider } : {}),
      },
      orderBy: { createdAt: "asc" },
    });
  }

  /**
   * Una sola exportación y un solo cifrado para todos los destinos. Cada
   * destino se sube por separado: si falla uno, los demás siguen.
   */
  private async runLocked(
    tenantId: string,
    destinations: BackupDestination[],
    userId: string | null,
    trigger: DestinationRunTrigger,
  ): Promise<void> {
    const uploads = await Promise.all(
      destinations.map((destination) =>
        this.prisma.backupDestinationUpload.create({
          data: {
            tenantId,
            destinationId: destination.id,
            provider: destination.provider,
            status: "RUNNING",
            trigger,
          },
        }),
      ),
    );
    let prepared: PreparedCopy & { files: PreparedFiles };
    try {
      prepared = await this.prepare(tenantId, userId, trigger, destinations);
    } catch (error) {
      await Promise.all(
        destinations.map((destination, i) =>
          this.finishFailed(destination, uploads[i].id, error),
        ),
      );
      throw error;
    }

    let failed: unknown = null;
    // Uno detrás de otro: así la memoria no se multiplica por destino.
    for (const [i, destination] of destinations.entries()) {
      try {
        await this.uploadTo(destination, uploads[i].id, prepared);
      } catch (error) {
        failed = error;
        await this.finishFailed(destination, uploads[i].id, error);
      }
    }
    if (failed) {
      throw failed;
    }
  }

  private async prepare(
    tenantId: string,
    userId: string | null,
    trigger: DestinationRunTrigger,
    destinations: BackupDestination[],
  ): Promise<PreparedCopy & { files: PreparedFiles }> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { slug: true },
    });
    const recipient = await this.destinations.requireRecipient(tenantId);
    const exported = await this.backups.exportTenantNow(
      tenantId,
      tenant?.slug ?? null,
      userId,
      trigger === "SCHEDULED" ? "AUTO_SCHEDULED" : "MANUAL",
      "Copia para la cuenta del restaurante",
    );
    const encrypted = await encryptForRecipient(exported.content, recipient);
    const files = await this.prepareFiles(
      tenantId,
      exported.content,
      exported.filename,
      recipient,
      destinations,
    );
    return {
      encrypted,
      filename: `${exported.filename}.age`,
      backupId: exported.backupId,
      tenantSlug: tenant?.slug ?? tenantId,
      files,
    };
  }

  private async prepareFiles(
    tenantId: string,
    exportedGz: Buffer,
    exportedName: string,
    recipient: string,
    destinations: BackupDestination[],
  ): Promise<PreparedFiles> {
    // Mismo nombre que la copia de datos del mismo momento.
    const filename = `${exportedName.replace(/\.json\.gz$/, "")}_archivos.json.gz.age`;
    try {
      const files = await this.tenantFiles.collect(tenantId, exportedGz);
      const needed =
        files !== null &&
        files.archive.files.length > 0 &&
        destinations.some((d) => d.filesFingerprint !== files.fingerprint);
      return {
        files,
        problem: null,
        filename,
        encrypted: needed
          ? await encryptForRecipient(
              await packFilesArchive(files.archive),
              recipient,
            )
          : undefined,
      };
    } catch (error) {
      this.logger.warn(
        `Imágenes del restaurante ${tenantId} sin preparar: ${errorName(error)}`,
      );
      return {
        files: null,
        problem: `Las imágenes y adjuntos no se han copiado. ${publicReason(error)}`,
        filename,
      };
    }
  }

  private async uploadTo(
    destination: BackupDestination,
    uploadId: string,
    prepared: PreparedCopy & { files: PreparedFiles },
  ): Promise<void> {
    const { encrypted, filename, backupId, tenantSlug } = prepared;
    const { storageKey, sha256 } = await this.put(
      destination,
      tenantSlug,
      filename,
      encrypted,
    );
    await this.prisma.backupDestinationUpload.update({
      where: { id: uploadId },
      data: {
        status: "COMPLETED",
        backupId,
        storageKey,
        sizeBytes: BigInt(encrypted.length),
        sha256,
        completedAt: new Date(),
      },
    });
    // Los datos ya están a salvo: un problema con los archivos se avisa
    // como error del destino, pero no anula la copia de datos.
    const filesProblem = await this.uploadFiles(
      destination,
      tenantSlug,
      prepared.files,
    );
    await this.release(destination.id, {
      lastSuccessAt: new Date(),
      lastError: filesProblem,
    });
    if (filesProblem && !destination.lastError) {
      await this.alerts.uploadFailed(
        destination.tenantId,
        destination.provider,
        filesProblem,
      );
    } else if (!filesProblem && destination.lastError) {
      await this.alerts.uploadRecovered(
        destination.tenantId,
        destination.provider,
      );
    }
  }

  /**
   * Sube el paquete de imágenes y adjuntos si cambió desde la última vez.
   * Cada paquete lleva fecha: nunca se sobrescribe ni se borra uno anterior,
   * así que un archivo borrado en ChefChek sigue en los paquetes antiguos.
   */
  private async uploadFiles(
    destination: BackupDestination,
    tenantSlug: string,
    prepared: PreparedFiles,
  ): Promise<string | null> {
    const { files, problem } = prepared;
    if (problem || !files) {
      return problem;
    }
    if (
      prepared.encrypted &&
      destination.filesFingerprint !== files.fingerprint
    ) {
      try {
        await this.put(
          destination,
          tenantSlug,
          prepared.filename,
          prepared.encrypted,
        );
      } catch (error) {
        return `Las imágenes y adjuntos no se han copiado. ${publicReason(error)}`;
      }
      await this.prisma.backupDestination.updateMany({
        where: { id: destination.id },
        data: { filesFingerprint: files.fingerprint },
      });
    }
    return files.warning;
  }

  private async put(
    destination: BackupDestination,
    tenantSlug: string,
    filename: string,
    content: Buffer,
  ): Promise<{ storageKey: string; sha256: string }> {
    if (destination.provider === "GOOGLE_DRIVE") {
      const client = this.drive.clientFor(destination);
      const folderId = this.drive.folderOf(destination);
      const result = await withRetries(() =>
        client.upload(filename, folderId, content),
      );
      return {
        storageKey: `${driveFolderName(tenantSlug)}/${filename}`,
        sha256: result.sha256,
      };
    }
    if (destination.provider === "DROPBOX") {
      const client = this.dropbox.clientFor(destination);
      const path = `${DROPBOX_FOLDER}/${filename}`;
      const result = await withRetries(() => client.upload(path, content));
      return { storageKey: `Dropbox${result.path}`, sha256: result.sha256 };
    }
    const client =
      destination.provider === "S3"
        ? this.s3.clientFor(destination)
        : this.destinations.clientFor(destination);
    // Nombre con fecha y hora: nunca se sobrescribe una copia anterior.
    const month = new Date().toISOString().slice(0, 7);
    const storageKey = `chefchek-copias/${month}/${filename}`;
    const { sha256 } = await withRetries(() =>
      client.upload(storageKey, content),
    );
    return { storageKey, sha256 };
  }

  private async finishFailed(
    destination: BackupDestination,
    uploadId: string,
    error: unknown,
  ): Promise<void> {
    const reason = publicReason(error);
    await this.prisma.backupDestinationUpload.update({
      where: { id: uploadId },
      data: { status: "FAILED", errorMessage: reason, completedAt: new Date() },
    });
    await this.release(destination.id, { lastError: reason });
    // Un aviso por racha de fallos, no uno cada noche.
    if (!destination.lastError) {
      await this.alerts.uploadFailed(
        destination.tenantId,
        destination.provider,
        reason,
      );
    }
  }

  private async release(
    destinationId: string,
    data: { lastSuccessAt?: Date; lastError: string | null },
  ): Promise<void> {
    // updateMany: si se desconectó durante la copia, no hay nada que soltar.
    await this.prisma.backupDestination.updateMany({
      where: { id: destinationId },
      data: { ...data, runningSince: null },
    });
  }
}

/** Reintenta los cortos de red y los errores del servidor, no los de acceso. */
async function withRetries<T>(task: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      const status =
        error instanceof TenantBunnyError ||
        error instanceof GoogleDriveError ||
        error instanceof DropboxError ||
        error instanceof S3StorageError
          ? error.status
          : undefined;
      const accessLost =
        (error instanceof GoogleDriveError || error instanceof DropboxError) &&
        error.needsReconnect;
      const retryable =
        !accessLost &&
        (status === undefined || status === 429 || status >= 500);
      if (!retryable || attempt >= RETRY_DELAYS_MS.length) {
        throw error;
      }
      await new Promise((resolve) =>
        setTimeout(resolve, RETRY_DELAYS_MS[attempt]),
      );
    }
  }
}

/** Texto que se guarda y se enseña: nunca cabeceras ni contraseñas. */
function publicReason(error: unknown): string {
  if (
    error instanceof TenantBunnyError ||
    error instanceof GoogleDriveError ||
    error instanceof DropboxError ||
    error instanceof S3StorageError ||
    error instanceof BadRequestException
  ) {
    return error.message;
  }
  return "No se pudo hacer la copia. Se volverá a intentar en la próxima copia.";
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "error";
}
