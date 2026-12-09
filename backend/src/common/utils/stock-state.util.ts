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
