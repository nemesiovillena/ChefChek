import { Prisma } from "@prisma/client";
import {
  BackupIntrospectionService,
  FkEdge,
} from "./backup-introspection.service";
import { PRESERVED_ON_RESTORE_TABLES } from "./backup.constants";
import { quoteSqlIdent } from "./backup-sql-identifier.util";

type SqlClient = Pick<Prisma.TransactionClient, "$executeRawUnsafe">;

export interface PreservedTable {
  table: string;
  tempTable: string;
  /** FKs de la tabla (sin auto-referencias): solo se repone si el padre existe. */
  edges: FkEdge[];
}

/**
 * Aparta, dentro de la transacción de restauración, las filas de las tablas
 * que no van en la copia y que el borrado arrastraría en cascada (sesiones,
 * avisos al móvil, destinos de copias). Devuelve las tablas en orden: padres
 * antes que hijos, para reponerlas en ese orden.
 */
export async function setAsidePreservedRows(
  tx: SqlClient,
  introspection: BackupIntrospectionService,
  tablesToTouch: string[],
): Promise<PreservedTable[]> {
  const edges = await introspection.getFkEdges();
  const affected = new Set(tablesToTouch);
  // Una tabla conservada se ve afectada si depende (directa o indirectamente,
  // p. ej. push_deliveries → push_subscriptions → users) de una restaurada.
  let grew = true;
  while (grew) {
    grew = false;
    for (const e of edges) {
      if (
        PRESERVED_ON_RESTORE_TABLES.has(e.fromTable) &&
        affected.has(e.toTable) &&
        !affected.has(e.fromTable)
      ) {
        affected.add(e.fromTable);
        grew = true;
      }
    }
  }
  const tables = [...PRESERVED_ON_RESTORE_TABLES].filter(
    (t) => affected.has(t) && !tablesToTouch.includes(t),
  );
  const ordered = parentsFirst(tables, edges);

  const preserved: PreservedTable[] = [];
  for (const table of ordered) {
    const tempTable = `restore_keep_${table}`;
    await tx.$executeRawUnsafe(
      `CREATE TEMP TABLE ${quoteSqlIdent(tempTable)} ON COMMIT DROP AS SELECT * FROM ${quoteSqlIdent(table)}`,
    );
    preserved.push({
      table,
      tempTable,
      edges: edges.filter((e) => e.fromTable === table),
    });
  }
  return preserved;
}

/**
 * Repone las filas apartadas que el borrado se llevó. Las que siguen ahí no se
 * duplican (ON CONFLICT) y las que apuntan a un registro que la copia no tiene
 * se descartan: no hay a quién asignarlas.
 */
export async function restorePreservedRows(
  tx: SqlClient,
  preserved: PreservedTable[],
): Promise<void> {
  for (const { table, tempTable, edges } of preserved) {
    const parentsExist = edges.map(
      (e) =>
        `(k.${quoteSqlIdent(e.fromCol)} IS NULL OR EXISTS (SELECT 1 FROM ${quoteSqlIdent(e.toTable)} p WHERE p.${quoteSqlIdent(e.toCol)} = k.${quoteSqlIdent(e.fromCol)}))`,
    );
    const where = parentsExist.length
      ? ` WHERE ${parentsExist.join(" AND ")}`
      : "";
    await tx.$executeRawUnsafe(
      `INSERT INTO ${quoteSqlIdent(table)} SELECT k.* FROM ${quoteSqlIdent(tempTable)} k${where} ON CONFLICT DO NOTHING`,
    );
  }
}

function parentsFirst(tables: string[], edges: FkEdge[]): string[] {
  const pending = new Set(tables);
  const ordered: string[] = [];
  while (pending.size > 0) {
    const ready = [...pending].filter(
      (t) =>
        !edges.some(
          (e) => e.fromTable === t && e.toTable !== t && pending.has(e.toTable),
        ),
    );
    if (ready.length === 0) {
      throw new Error("Dependencias circulares entre tablas conservadas.");
    }
    for (const t of ready.sort()) {
      ordered.push(t);
      pending.delete(t);
    }
  }
  return ordered;
}
