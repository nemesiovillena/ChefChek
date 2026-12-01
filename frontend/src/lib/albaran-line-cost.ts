/**
 * Por debajo de esta parte de la tarifa, un neto positivo no es un descuento
 * creíble sino cantidad y precio en unidades distintas (530 g a 220 €/kg). Los
 * descuentos reales más altos dejan el precio en torno al 30 % de la tarifa.
 */
const MIN_CREDIBLE_NET_RATIO = 0.1;
const AMOUNT_TOLERANCE = 0.005;

export interface AlbaranLineCostInput {
  applyDiscountToCost: boolean;
  quantity: number;
  unitPrice: number;
  /** Importe neto de la línea en el papel; null si no lo trae. */
  totalPrice: number | null;
  /** Descuento fijo del artículo (0-100), que el escandallo ya resta. */
  discountPercentage?: number | null;
}

/**
 * Coste por unidad que asienta una línea de albarán: el neto del papel cuando
 * la línea trae un descuento, y si no, el precio unitario. Se decide línea a
 * línea. Se queda en el precio unitario si:
 * - el artículo tiene descuento fijo (se restaría dos veces);
 * - el neto supera cantidad × precio (caja facturada por unidades, recargo);
 * - el neto parece mal leído o está en otra unidad.
 * Un neto de 0 o negativo (regalo, abono) se devuelve tal cual: el llamador
 * decide que no es un precio de compra.
 *
 * Espejo de backend/src/common/utils/albaran-line-cost.util.ts (lo que se
 * asienta al confirmar): mantener ambos iguales.
 */
export function resolveAlbaranLineCost(input: AlbaranLineCostInput): number {
  const { applyDiscountToCost, quantity, unitPrice, totalPrice } = input;
  if (
    !applyDiscountToCost ||
    totalPrice === null ||
    quantity <= 0 ||
    Number(input.discountPercentage ?? 0) > 0
  ) {
    return unitPrice;
  }
  const gross = quantity * unitPrice;
  if (totalPrice >= gross - AMOUNT_TOLERANCE) {
    return unitPrice;
  }
  if (totalPrice > 0) {
    // El precio de una sola unidad copiado como importe de la línea.
    const isUnitPriceAsAmount =
      quantity > 1 && Math.abs(totalPrice - unitPrice) <= AMOUNT_TOLERANCE;
    if (isUnitPriceAsAmount || totalPrice / gross < MIN_CREDIBLE_NET_RATIO) {
      return unitPrice;
    }
  }
  return totalPrice / quantity;
}
