'use client';

import { Link2Off, Plus, Trash2 } from 'lucide-react';
import { formatWebPrice } from '@/hooks/use-web-carta';
import { WebPosProductPicker } from './web-pos-product-picker';
import { hintCls, inputCls, labelCls, secondaryBtnCls, warnCls } from './web-carta-styles';

/** Un precio en edición: el producto del TPV se guarda con lo necesario para pintarlo. */
export interface PriceDraft {
  key: string;
  label: string;
  manualPrice: string;
  pos: { id: string; code: string; name: string; amount: number | null; byWeight: boolean } | null;
}

const MAX_PRICES = 6;

/**
 * Precios del plato («Ración», «Doble»…). Cada uno puede enlazarse a su código
 * del TPV y/o llevar precio escrito en ChefChek, que manda sobre el del TPV.
 */
export function WebDishPricesEditor({ value, onChange }: { value: PriceDraft[]; onChange: (v: PriceDraft[]) => void }) {
  const update = (key: string, patch: Partial<PriceDraft>) =>
    onChange(value.map((p) => (p.key === key ? { ...p, ...patch } : p)));

  return (
    <div className="space-y-4">
      {value.length === 0 && <p className={hintCls}>Sin precios: el plato sale en la web sin precio.</p>}
      {value.map((p, i) => {
        const manual = p.manualPrice.trim() === '' ? null : Number(p.manualPrice.replace(',', '.'));
        const differs = manual !== null && p.pos?.amount != null && Math.abs(manual - p.pos.amount) >= 0.005;
        return (
          <div key={p.key} className="space-y-3 rounded-lg border border-[var(--outline-variant)] p-3">
            <div className="flex items-end gap-2">
              <label className="flex-1">
                <span className={labelCls}>Etiqueta {value.length > 1 ? '' : '(opcional)'}</span>
                <input
                  value={p.label}
                  onChange={(e) => update(p.key, { label: e.target.value })}
                  placeholder={i === 0 ? 'Ración' : 'Doble'}
                  maxLength={30}
                  className={inputCls}
                />
              </label>
              <button
                type="button"
                onClick={() => onChange(value.filter((x) => x.key !== p.key))}
                aria-label={`Quitar el precio ${p.label || i + 1}`}
                className="flex h-12 w-12 items-center justify-center rounded-lg text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)]"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>

            {p.pos ? (
              <div className="flex items-center justify-between gap-3 rounded-lg bg-[var(--surface-container-high)] px-3 py-2">
                <span className="min-w-0 text-sm">
                  <span className="block truncate font-medium">
                    TPV {p.pos.code} · {p.pos.name}
                  </span>
                  <span className={hintCls}>Precio de mesas: {formatWebPrice(p.pos.amount, p.pos.byWeight)}</span>
                </span>
                <button
                  type="button"
                  onClick={() => update(p.key, { pos: null })}
                  className={`${secondaryBtnCls} shrink-0`}
                  aria-label="Desenlazar del TPV"
                >
                  <Link2Off className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </div>
            ) : (
              <WebPosProductPicker
                onPick={(prod) =>
                  update(p.key, {
                    pos: { id: prod.id, code: prod.code, name: prod.name, amount: prod.price, byWeight: prod.byWeight },
                  })
                }
              />
            )}

            <label className="block">
              <span className={labelCls}>Precio escrito en ChefChek {p.pos ? '(manda sobre el del TPV)' : ''}</span>
              <input
                value={p.manualPrice}
                onChange={(e) => update(p.key, { manualPrice: e.target.value })}
                inputMode="decimal"
                placeholder={p.pos ? 'Vacío: el del TPV' : '0,00'}
                className={`${inputCls} max-w-[180px]`}
              />
            </label>
            {differs && (
              <p className={`flex flex-wrap items-center gap-2 text-sm ${warnCls}`}>
                No coincide con el TPV ({formatWebPrice(p.pos!.amount, p.pos!.byWeight)}).
                <button type="button" onClick={() => update(p.key, { manualPrice: '' })} className="underline">
                  Usar el del TPV
                </button>
              </p>
            )}
          </div>
        );
      })}
      {value.length < MAX_PRICES && (
        <button
          type="button"
          className={secondaryBtnCls}
          onClick={() => onChange([...value, { key: crypto.randomUUID(), label: '', manualPrice: '', pos: null }])}
        >
          <Plus className="h-4 w-4" strokeWidth={1.5} />
          Añadir precio
        </button>
      )}
    </div>
  );
}
