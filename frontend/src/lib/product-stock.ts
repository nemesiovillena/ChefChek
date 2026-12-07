import type { ProductStock } from '@/hooks/use-products';

export type ProductStockStatus = 'ok' | 'low' | 'empty';

/** Mínimo/máximo editables de un almacén, como texto de formulario. */
export interface StockLevelDraft {
  minimumStock: string;
  maximumStock: string;
}

/**
 * Stock total del artículo (suma de todos sus almacenes) y su estado, con la
 * misma regla que el backend: sin stock si el total es ≤ 0; bajo si algún
 * almacén con mínimo definido está en su mínimo o por debajo.
 */
export function summarizeProductStock(stocks: ProductStock[] | undefined): {
  total: number;
  status: ProductStockStatus;
} {
  const rows = stocks ?? [];
  const total = rows.reduce((sum, s) => sum + s.quantity, 0);
  if (total <= 0) {
    return { total, status: 'empty' };
  }
  const belowMin = rows.some((s) => s.minimumStock > 0 && s.quantity <= s.minimumStock);
  return { total, status: belowMin ? 'low' : 'ok' };
}

/** Fila de stock del almacén predeterminado (o la primera, si no hay datos de almacén). */
export function defaultWarehouseStock(stocks: ProductStock[] | undefined): ProductStock | undefined {
  return stocks?.find((s) => s.warehouse?.isDefault) ?? stocks?.[0];
}

/** Borradores de mínimo/máximo de los almacenes que no son el predeterminado. */
export function otherWarehouseLevels(stocks: ProductStock[] | undefined): Record<string, StockLevelDraft> {
  const levels: Record<string, StockLevelDraft> = {};
  for (const s of stocks ?? []) {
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
