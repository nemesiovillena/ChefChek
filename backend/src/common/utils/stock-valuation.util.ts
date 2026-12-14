import { wasteYieldFactor } from "./product-costing.util";
import { STOCK_CLEAN, type StockState } from "./stock-state.util";

/** Campos del artículo que hacen falta para valorar su stock. */
export const STOCK_VALUATION_PRODUCT_FIELDS = {
  purchasePrice: true,
  unitSize: true,
  discountPercentage: true,
  wastePercentage: true,
} as const;

/**
 * Coste de una unidad de referencia (kg, L, ud) de stock. Sucio: precio de
 * compra con el descuento del proveedor ÷ tamaño del formato, el mismo precio
 * de referencia que usan los escandallos. Limpio: ese precio ÷ (1 − merma),
 * porque cada kilo limpio costó más kilos sucios.
 */
export function stockUnitCost(
  product: {
    purchasePrice: number;
    unitSize: number;
    discountPercentage?: number | null;
    wastePercentage?: number | null;
  },
  state: StockState,
): number {
  const unitSize = product.unitSize > 0 ? product.unitSize : 1;
  const discount = 1 - Number(product.discountPercentage ?? 0) / 100;
  const raw = (Number(product.purchasePrice ?? 0) / unitSize) * discount;
  return state === STOCK_CLEAN
    ? raw / wasteYieldFactor(product.wastePercentage)
    : raw;
}

/** Valor en euros, redondeado a céntimos. */
export function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}
