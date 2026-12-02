import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { createHash } from "node:crypto";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { PrismaService } from "../../common/services/prisma.service";
import { BunnyStorageService } from "../../common/bunny/bunny-storage.service";
import { Backup, BackupType, Prisma } from "@prisma/client";
import {
  BACKUP_DIR,
  BACKUP_SCHEMA_VERSION,
  STALE_AFTER_MS,
} from "./backup.constants";
import { unpackBackup } from "./backup-archive.util";
import { BackupExportService } from "./backup-export.service";
import { BackupRestoreService } from "./backup-restore.service";
import { BackupIntrospectionService } from "./backup-introspection.service";
import { BackupProgressRegistry } from "./backup-progress.registry";
import { BackupFileMeta, BackupPayload, BackupScope } from "./dto/backup.dto";

@Injectable()
export class BackupService {
  private readonly logger = new Logger(BackupService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly exportService: BackupExportService,
    private readonly restoreService: BackupRestoreService,
    private readonly introspection: BackupIntrospectionService,
    private readonly progress: BackupProgressRegistry,
    private readonly bunny: BunnyStorageService,
  ) {}

  // ───────────────────────────────────────────────────────── EXPORT

  /** Crea la fila de backup y dispara la generación asíncrona (fire-and-forget). */
  async createExport(
    scope: BackupScope,
    tenantId: string | null,
    tenantSlug: string | null,
    userId: string | null,
    notes?: string,
  ): Promise<{ id: string; status: string }> {
    const backup = await this.prisma.backup.create({
      data: {
        tenantId: scope === "TENANT" ? tenantId : null,
        scope,
        kind: "EXPORT",
        type: "MANUAL",
        status: "PENDING",
        format: "json",
        schemaVersion: BACKUP_SCHEMA_VERSION,
        createdBy: userId,
        notes,
      },
    });
    this.progress.set(backup.id, {
      status: "PENDING",
      progress: 0,
      step: "En cola",
    });
    // No se await: el request devuelve el id y el frontend hace polling.
    void this.runExport(backup.id, scope, tenantId, tenantSlug, userId).catch(
      (e) => this.logger.error(`runExport unhandled: ${e?.message ?? e}`),
    );
    return { id: backup.id, status: "PENDING" };
  }

  private async runExport(
    backupId: string,
    scope: BackupScope,
    tenantId: string | null,
    tenantSlug: string | null,
    userId: string | null,
  ): Promise<void> {
    try {
      this.progress.set(backupId, {
        status: "RUNNING",
        progress: 0,
        step: "Iniciando",
      });
      await this.prisma.backup.update({
        where: { id: backupId },
        data: { status: "RUNNING" },
      });

      const result = await this.exportService.run(
        backupId,
        scope,
        tenantId,
        tenantSlug,
      );

      await this.prisma.backup.update({
        where: { id: backupId },
        data: {
          status: "COMPLETED",
          filename: result.filename,
          storageKey: result.storageKey,
          fileSizeBytes: BigInt(result.sizeBytes),
          rowCount: result.rowCount,
          checksum: result.checksum,
          completedAt: new Date(),
        },
      });
      this.progress.set(backupId, {
        status: "COMPLETED",
        progress: 100,
        step: "Completado",
      });
      await this.audit(tenantId, userId, "BACKUP_EXPORT", backupId, {
        scope,
        rowCount: result.rowCount,
      });
    } catch (e) {
      await this.fail(backupId, e);
    }
  }

  /**
   * Copia del restaurante hecha en el momento, guardada como las demás en el
   * Bunny de ChefChek. Devuelve el archivo para enviarlo además a la cuenta
   * del restaurante.
   */
  async exportTenantNow(
    tenantId: string,
    tenantSlug: string | null,
    userId: string | null,
    type: BackupType,
    notes: string,
  ): Promise<{ backupId: string; filename: string; content: Buffer }> {
    const backup = await this.prisma.backup.create({
      data: {
        tenantId,
        scope: "TENANT",
        kind: "EXPORT",
        type,
        status: "RUNNING",
        format: "json",
        schemaVersion: BACKUP_SCHEMA_VERSION,
        createdBy: userId,
        notes,
      },
    });
    try {
      const result = await this.exportService.run(
        backup.id,
        "TENANT",
        tenantId,
        tenantSlug,
      );
      await this.prisma.backup.update({
        where: { id: backup.id },
        data: {
          status: "COMPLETED",
          filename: result.filename,
          storageKey: result.storageKey,
          fileSizeBytes: BigInt(result.sizeBytes),
          rowCount: result.rowCount,
          checksum: result.checksum,
          completedAt: new Date(),
        },
      });
      this.progress.clear(backup.id);
      return {
        backupId: backup.id,
        filename: result.filename,
        content: result.content,
      };
    } catch (e) {
      await this.fail(backup.id, e);
      throw e;
    }
  }

  // ───────────────────────────────────────────────────────── RESTORE

  /**
   * Restaura desde un payload (subido o leído de una copia existente). Crea
   * SIEMPRE un auto-backup previo (anchor de rollback) antes de mutar; si ese
   * snapshot falla, aborta sin tocar nada. La restauración mutante corre async.
   */
  async restoreFromPayload(
    payload: BackupPayload,
    scope: BackupScope,
    tenantId: string | null,
    tenantSlug: string | null,
    userId: string | null,
    sourceBackupId?: string | null,
    notes?: string,
    includeEvidenceTables = false,
  ): Promise<{ id: string; preBackupId: string; status: string }> {
    this.validatePayload(payload, scope, tenantId);
    await this.restoreService.assertRestorable(
      payload,
      scope,
      tenantId,
      includeEvidenceTables,
    );

    // 1) Auto-backup previo obligatorio (síncrono: debe completar antes de mutar).
    const preBackup = await this.prisma.backup.create({
      data: {
        tenantId: scope === "TENANT" ? tenantId : null,
        scope,
        kind: "EXPORT",
        type: "AUTO_PRE_RESTORE",
        status: "RUNNING",
        format: "json",
        schemaVersion: BACKUP_SCHEMA_VERSION,
        createdBy: userId,
        notes: "Auto-backup previo a restauración",
      },
    });
    try {
      const pre = await this.exportService.run(
        preBackup.id,
        scope,
        tenantId,
        tenantSlug,
      );
      await this.prisma.backup.update({
        where: { id: preBackup.id },
        data: {
          status: "COMPLETED",
          filename: pre.filename,
          storageKey: pre.storageKey,
          fileSizeBytes: BigInt(pre.sizeBytes),
          rowCount: pre.rowCount,
          checksum: pre.checksum,
          completedAt: new Date(),
        },
      });
    } catch (e) {
      await this.prisma.backup.update({
        where: { id: preBackup.id },
        data: {
          status: "FAILED",
          errorMessage: String(e?.message ?? e).slice(0, 2000),
        },
      });
      throw new BadRequestException(
        "No se pudo crear el auto-backup previo; restauración abortada por seguridad.",
      );
    }

    // 2) Job de restauración (async).
    const job = await this.prisma.backup.create({
      data: {
        tenantId: scope === "TENANT" ? tenantId : null,
        scope,
        kind: "RESTORE",
        type: "MANUAL",
        status: "PENDING",
        schemaVersion: BACKUP_SCHEMA_VERSION,
        createdBy: userId,
        sourceBackupId: sourceBackupId ?? preBackup.id,
        notes,
      },
    });
    this.progress.set(job.id, {
      status: "PENDING",
      progress: 0,
      step: "En cola",
    });
    void this.runRestore(
      job.id,
      payload,
      scope,
      tenantId,
      userId,
      includeEvidenceTables,
    ).catch((e) =>
      this.logger.error(`runRestore unhandled: ${e?.message ?? e}`),
    );
    return { id: job.id, preBackupId: preBackup.id, status: "PENDING" };
  }

  private async runRestore(
    jobId: string,
    payload: BackupPayload,
    scope: BackupScope,
    tenantId: string | null,
    userId: string | null,
    includeEvidenceTables = false,
  ): Promise<void> {
    try {
      this.progress.set(jobId, {
        status: "RUNNING",
        progress: 0,
        step: "Iniciando restauración",
      });
      await this.prisma.backup.update({
        where: { id: jobId },
        data: { status: "RUNNING" },
      });

      const { insertedRows } = await this.restoreService.run(
        jobId,
        payload,
        scope,
        tenantId,
        includeEvidenceTables,
      );

      await this.prisma.backup.update({
        where: { id: jobId },
        data: {
          status: "COMPLETED",
          rowCount: insertedRows,
          completedAt: new Date(),
        },
      });
      this.progress.set(jobId, {
        status: "COMPLETED",
        progress: 100,
        step: "Restauración completada",
      });
      await this.audit(tenantId, userId, "BACKUP_RESTORE", jobId, {
        scope,
        insertedRows,
      });
    } catch (e) {
      await this.fail(jobId, e);
    }
  }

  /** Lee el .json de una copia existente y la restaura. */
  async restoreFromExisting(
    backupId: string,
    scope: BackupScope,
    tenantId: string | null,
    tenantSlug: string | null,
    userId: string | null,
    notes?: string,
    includeEvidenceTables = false,
  ): Promise<{ id: string; preBackupId: string; status: string }> {
    const backup = await this.getOne(backupId, scope, tenantId);
    if (
      backup.kind !== "EXPORT" ||
      backup.status !== "COMPLETED" ||
      (!backup.filename && !backup.storageKey)
    ) {
      throw new BadRequestException(
        "La copia no está disponible para restaurar.",
      );
    }
    const json = await this.readBackupJson(backup);
    this.assertChecksum(json, backup.checksum);
    const payload = this.parseJson(json);
    return this.restoreFromPayload(
      payload,
      scope,
      tenantId,
      tenantSlug,
      userId,
      backupId,
      notes,
      includeEvidenceTables,
    );
  }

  // ───────────────────────────────────────────────────────── READ / DELETE

  /** Lista las copias EXPORT (manuales + auto-pre-restore) del ámbito. */
  async list(
    scope: BackupScope,
    tenantId: string | null,
  ): Promise<BackupFileMeta[]> {
    await this.reconcileStale();
    const rows = await this.prisma.backup.findMany({
      where: {
        kind: "EXPORT",
        ...(scope === "TENANT" ? { tenantId } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return rows.map((r) => this.toMeta(r));
  }

  async getOne(
    id: string,
    scope: BackupScope,
    tenantId: string | null,
  ): Promise<Backup> {
    const row = await this.prisma.backup.findUnique({ where: { id } });
    if (!row) {
      throw new NotFoundException("Copia no encontrada.");
    }
    // Aislamiento por tenant: no filtrar la existencia (no leak).
    if (scope === "TENANT" && row.tenantId !== tenantId) {
      throw new NotFoundException("Copia no encontrada.");
    }
    return row;
  }

  /** Estado en vivo de un job (export o restore) para el polling del frontend. */
  async getJobStatus(
    id: string,
    scope: BackupScope,
    tenantId: string | null,
  ): Promise<{
    id: string;
    status: string;
    progress: number;
    step: string;
    error: string | null;
    kind: string;
    scope: string;
  }> {
    const row = await this.getOne(id, scope, tenantId);
    const reg = this.progress.get(id);
    if (reg) {
      return {
        id,
        status: reg.status,
        progress: reg.progress,
        step: reg.step,
        error: reg.error ?? null,
        kind: row.kind,
        scope: row.scope,
      };
    }
    return {
      id,
      status: row.status,
      progress: row.status === "COMPLETED" ? 100 : 0,
      step:
        row.status === "COMPLETED"
          ? "Completado"
          : row.status === "FAILED"
            ? "Falló"
            : "",
      error: row.errorMessage,
      kind: row.kind,
      scope: row.scope,
    };
  }

  async deleteBackup(
    id: string,
    scope: BackupScope,
    tenantId: string | null,
    userId: string | null,
  ): Promise<void> {
    const row = await this.getOne(id, scope, tenantId);
    try {
      if (row.storageKey && this.bunny.backupsEnabled) {
        await this.bunny.deleteBackup(row.storageKey);
      } else if (row.filename) {
        await unlink(this.filepathOf(row));
      }
    } catch {
      // archivo ya ausente: no bloquear el borrado del registro
    }
    await this.prisma.backup.delete({ where: { id } });
    this.progress.clear(id);
    await this.audit(row.tenantId, userId, "BACKUP_DELETE", id, { scope });
  }

  /** Ruta absoluta del archivo local de una copia (fallback sin Bunny). */
  filepathOf(row: Backup): string {
    const dir = row.scope === "GLOBAL" ? "global" : (row.tenantId ?? "unknown");
    return join(process.cwd(), BACKUP_DIR, dir, row.filename ?? "");
  }

  /**
   * Contenido JSON de una copia: de la Storage Zone privada de Bunny si tiene
   * `storageKey`, o del disco local en caso contrario. Carga el export entero en
   * memoria — usar solo para restaurar (que necesita el string completo).
   */
  async readBackupJson(row: Backup): Promise<string> {
    if (row.storageKey && this.bunny.backupsEnabled) {
      return this.unpack(await this.bunny.downloadBackup(row.storageKey));
    }
    const { readFile } = await import("node:fs/promises");
    return this.unpack(await readFile(this.filepathOf(row)));
  }

  /**
   * Stream de descarga de una copia + nombre de fichero sugerido. Para el
   * endpoint de descarga: hace pipe sin cargar el export completo en heap
   * (los backups GLOBAL pueden ser de cientos de MB).
   */
  async openBackupDownload(
    row: Backup,
  ): Promise<{ stream: Readable; filename: string; contentType: string }> {
    const filename = row.filename ?? `backup-${row.id}.json`;
    const contentType = filename.endsWith(".gz")
      ? "application/gzip"
      : "application/json; charset=utf-8";
    if (row.storageKey && this.bunny.backupsEnabled) {
      return {
        stream: await this.bunny.openBackupStream(row.storageKey),
        filename,
        contentType,
      };
    }
    const { createReadStream } = await import("node:fs");
    return {
      stream: createReadStream(this.filepathOf(row)),
      filename,
      contentType,
    };
  }

  // ───────────────────────────────────────────────────────── HELPERS

  /** Lee un archivo de copia subido por el usuario (.json o .json.gz). */
  async parseUpload(content: Buffer): Promise<BackupPayload> {
    return this.parseJson(await this.unpack(content));
  }

  private async unpack(content: Buffer): Promise<string> {
    try {
      return (await unpackBackup(content)).toString("utf8");
    } catch (e) {
      this.logger.warn(`No se pudo abrir la copia: ${(e as Error).message}`);
      throw new BadRequestException(
        "No se pudo abrir la copia: el archivo está dañado o es demasiado grande.",
      );
    }
  }

  /** Rechaza una copia guardada cuyo contenido cambió desde que se creó. */
  private assertChecksum(json: string, expected: string | null): void {
    if (!expected) {
      return;
    }
    const actual = createHash("sha256").update(json, "utf8").digest("hex");
    if (actual !== expected) {
      throw new BadRequestException(
        "La copia está dañada o se ha modificado; no se ha restaurado nada.",
      );
    }
  }

  parseJson(raw: string): BackupPayload {
    try {
      return JSON.parse(raw) as BackupPayload;
    } catch {
      throw new BadRequestException("El archivo no es un JSON válido.");
    }
  }

  private validatePayload(
    payload: BackupPayload,
    scope: BackupScope,
    tenantId: string | null,
  ): void {
    if (!payload?.meta || !payload?.data) {
      throw new BadRequestException("Estructura de copia inválida.");
    }
    if (payload.meta.schemaVersion > BACKUP_SCHEMA_VERSION) {
      throw new BadRequestException(
        `La copia es de schema v${payload.meta.schemaVersion}; esta aplicación es v${BACKUP_SCHEMA_VERSION}. Actualiza antes de restaurar.`,
      );
    }
    if (payload.meta.scope !== scope) {
      throw new BadRequestException(
        `La copia es de ámbito ${payload.meta.scope}; no coincide con el ámbito ${scope}.`,
      );
    }
    // Evita restaurar en un tenant una copia de otro (subida manual maliciosa).
    if (
      scope === "TENANT" &&
      payload.meta.tenantId &&
      payload.meta.tenantId !== tenantId
    ) {
      throw new BadRequestException(
        "La copia pertenece a otro tenant; no se puede restaurar aquí.",
      );
    }
  }

  /** Marca como FAILED los jobs RUNNING antiguos (proceso reiniciado a mitad). */
  private async reconcileStale(): Promise<void> {
    const cutoff = new Date(Date.now() - STALE_AFTER_MS);
    await this.prisma.backup.updateMany({
      where: { status: "RUNNING", createdAt: { lt: cutoff } },
      data: {
        status: "FAILED",
        errorMessage: "Job interrumpido (reinicio de proceso).",
        completedAt: new Date(),
      },
    });
  }

  private async fail(id: string, e: unknown): Promise<void> {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 2000);
    this.logger.error(`Job ${id} failed: ${msg}`);
    this.progress.set(id, {
      status: "FAILED",
      progress: 0,
      step: "Falló",
      error: msg,
    });
    try {
      await this.prisma.backup.update({
        where: { id },
        data: { status: "FAILED", errorMessage: msg, completedAt: new Date() },
      });
    } catch {
      // si la fila ya no existe, nada que hacer
    }
  }

  private async audit(
    tenantId: string | null,
    userId: string | null,
    action: string,
    entityId: string,
    details: Record<string, unknown>,
  ): Promise<void> {
    if (!tenantId || !userId) {
      return;
    }
    try {
      await this.prisma.auditLog.create({
        data: {
          tenantId,
          userId,
          action,
          entityType: "Backup",
          entityId,
          details: details as Prisma.InputJsonValue,
        },
      });
    } catch (e) {
      this.logger.warn(`audit log falló: ${(e as Error).message}`);
    }
  }

  /** BigInt -> string para que la respuesta sea JSON-serializable. */
  private toMeta(r: Backup): BackupFileMeta {
    return {
      id: r.id,
      scope: r.scope,
      status: r.status,
      kind: r.kind,
      type: r.type,
      format: r.format,
      filename: r.filename,
      fileSizeBytes: r.fileSizeBytes ? r.fileSizeBytes.toString() : null,
      rowCount: r.rowCount,
      checksum: r.checksum,
      schemaVersion: r.schemaVersion,
      sourceBackupId: r.sourceBackupId,
      notes: r.notes,
      errorMessage: r.errorMessage,
      createdAt: r.createdAt.toISOString(),
      completedAt: r.completedAt ? r.completedAt.toISOString() : null,
    };
  }
}
