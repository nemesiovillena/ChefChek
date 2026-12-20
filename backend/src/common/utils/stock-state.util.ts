import { BadRequestException } from "@nestjs/common";

/**
 * Estado del stock de un artículo en un almacén. RAW = sucio, como se compra
 * (albaranes, Cuiner, alertas de mínimo). CLEAN = limpio, ya sin la merma;
 * solo en artículos marcados «Puede guardarse limpio». Son filas distintas y
 * nunca se suman.
 */
export const STOCK_RAW = "RAW";
export const STOCK_CLEAN = "CLEAN";
export const STOCK_STATES = [STOCK_RAW, STOCK_CLEAN] as const;
export type StockState = (typeof STOCK_STATES)[number];

/**
 * El stock limpio solo existe en artículos marcados «Puede guardarse limpio».
 * Devuelve el estado pedido (sucio si no se indica).
 */
export function stockStateFor(
  product: { name: string; storedClean: boolean },
  state: StockState | undefined,
): StockState {
  if (state === STOCK_CLEAN && !product.storedClean) {
    throw new BadRequestException(
      `${product.name} no está marcado «Puede guardarse limpio»: su stock es solo sucio`,
    );
  }
  return state ?? STOCK_RAW;
}
