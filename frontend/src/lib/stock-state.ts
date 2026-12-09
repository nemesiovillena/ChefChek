/**
 * Estado del stock: sucio (RAW, como se compra) o limpio (CLEAN, ya sin la
 * merma). El limpio solo existe en artículos marcados «Puede guardarse
 * limpio»; las dos filas de un almacén nunca se suman.
 */
export type StockState = 'RAW' | 'CLEAN';

export const STOCK_STATE_LABEL: Record<StockState, string> = {
  RAW: 'Sucio',
  CLEAN: 'Limpio',
};

export const isCleanStock = (row: { state?: StockState | string | null }) => row.state === 'CLEAN';
