'use client';

import { useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { formatEuro } from '@/lib/utils';
import { STOCK_STATE_LABEL, type StockState } from '@/lib/stock-state';
import type { InventoryCount, InventoryLine } from '@/hooks/use-inventory';

export const fmtQty = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 3 });

/** Texto del campo → cantidad; null si está vacío, undefined si no es válido. */
const parseQty = (raw: string) => {
  const t = raw.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

const STATE_DOT: Record<StockState, string> = {
  RAW: 'bg-warning',
  CLEAN: 'bg-emerald-500',
};

function StateTag({ state }: { state: StockState }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm">
      <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${STATE_DOT[state]}`} />
      {STOCK_STATE_LABEL[state]}
    </span>
  );
}

/**
 * Un artículo del recuento: un campo por estado (sucio, y limpio si el
 * artículo puede guardarse limpio) con el valor de lo contado al lado. Lo que
 * se compra en cajas se puede contar en cajas; se guarda en la unidad de
 * referencia.
 */
export default function InventoryCountLine({
  line,
  open,
  distribute,
  sourceName,
  savingKey,
  onSave,
}: {
  line: InventoryLine;
  open: boolean;
  distribute: boolean;
  sourceName: string;
  savingKey: string | null;
  onSave: (line: InventoryLine, state: StockState, quantity: number | null) => Promise<void>;
}) {
  const split = line.counts.length > 1;
  const canUseFormat = open && !split && line.formatSize > 1 && !!line.purchaseFormat;
  const [inFormat, setInFormat] = useState(false);
  const factor = inFormat ? line.formatSize : 1;
  const unit = line.unit || 'ud';
  const hasLead = split || canUseFormat;

  const amounts = (pick: (c: InventoryCount) => number) =>
    line.counts
      .map((c) => `${fmtQty(pick(c))} ${unit}${split ? ` ${STOCK_STATE_LABEL[c.state].toLowerCase()}` : ''}`)
      .join(' · ');
  const differences = line.counts
    .filter((c) => c.difference !== null && c.difference !== 0)
    .map(
      (c) =>
        `${split ? `${STOCK_STATE_LABEL[c.state]} ` : ''}${c.difference! > 0 ? '+' : ''}${fmtQty(c.difference!)} ${unit}`,
    );

  return (
    <div className="space-y-2 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="truncate text-sm font-medium" title={line.productName}>
          {line.productName}
        </p>
        {split && line.wastePercentage > 0 && (
          <span className="shrink-0 text-xs text-text-muted">merma de la ficha {fmtQty(line.wastePercentage)} %</span>
        )}
      </div>

      {line.counts.map((c) => {
        const key = `${line.productId}:${c.state}`;
        const perUnit = c.unitCost === null ? null : c.unitCost * factor;
        return (
          <div
            key={c.state}
            className={`grid items-center gap-2 ${
              hasLead ? 'grid-cols-[5.5rem_6.5rem_minmax(0,1fr)]' : 'grid-cols-[6.5rem_minmax(0,1fr)]'
            }`}
          >
            {split && <StateTag state={c.state} />}
            {canUseFormat && (
              <select
                value={inFormat ? 'format' : 'unit'}
                onChange={(e) => setInFormat(e.target.value === 'format')}
                aria-label={`Contar ${line.productName} en`}
                className="h-9 w-full min-w-0 rounded-md border border-line bg-transparent px-2 text-base sm:text-sm"
              >
                <option value="unit">{unit}</option>
                <option value="format">{line.purchaseFormat}</option>
              </select>
            )}

            {open ? (
              <div className="relative">
                <Input
                  // key: si cambia lo guardado o la unidad, el campo se reinicia.
                  key={`${c.counted ?? ''}-${factor}`}
                  defaultValue={c.counted === null ? '' : String(Math.round((c.counted / factor) * 1000) / 1000)}
                  inputMode="decimal"
                  aria-label={`${split ? `${STOCK_STATE_LABEL[c.state]}: ` : ''}contado de ${line.productName}`}
                  onBlur={(e) => {
                    const value = parseQty(e.target.value);
                    if (value === undefined) return;
                    const quantity = value === null ? null : value * factor;
                    if (quantity !== c.counted) onSave(line, c.state, quantity);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                  className="pr-9 text-right text-base sm:text-sm"
                />
                <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">
                  {savingKey === key ? (
                    <Loader2 className="h-4 w-4 animate-spin text-text-muted" />
                  ) : c.counted !== null ? (
                    <Check className="h-4 w-4 text-emerald-500" />
                  ) : null}
                </span>
              </div>
            ) : (
              <span className="text-right text-sm font-mono">
                {c.counted === null ? '—' : `${fmtQty(c.counted)} ${unit}`}
              </span>
            )}

            <div className="min-w-0 text-right">
              <p className="text-sm font-semibold">
                {c.value !== null ? formatEuro(c.value) : c.counted === null ? '' : '—'}
              </p>
              <p className={`truncate text-xs ${perUnit === 0 ? 'text-warning' : 'text-text-muted'}`}>
                {perUnit === null
                  ? c.counted === null
                    ? 'sin contar'
                    : ''
                  : perUnit === 0
                    ? 'sin precio'
                    : `${formatEuro(perUnit)}/${inFormat ? line.purchaseFormat.toLowerCase() : unit}`}
              </p>
              {inFormat && c.counted !== null && (
                <p className="text-xs text-text-muted">
                  = {fmtQty(c.counted)} {unit}
                </p>
              )}
            </div>
          </div>
        );
      })}

      <p className="text-xs text-text-muted">
        {open
          ? distribute
            ? `En ${sourceName}: ${amounts((c) => c.sourceQuantity)} · aquí: ${amounts((c) => c.systemQuantity)}`
            : `En el sistema: ${amounts((c) => c.systemQuantity)}`
          : differences.length > 0
            ? `Diferencia: ${differences.join(' · ')}`
            : 'Sin diferencia'}
      </p>
    </div>
  );
}
