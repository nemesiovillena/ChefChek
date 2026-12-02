import { Injectable, Logger } from "@nestjs/common";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../common/services/prisma.service";
import { BunnyStorageService } from "../../common/bunny/bunny-storage.service";
import {
  BACKUP_DIR,
  BACKUP_SCHEMA_VERSION,
  BACKUP_STORAGE_PREFIX,
  BACKUP_TX_OPTIONS,
  GLOBAL_ONLY_TABLES,
} from "./backup.constants";
import { BackupArchiveWriter } from "./backup-archive.util";
import { BackupIntrospectionService } from "./backup-introspection.service";
import { BackupProgressRegistry } from "./backup-progress.registry";
import { buildScopeClause } from "./backup-scope.util";
import { quoteSqlIdent } from "./backup-sql-identifier.util";
import { BackupPayload, BackupScope } from "./dto/backup.dto";

/** Metadatos del snapshot ya guardado (el contenido no se retiene en memoria). */
export interface ExportResult {
  /** sha256 del JSON sin comprimir. */
  checksum: string;
  /** Tamaño del archivo comprimido guardado. */
  sizeBytes: number;
  rowCount: number;
  filename: string;
  /** Key en la Storage Zone de backups si se subió a Bunny; null si a disco. */
  storageKey: string | null;
  /** Tablas que NO se respaldaron por carecer de regla de scope. */
  coverageGap: string[];
  /** El .json.gz guardado, para enviarlo también a la cuenta del restaurante. */
  content: Buffer;
}

interface SnapshotResult {
  content: Buffer;
  checksum: string;
  rowCount: number;
  coverageGap: string[];
}

@Injectable()
export class BackupExportService {
  private readonly logger = new Logger(BackupExportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly introspection: BackupIntrospectionService,
    private readonly progress: BackupProgressRegistry,
    private readonly bunny: BunnyStorageService,
  ) {}

  /**
   * Genera el snapshot del scope/tenant indicado. Recorre todas las tablas
   * físicas, aplica el scope por tenant y escribe un .json.gz tabla a tabla
   * (sin tener nunca el JSON completo en memoria) con checksum sha256.
   * Todas las tablas se leen de una misma foto de la BD (REPEATABLE READ): sin
   * ella, una escritura a mitad de copia podría dejar hijos sin su padre y la
   * copia no se podría restaurar. El SQL crudo salta el middleware de
   * soft-delete, así que las filas en papelera (deletedAt) quedan incluidas.
   */
  async run(
    backupId: string,
    scope: BackupScope,
    tenantId: string | null,
    tenantSlug: string | null,
  ): Promise<ExportResult> {
    const exportedAt = new Date().toISOString();
    const snapshot = await this.prisma.$transaction(
      (tx) =>
        this.snapshot(tx, backupId, {
          schemaVersion: BACKUP_SCHEMA_VERSION,
          app: "chefchek",
          exportedAt,
          scope,
          tenantId,
          tenantSlug,
        }),
      {
        ...BACKUP_TX_OPTIONS,
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      },
    );
    // La subida va fuera de la transacción: una red lenta no la mantiene abierta.
    const { content, checksum, rowCount, coverageGap } = snapshot;

    const dir = scope === "GLOBAL" ? "global" : (tenantId ?? "unknown");
    const safeSlug = (tenantSlug ?? dir).replace(/[^a-zA-Z0-9-_]/g, "_");
    const ts = exportedAt.replace(/[:.]/g, "-");
    const filename = `${scope === "GLOBAL" ? "global" : safeSlug}_${ts}.json.gz`;

    // Zona privada de Bunny (sin Pull Zone) si está configurada; si no, disco
    // local — sin servir de forma estática (ver main.ts).
    let storageKey: string | null = null;
    if (this.bunny.backupsEnabled) {
      storageKey = `${BACKUP_STORAGE_PREFIX}/${dir}/${filename}`;
      await this.bunny.uploadPrivateFile(
        storageKey,
        content,
        "application/gzip",
      );
    } else {
      await mkdir(join(process.cwd(), BACKUP_DIR, dir), { recursive: true });
      await writeFile(join(process.cwd(), BACKUP_DIR, dir, filename), content);
    }

    if (coverageGap.length) {
      this.logger.warn(
        `Backup ${backupId}: ${coverageGap.length} tabla(s) sin regla de scope, omitidas: ${coverageGap.join(", ")}`,
      );
    }

    return {
      checksum,
      sizeBytes: content.length,
      rowCount,
      filename,
      storageKey,
      coverageGap,
      content,
    };
  }

  private async snapshot(
    tx: Prisma.TransactionClient,
    backupId: string,
    baseMeta: Omit<BackupPayload["meta"], "counts" | "coverageGap">,
  ): Promise<SnapshotResult> {
    const { scope, tenantId } = baseMeta;
    const tables = await this.introspection.getTables();
    const archive = new BackupArchiveWriter();
    const counts: Record<string, number> = {};
    const coverageGap: string[] = [];
    let rowCount = 0;

    for (let i = 0; i < tables.length; i++) {
      const table = tables[i];
      const scopeRes = await buildScopeClause(
        this.introspection,
        table,
        scope,
        tenantId,
      );

      if (scopeRes.skip) {
        // Sólo es brecha si la tabla no es global-only (ésas se excluyen a propósito)
        if (!GLOBAL_ONLY_TABLES.has(table)) {
          coverageGap.push(table);
        }
        continue;
      }

      const rows = scopeRes.whereText
        ? await tx.$queryRawUnsafe(
            `SELECT * FROM ${quoteSqlIdent(table)} WHERE ${scopeRes.whereText}`,
            ...scopeRes.params,
          )
        : await tx.$queryRawUnsafe(`SELECT * FROM ${quoteSqlIdent(table)}`);

      const list = rows as Record<string, unknown>[];
      await archive.writeTable(table, list);
      counts[table] = list.length;
      rowCount += list.length;

      this.progress.set(backupId, {
        status: "RUNNING",
        progress: Math.round(((i + 1) / tables.length) * 100),
        step: `Exportando ${table} (${list.length})`,
      });
    }

    const { content, checksum } = await archive.finish({
      ...baseMeta,
      counts,
      coverageGap,
    });
    return { content, checksum, rowCount, coverageGap };
  }
}
