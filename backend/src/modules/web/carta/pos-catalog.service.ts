import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../common/services/prisma.service";
import { CUINER_POS_SOURCE } from "../../cuiner/cuiner-pos-product";
import { posTableAmount } from "./web-carta-resolvers";

export interface PosCatalogFilter {
  q?: string;
  type?: "P" | "M";
  /** Solo lo vendido en los últimos N días. */
  soldWithinDays?: number;
  /** Solo lo que no se vende desde hace N días (o nunca): pantalla de limpieza. */
  unsoldForDays?: number;
  includeExcludedFamilies?: boolean;
  includeInWeb?: boolean;
  includeRetired?: boolean;
}

export interface PosCatalogItem {
  id: string;
  type: string;
  code: string;
  name: string;
  family: string | null;
  price: number | null;
  byWeight: boolean;
  hidden: boolean;
  inCatalog: boolean;
  lastSoldAt: string | null;
  /** Ya está enlazado a algún plato de la web. */
  inWeb: boolean;
  familyExcluded: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Catálogo del TPV para elegir platos de la web y para la limpieza de la carta. */
@Injectable()
export class PosCatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async search(
    tenantId: string,
    f: PosCatalogFilter,
  ): Promise<PosCatalogItem[]> {
    const q = f.q?.trim();
    const [products, lastSold, linked, excluded] = await Promise.all([
      this.prisma.posProduct.findMany({
        where: {
          tenantId,
          type: f.type ?? { in: ["P", "M"] },
          ...(f.includeRetired ? {} : { inCatalog: true }),
          ...(q
            ? {
                OR: [
                  { name: { contains: q, mode: "insensitive" } },
                  { code: { contains: q } },
                  { family: { contains: q, mode: "insensitive" } },
                ],
              }
            : {}),
        },
        orderBy: [{ family: "asc" }, { name: "asc" }],
      }),
      this.lastSoldAt(tenantId),
      this.prisma.webDishPrice.findMany({
        where: { tenantId, posProductId: { not: null } },
        select: { posProductId: true },
      }),
      this.excludedFamilies(tenantId),
    ]);
    const inWeb = new Set(linked.map((l) => l.posProductId));
    const now = Date.now();

    return products
      .map((p): PosCatalogItem => {
        const sold = lastSold.get(`${p.source}:${p.type}:${p.code}`) ?? null;
        return {
          id: p.id,
          type: p.type,
          code: p.code,
          name: p.name,
          family: p.family,
          price: posTableAmount(p.prices),
          byWeight: p.byWeight,
          hidden: p.hidden,
          inCatalog: p.inCatalog,
          lastSoldAt: sold?.toISOString() ?? null,
          inWeb: inWeb.has(p.id),
          familyExcluded:
            !!p.family && excluded.has(`${p.source}:${topFamily(p.family)}`),
        };
      })
      .filter((p) => f.includeExcludedFamilies || !p.familyExcluded)
      .filter((p) => f.includeInWeb || !p.inWeb)
      .filter(
        (p) =>
          !f.soldWithinDays ||
          (p.lastSoldAt &&
            now - Date.parse(p.lastSoldAt) <= f.soldWithinDays * DAY_MS),
      )
      .filter(
        (p) =>
          !f.unsoldForDays ||
          !p.lastSoldAt ||
          now - Date.parse(p.lastSoldAt) > f.unsoldForDays * DAY_MS,
      );
  }

  /** Familias de primer nivel del TPV, con cuántos productos tienen y si están excluidas. */
  async families(tenantId: string) {
    const [products, excluded] = await Promise.all([
      this.prisma.posProduct.findMany({
        where: { tenantId, inCatalog: true },
        select: { source: true, family: true },
      }),
      this.excludedFamilies(tenantId),
    ]);
    const counts = new Map<
      string,
      { source: string; family: string; count: number }
    >();
    for (const p of products) {
      if (!p.family) {
        continue;
      }
      const family = topFamily(p.family);
      const key = `${p.source}:${family}`;
      const row = counts.get(key) ?? { source: p.source, family, count: 0 };
      row.count++;
      counts.set(key, row);
    }
    return [...counts.entries()]
      .map(([key, row]) => ({ ...row, excluded: excluded.has(key) }))
      .sort((a, b) => a.family.localeCompare(b.family, "es"));
  }

  async setFamilyExcluded(
    tenantId: string,
    source: string,
    family: string,
    excluded: boolean,
  ) {
    const key = { tenantId, source, family };
    if (excluded) {
      await this.prisma.posExcludedFamily.upsert({
        where: { tenantId_source_family: key },
        create: key,
        update: {},
      });
    } else {
      await this.prisma.posExcludedFamily.deleteMany({ where: key });
    }
    return this.families(tenantId);
  }

  private async excludedFamilies(tenantId: string): Promise<Set<string>> {
    const rows = await this.prisma.posExcludedFamily.findMany({
      where: { tenantId },
    });
    return new Set(rows.map((r) => `${r.source}:${r.family}`));
  }

  /** Última venta de cada producto del TPV (hoy, solo las ventas de Cuiner). */
  private async lastSoldAt(tenantId: string): Promise<Map<string, Date>> {
    const rows = await this.prisma.cuinerSaleLine.groupBy({
      by: ["tipo", "producto"],
      where: { tenantId, anulada: false, tipo: { in: ["P", "M"] } },
      _max: { fecha: true },
    });
    return new Map(
      rows
        .filter((r) => r._max.fecha)
        .map((r) => [
          `${CUINER_POS_SOURCE}:${r.tipo}:${r.producto}`,
          r._max.fecha as Date,
        ]),
    );
  }
}

/** Familia de primer nivel: Cuiner guarda la ruta «BEBIDAS ALCOHOL-LICORES-TUBO L». */
export function topFamily(family: string): string {
  return family.split("-")[0].trim();
}
