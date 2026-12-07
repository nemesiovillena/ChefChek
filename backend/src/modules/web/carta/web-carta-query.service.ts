import { Injectable } from "@nestjs/common";
import {
  PosProduct,
  Prisma,
  WebDish,
  WebDishCategory,
  WebDishPrice,
} from "@prisma/client";
import { PrismaService } from "../../../common/services/prisma.service";
import { CUINER_POS_SOURCE } from "../../cuiner/cuiner-pos-product";
import {
  priceDiffersFromPos,
  publishablePrices,
  resolveAllergens,
  resolvePrice,
  ResolvedAllergens,
  ResolvedPrice,
} from "./web-carta-resolvers";

type DishRow = WebDish & { prices: WebDishPrice[] };

export interface DishPriceView {
  id: string;
  label: string | null;
  manualPrice: number | null;
  posProduct: {
    id: string;
    code: string;
    name: string;
    family: string | null;
  } | null;
  resolved: ResolvedPrice;
  differsFromPos: boolean;
}

export interface DishView {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  photoUrl: string | null;
  visible: boolean;
  order: number;
  recipeId: string | null;
  manualAllergens: number[];
  allergensReviewed: boolean;
  translations: Prisma.JsonValue;
  allergens: ResolvedAllergens;
  prices: DishPriceView[];
  /** Se ve en la web: visible y con algún precio disponible (o ninguno). */
  published: boolean;
}

/** Monta la carta con precios y alérgenos resueltos, para el panel y la web. */
@Injectable()
export class WebCartaQueryService {
  constructor(private readonly prisma: PrismaService) {}

  categories(tenantId: string): Promise<WebDishCategory[]> {
    return this.prisma.webDishCategory.findMany({
      where: { tenantId },
      orderBy: [{ order: "asc" }, { name: "asc" }],
    });
  }

  async dishes(
    tenantId: string,
    where: Prisma.WebDishWhereInput = {},
  ): Promise<DishView[]> {
    const rows = await this.prisma.webDish.findMany({
      where: { ...where, tenantId },
      include: { prices: { orderBy: { order: "asc" } } },
      orderBy: [{ order: "asc" }, { name: "asc" }],
    });
    return this.toViews(tenantId, rows);
  }

  private async toViews(
    tenantId: string,
    rows: DishRow[],
  ): Promise<DishView[]> {
    const posIds = [
      ...new Set(
        rows
          .flatMap((d) => d.prices.map((p) => p.posProductId))
          .filter(Boolean),
      ),
    ] as string[];
    const posList = posIds.length
      ? await this.prisma.posProduct.findMany({
          where: { tenantId, id: { in: posIds } },
        })
      : [];
    const pos = new Map(posList.map((p) => [p.id, p]));
    const posAllergens = await this.posAllergens(tenantId, posList);
    const recipeIds = [
      ...new Set(rows.map((d) => d.recipeId).filter(Boolean)),
    ] as string[];
    const recipes = recipeIds.length
      ? await this.prisma.recipe.findMany({
          where: { tenantId, id: { in: recipeIds } },
          select: { id: true, allergens: true },
        })
      : [];
    const recipeAllergens = new Map(recipes.map((r) => [r.id, r.allergens]));

    return rows.map((d) => {
      const prices: DishPriceView[] = d.prices.map((p) => {
        const product = p.posProductId
          ? (pos.get(p.posProductId) ?? null)
          : null;
        const resolved = resolvePrice(
          p.manualPrice === null ? null : Number(p.manualPrice),
          product,
        );
        return {
          id: p.id,
          label: p.label,
          manualPrice: p.manualPrice === null ? null : Number(p.manualPrice),
          posProduct: product && {
            id: product.id,
            code: product.code,
            name: product.name,
            family: product.family,
          },
          resolved,
          differsFromPos: priceDiffersFromPos(resolved),
        };
      });
      // Alérgenos del TPV: los del primer precio enlazado (ración y doble son el mismo plato).
      const firstPos = d.prices.find((p) => p.posProductId)?.posProductId;
      return {
        id: d.id,
        categoryId: d.categoryId,
        name: d.name,
        description: d.description,
        photoUrl: d.photoUrl,
        visible: d.visible,
        order: d.order,
        recipeId: d.recipeId,
        manualAllergens: d.manualAllergens,
        allergensReviewed: d.allergensReviewed,
        translations: d.translations,
        allergens: resolveAllergens({
          recipeAllergens: d.recipeId
            ? (recipeAllergens.get(d.recipeId) ?? null)
            : null,
          posAllergens: firstPos ? (posAllergens.get(firstPos) ?? null) : null,
          manualAllergens: d.manualAllergens,
          allergensReviewed: d.allergensReviewed,
        }),
        prices,
        published: d.visible && publishablePrices(prices) !== null,
      };
    });
  }

  /** Alérgenos de la receta o el artículo enlazados a cada producto del TPV (hoy, solo Cuiner). */
  private async posAllergens(
    tenantId: string,
    products: PosProduct[],
  ): Promise<Map<string, number[]>> {
    const cuiner = products.filter((p) => p.source === CUINER_POS_SOURCE);
    if (cuiner.length === 0) {
      return new Map();
    }
    const maps = await this.prisma.cuinerDishMap.findMany({
      where: {
        tenantId,
        OR: cuiner.map((p) => ({ tipo: p.type, producto: p.code })),
      },
      select: { tipo: true, producto: true, recipeId: true, productId: true },
    });
    const recipeIds = maps.map((m) => m.recipeId).filter(Boolean) as string[];
    const productIds = maps.map((m) => m.productId).filter(Boolean) as string[];
    type WithAllergens = { id: string; allergens: number[] };
    const [recipes, articles]: [WithAllergens[], WithAllergens[]] =
      await Promise.all([
        recipeIds.length
          ? this.prisma.recipe.findMany({
              where: { tenantId, id: { in: recipeIds } },
              select: { id: true, allergens: true },
            })
          : [],
        productIds.length
          ? this.prisma.product.findMany({
              where: { tenantId, id: { in: productIds } },
              select: { id: true, allergens: true },
            })
          : [],
      ]);
    const byRecipe = new Map(recipes.map((r) => [r.id, r.allergens]));
    const byArticle = new Map(articles.map((a) => [a.id, a.allergens]));
    const byCode = new Map<string, number[] | null>(
      maps.map((m): [string, number[] | null] => [
        `${m.tipo}:${m.producto}`,
        (m.recipeId ? byRecipe.get(m.recipeId) : undefined) ??
          (m.productId ? byArticle.get(m.productId) : undefined) ??
          null,
      ]),
    );
    const result = new Map<string, number[]>();
    for (const p of cuiner) {
      const ids = byCode.get(`${p.type}:${p.code}`);
      if (ids) {
        result.set(p.id, ids);
      }
    }
    return result;
  }
}
