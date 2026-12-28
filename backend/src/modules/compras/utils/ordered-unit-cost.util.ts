import { getUnitMeta } from "../../../common/utils/product-costing.util";

/** Entregas recientes que se miran: suficientes para que una rara no mande. */
const MAX_DELIVERIES = 5;

/** Por debajo de ±35 % la ficha es creíble y está más al día que las entregas. */
const PRICE_MATCH_LOG_TOLERANCE = Math.log(1.35);

/** Un artículo de un pedido ya entregado: lo que se pidió y lo que costó. */
export interface OrderedDelivery {
  quantity: number;
  /** Importe neto de sus líneas de albarán, sin IVA. */
  amount: number;
}

/** «Caja» y «caja » son la misma unidad de pedido. */
export function orderedUnitKey(unit: string | null | undefined): string {
  return (unit ?? "").trim().toLowerCase();
}

/**
 * Precio previsto de una unidad de pedido (caja, saco, pieza). La ficha guarda
 * a veces el precio del kilo o de la unidad que factura el proveedor; si las
 * entregas anteriores costaron otra cosa, manda la mediana de lo pagado.
 *
 * Lo pedido en kg o litros se queda con la ficha: la conciliación deduce el
 * peso por unidad de este precio y uno por bulto daría un peso falso.
 *
 * `deliveries` va de la más reciente a la más antigua.
 */
export function expectedPricePerOrderedUnit(
  unit: string | null | undefined,
  cardPrice: number | null,
  deliveries: OrderedDelivery[],
): number | null {
  const meta = getUnitMeta(unit);
  if (meta && meta.category !== "unidad") {
    return cardPrice;
  }
  const costs = deliveries
    .filter((d) => d.quantity > 0 && d.amount > 0)
    .slice(0, MAX_DELIVERIES)
    .map((d) => d.amount / d.quantity)
    .sort((a, b) => a - b);
  if (costs.length === 0) {
    return cardPrice;
  }
  const middle = Math.floor(costs.length / 2);
  const median =
    costs.length % 2 === 1
      ? costs[middle]
      : (costs[middle - 1] + costs[middle]) / 2;
  if (
    cardPrice !== null &&
    cardPrice > 0 &&
    Math.abs(Math.log(median / cardPrice)) <= PRICE_MATCH_LOG_TOLERANCE
  ) {
    return cardPrice;
  }
  return Math.round(median * 100) / 100;
}
