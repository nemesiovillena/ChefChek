import {
  STOCK_RAW,
  type StockState,
} from "../../common/utils/stock-state.util";
import {
  getUnitMeta,
  getUnitToReferenceFactor,
  wasteYieldFactor,
} from "../../common/utils/product-costing.util";

/** Uso del artículo en una receta: cantidad neta para todas sus raciones. */
export interface RecipeUse {
  quantity: number;
  unit: string;
  portions: number;
}

/** Diferencia máxima entre recetas para dar por bueno un mismo peso. */
const SAME_WEIGHT_TOLERANCE = 0.05;

/** g o ml según se compre por peso o por volumen; null si va por unidades. */
export function pieceUnitOf(referenceUnit: string | null): "g" | "ml" | null {
  switch (getUnitMeta(referenceUnit)?.category) {
    case "peso":
      return "g";
    case "volumen":
      return "ml";
    default:
      return null;
  }
}

/**
 * Piezas ya porcionadas → unidad de referencia del artículo. El peso de la
 * pieza es limpio: en el stock sucio se le suma la merma, igual que hacen las
 * recetas al descontar (36 entrecots de 370 g con un 15 % de merma son 15,67 kg
 * de lomo comprado). null si el artículo no va por peso ni volumen.
 */
export function piecesToReference(
  pieces: number,
  pieceWeight: number,
  product: { referenceUnit: string | null; wastePercentage?: number | null },
  state: StockState,
): number | null {
  const unit = pieceUnitOf(product.referenceUnit);
  if (!unit) {
    return null;
  }
  const net =
    pieces *
    pieceWeight *
    getUnitToReferenceFactor(unit, product.referenceUnit!);
  const quantity =
    state === STOCK_RAW ? net / wasteYieldFactor(product.wastePercentage) : net;
  return Math.round(quantity * 10000) / 10000;
}

/**
 * Peso de pieza que se propone la primera vez: lo que lleva una ración en las
 * recetas del artículo, si todas coinciden; si no hay recetas, el peso medio
 * por pieza de la ficha sin la merma. null si no hay de dónde sacarlo.
 */
export function suggestPieceWeight(
  product: {
    referenceUnit: string | null;
    wastePercentage?: number | null;
    avgUnitWeight?: number | null;
  },
  uses: RecipeUse[],
): number | null {
  const unit = pieceUnitOf(product.referenceUnit);
  if (!unit) {
    return null;
  }
  const category = getUnitMeta(unit)!.category;
  const weights = uses
    .filter((u) => getUnitMeta(u.unit)?.category === category)
    .map(
      (u) =>
        (u.quantity * getUnitToReferenceFactor(u.unit, unit)) /
        (u.portions > 0 ? u.portions : 1),
    )
    .filter((w) => w > 0);
  if (weights.length > 0) {
    const min = Math.min(...weights);
    const max = Math.max(...weights);
    return max - min <= max * SAME_WEIGHT_TOLERANCE ? Math.round(max) : null;
  }
  const average = product.avgUnitWeight ?? 0;
  return average > 0
    ? Math.round(average * 1000 * wasteYieldFactor(product.wastePercentage))
    : null;
}
