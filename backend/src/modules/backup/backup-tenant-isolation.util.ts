import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { BackupIntrospectionService } from "./backup-introspection.service";
import { buildScopeClause, ScopeResult } from "./backup-scope.util";
import { quoteSqlIdent } from "./backup-sql-identifier.util";
import { BackupPayload } from "./dto/backup.dto";

type RawQueryClient = Pick<Prisma.TransactionClient, "$queryRawUnsafe">;

const reject = (reason: string): never => {
  throw new BadRequestException(
    `Restauración cancelada: ${reason}. No se ha cambiado nada.`,
  );
};

/**
 * Comprueba, tras insertar y antes de confirmar la transacción, que una copia
 * de restaurante solo ha escrito datos de ese restaurante:
 *
 *  1. Cada fila insertada pertenece al tenant (directamente o por su padre).
 *  2. Ninguna FK apunta a registros de otro tenant.
 *  3. No hay cuentas SUPERADMIN: no pertenecen a ningún restaurante.
 *
 * Lanzar aquí revierte la restauración completa.
 */
export async function assertTenantIsolation(
  db: RawQueryClient,
  introspection: BackupIntrospectionService,
  payload: BackupPayload,
  tables: string[],
  tenantId: string | null,
): Promise<void> {
  if (!tenantId) {
    reject("no se ha podido identificar el restaurante");
  }
  const scopeOf = (table: string) =>
    buildScopeClause(introspection, table, "TENANT", tenantId);

  const scopes = new Map<string, ScopeResult>();
  for (const table of tables) {
    const expected = payload.data[table]?.length ?? 0;
    const scope = await scopeOf(table);
    scopes.set(table, scope);
    if (scope.skip) {
      if (expected > 0) {
        reject(`la copia incluye datos no permitidos (${table})`);
      }
      continue;
    }
    // Las filas previas del tenant ya se borraron: si al contar faltan filas,
    // es que alguna de las insertadas es de otro restaurante.
    const [{ count }] = await db.$queryRawUnsafe<{ count: number }[]>(
      `SELECT count(*)::int AS count FROM ${quoteSqlIdent(table)} WHERE ${scope.whereText}`,
      ...scope.params,
    );
    if (count !== expected) {
      reject(`la copia contiene datos de otro restaurante (${table})`);
    }
  }

  for (const edge of await introspection.getAllFkEdges()) {
    const child = scopes.get(edge.fromTable);
    if (!child || child.skip) {
      continue;
    }
    const parent = await scopeOf(edge.toTable);
    if (parent.skip) {
      continue; // catálogos compartidos (allergens) y la propia ficha del tenant
    }
    const rows = await db.$queryRawUnsafe<unknown[]>(
      `SELECT 1 AS found FROM ${quoteSqlIdent(edge.fromTable)} ` +
        `WHERE ${child.whereText} AND ${quoteSqlIdent(edge.fromCol)} IS NOT NULL ` +
        `AND ${quoteSqlIdent(edge.fromCol)} NOT IN ` +
        `(SELECT ${quoteSqlIdent(edge.toCol)} FROM ${quoteSqlIdent(edge.toTable)} WHERE ${parent.whereText}) LIMIT 1`,
      tenantId,
    );
    if (rows.length > 0) {
      reject(
        `la copia enlaza con datos de otro restaurante (${edge.fromTable})`,
      );
    }
  }

  if (tables.includes("users")) {
    const rows = await db.$queryRawUnsafe<unknown[]>(
      `SELECT 1 AS found FROM "users" WHERE "tenantId" = $1 AND "role"::text = 'SUPERADMIN' LIMIT 1`,
      tenantId,
    );
    if (rows.length > 0) {
      reject("la copia incluye una cuenta de superadministrador");
    }
  }
}
