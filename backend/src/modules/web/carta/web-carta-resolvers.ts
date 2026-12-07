/**
 * Reglas de la carta de la web: qué precio se muestra, de dónde salen los
 * alérgenos y qué se publica. Funciones puras para poder probarlas sin BD.
 */

/** Lo que importa de un producto del TPV para la web. */
export interface PosProductForWeb {
  prices: unknown; // Json { mesas, barra, … }
  byWeight: boolean;
  hidden: boolean;
  inCatalog: boolean;
}

export type PriceSource = "chefchek" | "tpv";

export interface ResolvedPrice {
  /** Precio que se muestra (€ con IVA), o null si el plato sale sin precio. */
  amount: number | null;
  source: PriceSource | null;
  /** Precio de mesas del TPV, para avisar si el escrito en ChefChek no coincide. */
  posAmount: number | null;
  /** Precio por kilo. */
  byWeight: boolean;
  /** false: el producto del TPV está de baja u oculto y este precio no se publica. */
  available: boolean;
}

/** Tarifa de mesas del TPV; 0 o vacía cuenta como «sin precio». */
export function posTableAmount(prices: unknown): number | null {
  const v = (prices as Record<string, unknown> | null)?.mesas;
  return typeof v === "number" && v > 0 ? v : null;
}

/** Precio mostrado: el escrito en ChefChek manda; si no, el de mesas del TPV. */
export function resolvePrice(
  manualPrice: number | null,
  pos: PosProductForWeb | null,
): ResolvedPrice {
  const posAmount = pos ? posTableAmount(pos.prices) : null;
  const amount = manualPrice ?? posAmount;
  return {
    amount,
    source:
      manualPrice !== null ? "chefchek" : posAmount !== null ? "tpv" : null,
    posAmount,
    byWeight: pos?.byWeight ?? false,
    available: !pos || (pos.inCatalog && !pos.hidden),
  };
}

/** true si el precio escrito en ChefChek ya no coincide con el del TPV. */
export function priceDiffersFromPos(p: ResolvedPrice): boolean {
  return (
    p.source === "chefchek" &&
    p.posAmount !== null &&
    Math.abs((p.amount ?? 0) - p.posAmount) >= 0.005
  );
}

export type AllergenSource = "receta" | "tpv" | "manual";

export interface ResolvedAllergens {
  ids: number[];
  source: AllergenSource | null;
  /** false: marcados a mano y nadie los ha revisado (no se sabe si tiene). */
  known: boolean;
}

/**
 * Alérgenos del plato: los de su receta; si no tiene, los de la receta o el
 * artículo enlazados al plato del TPV; si tampoco, los marcados a mano.
 */
export function resolveAllergens(input: {
  recipeAllergens: number[] | null;
  posAllergens: number[] | null;
  manualAllergens: number[];
  allergensReviewed: boolean;
}): ResolvedAllergens {
  if (input.recipeAllergens) {
    return {
      ids: sorted(input.recipeAllergens),
      source: "receta",
      known: true,
    };
  }
  if (input.posAllergens) {
    return { ids: sorted(input.posAllergens), source: "tpv", known: true };
  }
  return {
    ids: sorted(input.manualAllergens),
    source:
      input.allergensReviewed || input.manualAllergens.length > 0
        ? "manual"
        : null,
    known: input.allergensReviewed || input.manualAllergens.length > 0,
  };
}

function sorted(ids: number[]): number[] {
  return [...new Set(ids)].sort((a, b) => a - b);
}

/**
 * Precios publicables de un plato visible. Un plato cuyos precios dependen
 * todos de productos del TPV de baja u ocultos desaparece (devuelve null);
 * un plato sin ningún precio se publica sin precio.
 */
export function publishablePrices<T extends { resolved: ResolvedPrice }>(
  prices: T[],
): T[] | null {
  if (prices.length === 0) {
    return [];
  }
  const available = prices.filter((p) => p.resolved.available);
  return available.length > 0 ? available : null;
}
