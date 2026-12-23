import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import { CuinerServingMeasuresService } from "./cuiner-serving-measures.service";
import { suggestLink } from "./cuiner-link-suggestions";

/** Solo se propone lo que se ha vendido hace poco: la carta guarda platos de años. */
const SOLD_WITHIN_MONTHS = 6;

/** Platos vendidos y sin enlazar, cada uno con su propuesta de enlace. */
@Injectable()
export class CuinerLinkSuggestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly servingMeasures: CuinerServingMeasuresService,
  ) {}

  async list(tenantId: string) {
    const since = new Date();
    since.setMonth(since.getMonth() - SOLD_WITHIN_MONTHS);
    const [measures, dishes, maps, sales, products, recipes] =
      await Promise.all([
        this.servingMeasures.list(tenantId),
        this.prisma.cuinerDish.findMany({ where: { tenantId } }),
        this.prisma.cuinerDishMap.findMany({ where: { tenantId } }),
        this.prisma.cuinerSaleLine.groupBy({
          by: ["tipo", "producto"],
          where: { tenantId, anulada: false, fecha: { gte: since } },
          _sum: { unidades: true },
        }),
        this.prisma.product.findMany({
          where: { tenantId, deletedAt: null },
          select: {
            id: true,
            name: true,
            referenceUnit: true,
            avgUnitWeight: true,
            category: { select: { name: true } },
          },
        }),
        this.prisma.recipe.findMany({
          where: { tenantId, deletedAt: null },
          select: { id: true, name: true },
        }),
      ]);

    const keyOf = (d: { tipo: string; producto: string }) =>
      `${d.tipo}-${d.producto}`;
    const sold = new Map(sales.map((s) => [keyOf(s), s._sum.unidades ?? 0]));
    const names = new Map(dishes.map((d) => [keyOf(d), d.nombre]));
    const mapped = new Set(maps.map(keyOf));
    const catalog = {
      recipes,
      measures,
      products: products.map(({ category, ...p }) => ({
        ...p,
        categoryName: category?.name ?? null,
      })),
      linked: maps.flatMap((m) => {
        const nombre = names.get(keyOf(m));
        return nombre ? [{ ...m, nombre }] : [];
      }),
    };

    return dishes
      .filter((d) => !mapped.has(keyOf(d)) && (sold.get(keyOf(d)) ?? 0) > 0)
      .map((d) =>
        suggestLink(
          {
            tipo: d.tipo,
            producto: d.producto,
            nombre: d.nombre,
            familia: d.familia,
            sold: sold.get(keyOf(d)) ?? 0,
          },
          catalog,
        ),
      )
      .sort(
        (a, b) => b.sold - a.sold || a.nombre.localeCompare(b.nombre, "es"),
      );
  }
}
