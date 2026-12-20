import { Prisma, WebDishCategory } from "@prisma/client";
import { DishView } from "./web-carta-query.service";
import { publishablePrices } from "./web-carta-resolvers";

/** Plato tal como sale en la web: sin ids internos, códigos del TPV, costes ni márgenes. */
export interface PublicDish {
  name: string;
  description: string | null;
  photoUrl: string | null;
  translations: Prisma.JsonValue;
  /** IDs de alérgeno (1-14); null si nadie los ha revisado. */
  allergens: number[] | null;
  prices: { label: string | null; amount: number | null; byWeight: boolean }[];
}

export interface PublicCategory {
  name: string;
  translations: Prisma.JsonValue;
  dishes: PublicDish[];
  subcategories: PublicCategory[];
}

/** Carta publicada: solo categorías visibles con algún plato publicado. */
export function toPublicCarta(
  categories: WebDishCategory[],
  dishes: DishView[],
): PublicCategory[] {
  const byCategory = new Map<string, PublicDish[]>();
  for (const d of dishes) {
    const prices = d.visible ? publishablePrices(d.prices) : null;
    if (!prices) {
      continue;
    }
    const list = byCategory.get(d.categoryId) ?? [];
    list.push({
      name: d.name,
      description: d.description,
      photoUrl: d.photoUrl,
      translations: d.translations,
      allergens: d.allergens.known ? d.allergens.ids : null,
      prices: prices.map((p) => ({
        label: p.label,
        amount: p.resolved.amount,
        byWeight: p.resolved.byWeight,
      })),
    });
    byCategory.set(d.categoryId, list);
  }
  // Los platos salen por orden alfabético; el orden manual solo afecta al panel.
  for (const list of byCategory.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name, "es"));
  }

  const build = (c: WebDishCategory): PublicCategory => ({
    name: c.name,
    translations: c.translations,
    dishes: byCategory.get(c.id) ?? [],
    subcategories: categories
      .filter((child) => child.parentId === c.id && child.visible)
      .map(build)
      .filter(hasContent),
  });
  return categories
    .filter((c) => !c.parentId && c.visible)
    .map(build)
    .filter(hasContent);
}

function hasContent(c: PublicCategory): boolean {
  return c.dishes.length > 0 || c.subcategories.length > 0;
}
