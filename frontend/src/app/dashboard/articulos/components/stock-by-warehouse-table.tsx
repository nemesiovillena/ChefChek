'use client';

import type { ProductStock, WarehouseOption } from '@/hooks/use-products';
import type { StockLevelDraft } from '@/lib/product-stock';
import { isCleanStock } from '@/lib/stock-state';
import type { ProveedorStockFormData } from './tab-proveedor-stock';
import { formatQuantity } from '@/lib/utils';

interface StockByWarehouseTableProps {
  warehouses: WarehouseOption[];
  stocks?: ProductStock[];
  formData: ProveedorStockFormData;
  setFormData: (data: ProveedorStockFormData) => void;
  disabled?: boolean;
  /** «Puede guardarse limpio»: cada almacén muestra también su stock limpio. */
  storedClean?: boolean;
}

const formatQty = formatQuantity;
const EMPTY_LEVEL: StockLevelDraft = { minimumStock: '', maximumStock: '' };

/**
 * Existencias del artículo en cada almacén con su mínimo y máximo editables.
 * El predeterminado usa los campos de siempre (minimumStock/maximumStock); el
 * resto, `stockLevels`. Un almacén en su mínimo o por debajo se marca en rojo.
 * Mínimo y máximo van sobre el stock sucio; el limpio sale en su propia línea
 * debajo y nunca se suma al sucio.
 */
export default function StockByWarehouseTable({
  warehouses,
  stocks,
  formData,
  setFormData,
  disabled,
  storedClean,
}: StockByWarehouseTableProps) {
  const rows = stocks ?? [];
  const quantityIn = (warehouseId: string, clean = false) =>
    rows.find((s) => s.warehouseId === warehouseId && isCleanStock(s) === clean)?.quantity ?? 0;
  const total = rows.filter((s) => !isCleanStock(s)).reduce((sum, s) => sum + s.quantity, 0);
  const cleanTotal = rows.filter(isCleanStock).reduce((sum, s) => sum + s.quantity, 0);
  // Con stock limpio que quedó de antes se sigue enseñando aunque se desmarque.
  const showClean = storedClean || rows.some((s) => isCleanStock(s) && s.quantity !== 0);

  const levelOf = (w: WarehouseOption): StockLevelDraft =>
    w.isDefault
      ? { minimumStock: formData.minimumStock, maximumStock: formData.maximumStock }
      : (formData.stockLevels[w.id] ?? EMPTY_LEVEL);

  const setLevel = (w: WarehouseOption, field: keyof StockLevelDraft, value: string) => {
    if (w.isDefault) {
      setFormData({ ...formData, [field]: value });
      return;
    }
    setFormData({
      ...formData,
      stockLevels: { ...formData.stockLevels, [w.id]: { ...levelOf(w), [field]: value } },
    });
  };

  // Móvil: el nombre en su propia línea y debajo existencias/mínimo/máximo.
  const gridClass = 'grid grid-cols-[4.5rem_1fr_1fr] sm:grid-cols-[1fr_4.5rem_5rem_5rem] gap-x-2';
  const inputClass =
    'w-full px-2 py-1.5 border border-line rounded-md text-base sm:text-sm focus:outline-none focus:ring-ring focus:border-ring';

  return (
    <div className={disabled ? 'opacity-50 pointer-events-none' : ''}>
      <div className="flex items-baseline justify-between mb-2">
        <p className="text-sm font-medium text-text-default">Stock por almacén</p>
        <p className="text-sm text-text-muted">
          Total <span className="font-semibold text-text-default">{formatQty(total)}</span>
          {showClean && (
            <>
              {' '}
              sucio · <span className="font-semibold text-text-default">{formatQty(cleanTotal)}</span> limpio
            </>
          )}
        </p>
      </div>
      <div className="rounded-lg border border-line divide-y divide-line">
        <div className={`${gridClass} px-3 py-2 text-xs text-text-muted`}>
          <span className="hidden sm:block">Almacén</span>
          <span className="text-right">Existencias</span>
          <span>Mínimo</span>
          <span>Máximo</span>
        </div>
        {warehouses.map((w) => {
          const level = levelOf(w);
          const qty = quantityIn(w.id);
          const min = parseFloat(level.minimumStock.replace(',', '.')) || 0;
          const atMin = min > 0 && qty <= min;
          return (
            <div key={w.id} className={`${gridClass} items-center gap-y-1 px-3 py-2`}>
              <span className="col-span-3 sm:col-span-1 text-sm text-text-default truncate" title={w.name}>
                {w.name}
                {w.isDefault && <span className="ml-1 text-xs text-text-muted">(predet.)</span>}
                {showClean && <span className="ml-1 text-xs text-text-muted">· sucio</span>}
              </span>
              <span className={`text-right text-sm font-mono ${atMin ? 'text-red-600 font-semibold' : ''}`}>
                {formatQty(qty)}
              </span>
              <input
                type="number"
                step="any"
                min="0"
                aria-label={`Stock mínimo en ${w.name}`}
                value={level.minimumStock}
                onChange={(e) => setLevel(w, 'minimumStock', e.target.value)}
                className={`${inputClass} ${atMin ? 'border-red-500' : ''}`}
              />
              <input
                type="number"
                step="any"
                min="0"
                aria-label={`Stock máximo en ${w.name}`}
                value={level.maximumStock}
                onChange={(e) => setLevel(w, 'maximumStock', e.target.value)}
                className={inputClass}
              />
              {showClean && (
                <>
                  <span className="hidden sm:block text-xs text-text-muted pl-3">Limpio</span>
                  <span className="text-right text-sm font-mono">{formatQty(quantityIn(w.id, true))}</span>
                  <span className="col-span-2 text-xs text-text-muted">
                    <span className="sm:hidden">limpio · </span>sin mínimo
                  </span>
                </>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-text-muted mt-1">
        El aviso de stock bajo salta cuando un almacén llega a su mínimo, aunque en otro haya de sobra.
      </p>
    </div>
  );
}
