'use client';

import { Check } from 'lucide-react';
import { formatEuro, formatQuantity } from '@/lib/utils';
import { STOCK_STATE_LABEL } from '@/lib/stock-state';
import { entryBreakdown, quantityText, unitWords } from '@/lib/inventory-count-units';
import type { InventoryCount, InventoryLine } from '@/hooks/use-inventory';

const chipClass = 'rounded-full px-2 py-0.5 text-xs font-semibold';

/** Diferencia de lo contado con lo que figura; null si no hay nada contado. */
export function countDifference(c: InventoryCount, open: boolean): number | null {
  if (c.counted === null) return null;
  return open ? c.counted - c.systemQuantity : c.difference;
}

/** «Ana 2 cajas + 5 unidades · Luis 12 unidades»: quién contó y qué escribió. */
const entriesText = (c: InventoryCount, line: InventoryLine) =>
  c.entries.map((e) => `${e.userName} ${entryBreakdown(e, line.unit, line.purchaseFormat)}`).join(' · ');

interface Props {
  line: InventoryLine;
  open: boolean;
  distribute: boolean;
  sourceName: string;
  onOpen: () => void;
}

/**
 * Tarjeta de un artículo en el recuento, con el aspecto del contador de
 * platos: nombre a la izquierda, lo contado en grande a la derecha con su
 * unidad debajo, y quién lo contó. Borde discontinuo = sin contar; borde de
 * aviso = no cuadra con lo que figura (solo en ajuste, en reparto no aplica).
 */
export function InventoryCountCard({ line, open, distribute, sourceName, onOpen }: Props) {
  const unit = line.unit || 'ud';
  const split = line.counts.length > 1;
  const counted = line.counts.some((c) => c.counted !== null);
  const mismatch =
    !distribute && line.counts.some((c) => (countDifference(c, open) ?? 0) !== 0);
  const border = !counted
    ? 'border-dashed border-[var(--outline-variant)]'
    : mismatch
      ? 'border-warning'
      : 'border-[var(--outline-variant)]';
  const value = line.counts.reduce((t, c) => t + (c.value ?? 0), 0);
  const amounts = (pick: (c: InventoryCount) => number) =>
    line.counts
      .map((c) => `${quantityText(pick(c), unit)}${split ? ` ${STOCK_STATE_LABEL[c.state].toLowerCase()}` : ''}`)
      .join(' · ');

  const body = (
    <>
      <div className="flex min-h-[44px] items-center justify-between gap-3 text-left">
        <div className="min-w-0">
          <div className="line-clamp-2 font-semibold leading-snug text-[var(--on-surface)]">{line.productName}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--on-surface-variant)]">
            {!counted && open && <span>Sin contar</span>}
            {mismatch &&
              line.counts.map((c) => {
                const diff = countDifference(c, open);
                if (!diff) return null;
                return (
                  <span key={c.state} className={`${chipClass} bg-warning/10 text-warning`}>
                    {split ? `${STOCK_STATE_LABEL[c.state]} ` : ''}
                    {diff > 0 ? '+' : '−'}
                    {quantityText(Math.abs(diff), unit)}
                  </span>
                );
              })}
            <span>
              {distribute
                ? `En ${sourceName}: ${amounts((c) => c.sourceQuantity)}`
                : `En el sistema: ${amounts((c) => c.systemQuantity)}`}
            </span>
          </div>
        </div>
        <div className="shrink-0 space-y-1 text-right">
          {line.counts.map((c) => (
            <div key={c.state}>
              <div
                className={`font-bold leading-none tabular-nums ${split ? 'text-xl' : 'text-2xl sm:text-3xl'} ${
                  c.counted === null ? 'text-[var(--on-surface-variant)]' : 'text-[var(--on-surface)]'
                }`}
              >
                {c.counted === null ? '–' : formatQuantity(c.counted)}
              </div>
              <div className="mt-0.5 text-xs text-[var(--on-surface-variant)]">
                {c.counted === 1 ? unitWords(unit).singular : unitWords(unit).plural}
                {split && ` ${STOCK_STATE_LABEL[c.state].toLowerCase()}`}
              </div>
            </div>
          ))}
        </div>
      </div>

      {counted && (
        <div className="mt-2 flex items-start justify-between gap-3 text-xs text-[var(--on-surface-variant)]">
          <p className="line-clamp-2 min-w-0">
            {line.counts
              .filter((c) => c.entries.length > 0)
              .map((c) => `${split ? `${STOCK_STATE_LABEL[c.state]}: ` : ''}${entriesText(c, line)}`)
              .join(' · ')}
          </p>
          <span className="flex shrink-0 items-center gap-1">
            {!mismatch && <Check aria-hidden className="h-3.5 w-3.5 text-success" />}
            {value > 0 && formatEuro(value)}
          </span>
        </div>
      )}
    </>
  );

  const cardClass = `flex w-full flex-col rounded-xl border-2 bg-[var(--surface-container-low)] p-3 sm:p-4 ${border}`;

  // Cerrado: solo se consulta, la tarjeta no abre nada.
  if (!open) return <div className={cardClass}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`${cardClass} cursor-pointer text-left hover:bg-[var(--surface-container-high)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]`}
    >
      {body}
    </button>
  );
}
