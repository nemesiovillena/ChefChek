'use client';

import { STOCK_STATE_LABEL, type StockState } from '@/lib/stock-state';

const HINT: Record<StockState, string> = {
  RAW: 'Como se compra',
  CLEAN: 'Ya sin la merma',
};

/**
 * Sucio o limpio, para artículos marcados «Puede guardarse limpio». Cada uno
 * mueve su propia fila de stock; nunca se mezclan.
 */
export default function StockStateChoice({
  value,
  onChange,
}: {
  value: StockState;
  onChange: (state: StockState) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Sucio o limpio">
      {(['RAW', 'CLEAN'] as const).map((state) => (
        <button
          key={state}
          type="button"
          role="radio"
          aria-checked={value === state}
          onClick={() => onChange(state)}
          className={`rounded-lg border p-2 text-left text-sm transition-colors ${
            value === state ? 'border-primary bg-primary/10' : 'border-line hover:bg-surface'
          }`}
        >
          <span className="font-medium">{STOCK_STATE_LABEL[state]}</span>
          <span className="block text-xs text-text-muted">{HINT[state]}</span>
        </button>
      ))}
    </div>
  );
}
