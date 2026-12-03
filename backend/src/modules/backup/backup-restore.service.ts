import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../common/services/prisma.service";
import {
  BackupIntrospectionService,
  ColumnMeta,
} from "./backup-introspection.service";
import { BackupProgressRegistry } from "./backup-progress.registry";
import { buildScopeClause } from "./backup-scope.util";
import { quoteSqlIdent } from "./backup-sql-identifier.util";
import { assertTenantIsolation } from "./backup-tenant-isolation.util";
import { deserializeRow, deserializeValue } from "./backup.serializer";
import { BackupPayload, BackupScope } from "./dto/backup.dto";
import { BACKUP_TX_OPTIONS, isEvidenceTable } from "./backup.constants";
import {
  findTablesLosingData,
  getExposedTables,
} from "./backup-restore-guard.util";
import {
  restorePreservedRows,
  setAsidePreservedRows,
} from "./backup-preserved-rows.util";

/** Límite de parámetros por sentencia (Prisma admite 32767; usamos margen). */
const MAX_PARAMS_PER_STMT = 10_000;

@Injectable()
export class BackupRestoreService {
  private readonly logger = new Logger(BackupRestoreService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly introspection: BackupIntrospectionService,
    private readonly progress: BackupProgressRegistry,
  ) {}

  /**
   * Restaura un payload: deja el scope/tenant exactamente como en el snapshot.
   * Dentro de una transacción: borra las filas actuales (en orden FK inverso,
   * para respetar `Restrict`) y reinserta las del payload (en orden topológico,
   * padres antes que hijos). Las auto-referencias se insertan en dos fases.
   *
   * Sólo se tocan las tablas presentes en `payload.data`. Si una tabla que no
   * está en la copia tiene filas que dependen de lo que se va a borrar, se
   * cancela todo: la FK las borraría (o soltaría el enlace) sin poder reponerlas.
   *
   * Las tablas de evidencia inalterable (`checklist_*`/`sicted_*`, ver
   * {@link isEvidenceTable}) se excluyen SIEMPRE por defecto, aunque estén
   * presentes en el payload: restaurar un backup antiguo no debe pisar
   * evidencia generada después de esa copia. Pasar `includeEvidenceTables:
   * true` es la confirmación explícita para incluirlas de todas formas.
   */
  async run(
    restoreJobId: string,
    payload: BackupPayload,
    scope: BackupScope,
    tenantId: string | null,
    includeEvidenceTables = false,
  ): Promise<{ insertedRows: number }> {
    const { tablesToTouch, skippedEvidence } = await this.planTables(
      payload,
      includeEvidenceTables,
    );
    if (skippedEvidence.length > 0) {
      this.logger.warn(
        `Restore: omitiendo ${skippedEvidence.length} tabla(s) de evidencia por defecto: ${skippedEvidence.join(", ")}`,
      );
    }
    const totalSteps = tablesToTouch.length * 2; // delete + insert
    let step = 0;
    let insertedRows = 0;

    await this.prisma.$transaction(async (tx) => {
      // Si se van a tocar tablas de evidencia, levantar el escape del
      // trigger `forbid_mutation`/`forbid_mutation_after_seal` para esta
      // transacción (SET LOCAL: se resetea solo al terminar, sin fuga a
      // otras conexiones/transacciones del pool).
      if (includeEvidenceTables && tablesToTouch.some(isEvidenceTable)) {
        await tx.$executeRawUnsafe(
          `SET LOCAL chefchek.allow_evidence_purge = 'on'`,
        );
      }

      // Sin escrituras de otros usuarios mientras se reemplazan los datos:
      // sin este bloqueo, lo que guardasen entre la comprobación de abajo y el
      // borrado se perdería en cascada. Las lecturas siguen funcionando.
      const exposed = await getExposedTables(this.introspection, tablesToTouch);
      await this.lockTables(tx, [...tablesToTouch, ...exposed]);
      await this.assertNoDataLoss(tx, tablesToTouch, scope, tenantId);

      // Sesiones, avisos al móvil y destinos de copias no van en la copia: se
      // apartan para que restaurar no cierre la sesión de todo el restaurante.
      const preserved = await setAsidePreservedRows(
        tx,
        this.introspection,
        tablesToTouch,
      );

      // 1) DELETE en orden topológico inverso (hijos antes que padres).
      for (const table of [...tablesToTouch].reverse()) {
        const scopeRes = await buildScopeClause(
          this.introspection,
          table,
          scope,
          tenantId,
        );
        if (scopeRes.skip) {
          continue;
        }
        await this.deleteScoped(tx, table, scopeRes);
        step++;
        this.progress.set(restoreJobId, {
          status: "RUNNING",
          progress: Math.round((step / totalSteps) * 100),
          step: `Limpiando ${table}`,
        });
      }

      // 2) INSERT en orden topológico (padres antes que hijos).
      for (const table of tablesToTouch) {
        const rows = payload.data[table] ?? [];
        if (rows.length > 0) {
          const n = await this.insertRows(tx, table, rows);
          insertedRows += n;
        }
        step++;
        this.progress.set(restoreJobId, {
          status: "RUNNING",
          progress: Math.round((step / totalSteps) * 100),
          step: `Restaurando ${table} (${rows.length})`,
        });
      }

      await restorePreservedRows(tx, preserved);

      // 3) Una copia de restaurante no puede escribir fuera de él.
      if (scope === "TENANT") {
        await assertTenantIsolation(
          tx,
          this.introspection,
          payload,
          tablesToTouch,
          tenantId,
        );
      }
    }, BACKUP_TX_OPTIONS);

    return { insertedRows };
  }

  /**
   * Comprueba, sin modificar nada, que restaurar `payload` no destruiría datos
   * que la copia no puede reponer. Lanza un error legible si los hay.
   */
  async assertRestorable(
    payload: BackupPayload,
    scope: BackupScope,
    tenantId: string | null,
    includeEvidenceTables = false,
  ): Promise<void> {
    const { tablesToTouch } = await this.planTables(
      payload,
      includeEvidenceTables,
    );
    await this.assertNoDataLoss(this.prisma, tablesToTouch, scope, tenantId);
  }

  /** Tablas que se reemplazan (padres antes que hijos) y evidencia omitida. */
  private async planTables(
    payload: BackupPayload,
    includeEvidenceTables: boolean,
  ): Promise<{ tablesToTouch: string[]; skippedEvidence: string[] }> {
    const inBackup = new Set(Object.keys(payload.data));
    const order = await this.introspection.getInsertOrder();
    const candidates = order.filter((t) => inBackup.has(t));
    if (includeEvidenceTables) {
      return { tablesToTouch: candidates, skippedEvidence: [] };
    }
    return {
      tablesToTouch: candidates.filter((t) => !isEvidenceTable(t)),
      skippedEvidence: candidates.filter(isEvidenceTable),
    };
  }

  private async assertNoDataLoss(
    db: Pick<Prisma.TransactionClient, "$queryRawUnsafe">,
    tablesToTouch: string[],
    scope: BackupScope,
    tenantId: string | null,
  ): Promise<void> {
    const losing = await findTablesLosingData(
      db,
      this.introspection,
      tablesToTouch,
      scope,
      tenantId,
    );
    if (losing.length > 0) {
      throw new BadRequestException(
        `Restauración cancelada para no perder datos: esta copia está incompleta y no incluye ${losing.join(", ")}. No se ha cambiado nada.`,
      );
    }
  }

  private async lockTables(
    tx: Prisma.TransactionClient,
    tables: string[],
  ): Promise<void> {
    if (tables.length === 0) {
      return;
    }
    // Si otra operación larga retiene alguna tabla, fallar sin tocar nada en
    // vez de dejar a todos los usuarios esperando detrás.
    await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '30s'`);
    await tx.$executeRawUnsafe(
      `LOCK TABLE ${tables.map(quoteSqlIdent).join(", ")} IN SHARE ROW EXCLUSIVE MODE`,
    );
  }

  private async deleteScoped(
    tx: Prisma.TransactionClient,
    table: string,
    scopeRes: { whereText: string | null; params: unknown[] },
  ): Promise<void> {
    if (scopeRes.whereText) {
      await tx.$executeRawUnsafe(
        `DELETE FROM ${quoteSqlIdent(table)} WHERE ${scopeRes.whereText}`,
        ...scopeRes.params,
      );
    } else {
      await tx.$executeRawUnsafe(`DELETE FROM ${quoteSqlIdent(table)}`);
    }
  }

  /**
   * INSERT por lotes de las filas de una tabla, con casts por tipo de columna y
   * auto-referencias resueltas en dos fases (inserta a null, luego UPDATE) para
   * no depender del orden de filas en jerarquías (Category, KnowledgeCategory).
   */
  private async insertRows(
    tx: Prisma.TransactionClient,
    table: string,
    rows: Record<string, unknown>[],
  ): Promise<number> {
    const cols = await this.introspection.getColumns(table);
    const selfRefCols = new Set(
      await this.introspection.getSelfRefColumns(table),
    );

    // Fase A: insertar con auto-referencias a null.
    const batchSize = Math.max(
      1,
      Math.floor(MAX_PARAMS_PER_STMT / cols.length),
    );
    for (let i = 0; i < rows.length; i += batchSize) {
      const batch = rows.slice(i, i + batchSize).map((raw) => {
        // Por lotes: convertir la tabla entera duplicaría su memoria.
        const r = deserializeRow(raw);
        if (!selfRefCols.size) {
          return r;
        }
        const copy: Record<string, unknown> = { ...r };
        for (const c of selfRefCols) {
          copy[c] = null;
        }
        return copy;
      });
      await this.bulkInsert(tx, table, cols, batch);
    }

    // Fase B: restaurar las auto-referencias a su valor real.
    if (selfRefCols.size) {
      for (const r of rows) {
        for (const c of selfRefCols) {
          const val = deserializeValue(r[c]);
          if (val !== undefined && val !== null) {
            await tx.$executeRaw`UPDATE ${Prisma.raw(quoteSqlIdent(table))} SET ${Prisma.raw(quoteSqlIdent(c))} = ${val} WHERE ${Prisma.raw(`"id"`)} = ${r.id}`;
          }
        }
      }
    }
    return rows.length;
  }

  /** Construye y ejecuta un INSERT multi-fila con casts por columna. */
  private async bulkInsert(
    tx: Prisma.TransactionClient,
    table: string,
    cols: ColumnMeta[],
    rows: Record<string, unknown>[],
  ): Promise<void> {
    const colList = cols.map((c) => quoteSqlIdent(c.name)).join(", ");
    const valuesSql: string[] = [];
    const params: unknown[] = [];
    let p = 1;
    for (const row of rows) {
      const markers = cols.map((c) => {
        params.push(this.prepareParam(c, row[c.name]));
        return `$${p++}${this.introspection.castFor(c)}`;
      });
      valuesSql.push(`(${markers.join(", ")})`);
    }
    const sql = `INSERT INTO ${quoteSqlIdent(table)} (${colList}) VALUES ${valuesSql.join(", ")}`;
    await tx.$executeRawUnsafe(sql, ...params);
  }

  /**
   * Ajusta un valor al formato que espera `pg` según el tipo de columna:
   *  - jsonb/json: los objetos/array van como texto JSON (la BD hace el cast).
   *  - float4/float8: como texto, para conservar todos los dígitos.
   *  - arrays PG: se pasan como array nativo (pg los serializa).
   *  - resto: tal cual (Date/BigInt/number/string/boolean/null).
   */
  private prepareParam(col: ColumnMeta, value: unknown): unknown {
    if (value === undefined) {
      return null;
    }
    if (
      !col.isArray &&
      (col.udtName === "float8" || col.udtName === "float4") &&
      typeof value === "number"
    ) {
      return String(value);
    }
    if (!col.isArray && (col.udtName === "jsonb" || col.udtName === "json")) {
      if (typeof value === "object" && value !== null) {
        return JSON.stringify(value);
      }
    }
    return value;
  }
}
