import type { Prisma } from "@prisma/client";
import type { AlbaranQueryDto } from "./dto/albaran-query.dto";

/**
 * Orden del listado. La fecha de subida va siempre detrás como desempate, para
 * que dos albaranes con el mismo valor no cambien de página entre peticiones.
 */
export function albaranListOrder(
  query: Pick<AlbaranQueryDto, "sortBy" | "sortDir">,
): Prisma.AlbaranOrderByWithRelationInput[] {
  const tieBreak: Prisma.AlbaranOrderByWithRelationInput = {
    createdAt: "desc",
  };
  if (!query.sortBy) {
    return [tieBreak];
  }
  const dir = query.sortDir ?? "asc";
  const byField: Record<
    NonNullable<AlbaranQueryDto["sortBy"]>,
    Prisma.AlbaranOrderByWithRelationInput
  > = {
    albaranNumber: { albaranNumber: { sort: dir, nulls: "last" } },
    supplier: { supplier: { name: dir } },
    date: { date: dir },
    status: { status: dir },
    lines: { lines: { _count: dir } },
    total: { total: dir },
  };
  return [byField[query.sortBy], tieBreak];
}
