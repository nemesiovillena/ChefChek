import { Prisma } from "@prisma/client";
import { BackupIntrospectionService } from "./backup-introspection.service";
import { PRESERVED_ON_RESTORE_TABLES } from "./backup.constants";
import { buildScopeClause } from "./backup-scope.util";
import { quoteSqlIdent } from "./backup-sql-identifier.util";
import { BackupScope } from "./dto/backup.dto";

type RawQueryClient = Pick<Prisma.TransactionClient, "$queryRawUnsafe">;

/** FKs desde tablas que la restauración NO repone hacia tablas que sí vacía. */
async function getExposedEdges(
  introspection: BackupIntrospectionService,
  tablesToTouch: string[],
) {
  const touched = new Set(tablesToTouch);
  return (await introspection.getFkEdges()).filter(
    (e) =>
      touched.has(e.toTable) &&
      !touched.has(e.fromTable) &&
      // Estas se apartan y se reponen: ver restorePreservedRows.
      !PRESERVED_ON_RESTORE_TABLES.has(e.fromTable),
  );
}

/** Tablas ajenas a la copia cuyas filas dependen de las que se van a vaciar. */
export async function getExposedTables(
  introspection: BackupIntrospectionService,
  tablesToTouch: string[],
): Promise<string[]> {
  const edges = await getExposedEdges(introspection, tablesToTouch);
  return [...new Set(edges.map((e) => e.fromTable))].sort();
}

/**
 * Tablas que perderían filas o enlaces al restaurar: la copia no las incluye,
 * pero tienen filas que apuntan a registros que se van a borrar (la FK las
 * borraría en cascada o dejaría el enlace a null, sin forma de recuperarlas
 * desde esa copia). Lista vacía = la restauración es segura.
 */
export async function findTablesLosingData(
  db: RawQueryClient,
  introspection: BackupIntrospectionService,
  tablesToTouch: string[],
  scope: BackupScope,
  tenantId: string | null,
): Promise<string[]> {
  const losing = new Set<string>();
  for (const edge of await getExposedEdges(introspection, tablesToTouch)) {
    if (losing.has(edge.fromTable)) {
      continue;
    }
    const parentScope = await buildScopeClause(
      introspection,
      edge.toTable,
      scope,
      tenantId,
    );
    if (parentScope.skip) {
      continue; // el padre no se vacía en este ámbito
    }
    const where = parentScope.whereText
      ? ` WHERE ${parentScope.whereText}`
      : "";
    const rows = await db.$queryRawUnsafe<unknown[]>(
      `SELECT 1 AS found FROM ${quoteSqlIdent(edge.fromTable)} ` +
        `WHERE ${quoteSqlIdent(edge.fromCol)} IN ` +
        `(SELECT ${quoteSqlIdent(edge.toCol)} FROM ${quoteSqlIdent(edge.toTable)}${where}) LIMIT 1`,
      ...parentScope.params,
    );
    if (rows.length > 0) {
      losing.add(edge.fromTable);
    }
  }
  return [...losing].sort();
}
