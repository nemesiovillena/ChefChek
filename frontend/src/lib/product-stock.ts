import type { ProductStock } from '@/hooks/use-products';
import { isCleanStock } from '@/lib/stock-state';

export type ProductStockStatus = 'ok' | 'low' | 'empty';

/** Mínimo/máximo editables de un almacén, como texto de formulario. */
export interface StockLevelDraft {
  minimumStock: string;
  maximumStock: string;
}

/** Filas de stock sucio (como se compra): las que llevan mínimo y máximo. */
export const rawStocks = (stocks: ProductStock[] | undefined) => (stocks ?? []).filter((s) => !isCleanStock(s));

/**
 * Stock del artículo sumando sus almacenes, sucio y limpio por separado (nunca
 * se suman entre sí), y su estado con la misma regla que el backend: sin stock
 * si no queda nada; bajo si algún almacén con mínimo está en su mínimo o por
 * debajo.
 */
export function summarizeProductStock(stocks: ProductStock[] | undefined): {
  total: number;
  clean: number;
  status: ProductStockStatus;
} {
  const rows = stocks ?? [];
  const total = rawStocks(rows).reduce((sum, s) => sum + s.quantity, 0);
  const clean = rows.filter(isCleanStock).reduce((sum, s) => sum + s.quantity, 0);
  if (total + clean <= 0) {
    return { total, clean, status: 'empty' };
  }
  const belowMin = rawStocks(rows).some((s) => s.minimumStock > 0 && s.quantity <= s.minimumStock);
  return { total, clean, status: belowMin ? 'low' : 'ok' };
}

/** Fila de stock sucio del almacén predeterminado (o la primera, si no hay datos de almacén). */
export function defaultWarehouseStock(stocks: ProductStock[] | undefined): ProductStock | undefined {
  const rows = rawStocks(stocks);
  return rows.find((s) => s.warehouse?.isDefault) ?? rows[0];
}

/** Borradores de mínimo/máximo de los almacenes que no son el predeterminado. */
export function otherWarehouseLevels(stocks: ProductStock[] | undefined): Record<string, StockLevelDraft> {
  const levels: Record<string, StockLevelDraft> = {};
  for (const s of rawStocks(stocks)) {
    if (s.warehouseId && !s.warehouse?.isDefault) {
      levels[s.warehouseId] = {
        minimumStock: s.minimumStock ? String(s.minimumStock) : '',
        maximumStock: s.maximumStock != null ? String(s.maximumStock) : '',
      };
    }
  }
  return levels;
}

/**
 * Niveles a enviar al guardar: solo los almacenes cuyo mínimo o máximo ha
 * cambiado respecto a lo cargado (no crea filas de stock vacías de más).
 */
export function changedStockLevels(
  drafts: Record<string, StockLevelDraft>,
  initial: Record<string, StockLevelDraft>,
): { warehouseId: string; minimumStock: number; maximumStock: number | null }[] {
  return Object.entries(drafts)
    .filter(([id, d]) => {
      const before = initial[id] ?? { minimumStock: '', maximumStock: '' };
      return d.minimumStock !== before.minimumStock || d.maximumStock !== before.maximumStock;
    })
    .map(([warehouseId, d]) => ({
      warehouseId,
      minimumStock: parseFloat(d.minimumStock.replace(',', '.')) || 0,
      maximumStock: d.maximumStock === '' ? null : parseFloat(d.maximumStock.replace(',', '.')) || 0,
    }));
}
