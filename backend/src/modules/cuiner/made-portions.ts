import { isSoldAfterCount } from "./sales-count-cutoff";

/** Raciones de un plato que se contaron ya hechas en un inventario cerrado. */
export interface MadeEntry {
  id: string;
  recipeId: string;
  /** Raciones contadas y, de ellas, las que ya se han vendido. */
  quantity: number;
  usedPortions: number;
  createdAt: Date;
  inventoryId: string;
  warehouseId: string;
  completedAt: Date;
}

/** Parte de una venta que sale de lo ya hecho (negativa si es una devolución). */
export interface MadePart {
  portions: number;
  countedAt: Date;
}

const EPSILON = 1e-6;

/**
 * Un ingrediente contado hasta 7 días antes que el plato es del mismo
 * inventario: lo que lleva el plato ya no estaba en su recuento.
 */
const SAME_COUNT_MS = 7 * 86_400_000;

/**
 * ¿El recuento del ingrediente dejó fuera lo que ya iba dentro del plato? Si no
 * se ha contado, o se contó mucho antes, el stock aún lo incluye y al vender el
 * plato hay que restarlo.
 */
export function isIngredientAlreadyOut(
  ingredientCountedAt: Date | null,
  dishCountedAt: Date,
): boolean {
  return (
    ingredientCountedAt !== null &&
    ingredientCountedAt.getTime() >= dishCountedAt.getTime() - SAME_COUNT_MS
  );
}

/**
 * Lo que queda hecho de cada plato según el último inventario de cada almacén.
 * Las ventas posteriores gastan primero de aquí; el resto, ingredientes.
 */
export class MadePortions {
  private readonly byRecipe = new Map<string, MadeEntry[]>();
  private readonly spent = new Map<string, number>();

  constructor(
    entries: MadeEntry[],
    fullCounts: { warehouseId: string; completedAt: Date }[] = [],
  ) {
    const newest = new Map<string, MadeEntry>();
    const place = (e: MadeEntry) => `${e.recipeId}|${e.warehouseId}`;
    for (const e of entries) {
      const seen = newest.get(place(e));
      if (!seen || e.completedAt > seen.completedAt) {
        newest.set(place(e), e);
      }
    }
    for (const e of [...entries].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
    )) {
      const replaced =
        newest.get(place(e))!.inventoryId !== e.inventoryId ||
        // Contado después el almacén entero sin apuntar el plato: ya no queda.
        fullCounts.some(
          (f) =>
            f.warehouseId === e.warehouseId && f.completedAt > e.completedAt,
        );
      if (!replaced) {
        this.byRecipe.set(e.recipeId, [
          ...(this.byRecipe.get(e.recipeId) ?? []),
          e,
        ]);
      }
    }
  }

  /**
   * Reparte una venta entre lo contado antes de ella. Una devolución repone
   * solo lo que se había gastado de aquí.
   */
  take(
    recipeId: string,
    portions: number,
    line: { fecha: Date; createdAt: Date },
  ): MadePart[] {
    const parts: MadePart[] = [];
    let left = portions;
    for (const e of this.byRecipe.get(recipeId) ?? []) {
      if (Math.abs(left) <= EPSILON) {
        break;
      }
      if (!isSoldAfterCount(line, e.createdAt)) {
        continue;
      }
      const used = e.usedPortions + (this.spent.get(e.id) ?? 0);
      const part =
        left > 0
          ? Math.min(left, Math.max(0, e.quantity - used))
          : Math.max(left, -used);
      if (Math.abs(part) <= EPSILON) {
        continue;
      }
      this.spent.set(e.id, (this.spent.get(e.id) ?? 0) + part);
      parts.push({ portions: part, countedAt: e.createdAt });
      left -= part;
    }
    return parts;
  }

  /** Raciones gastadas de cada recuento en esta tanda. */
  usage(): { entryId: string; recipeId: string; portions: number }[] {
    return [...this.byRecipe.values()].flat().flatMap((e) => {
      const portions = this.spent.get(e.id) ?? 0;
      return Math.abs(portions) > EPSILON
        ? [{ entryId: e.id, recipeId: e.recipeId, portions }]
        : [];
    });
  }
}
