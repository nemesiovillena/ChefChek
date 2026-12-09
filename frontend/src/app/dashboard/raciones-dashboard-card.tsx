'use client';

import { useRouter } from 'next/navigation';
import { usePortionOverview, type PortionState } from '@/hooks/use-raciones';
import { useRowsThatFit } from '@/hooks/use-rows-that-fit';
import { UtensilsCrossed } from 'lucide-react';

// Platos que se nombran antes de medir el alto de la card; luego, los que
// caben enteros. El resto se resume en "+N más".
const COUNTER_LIST_LIMIT = 6;

/** Agotados primero, luego los que quedan pocos (mismo orden que la página). */
const STATE_ORDER: Record<PortionState, number> = { out: 0, low: 1, ok: 2 };
/** Color del número; el nombre solo se colorea cuando quedan pocos (aviso en amarillo). */
const STATE_CLASS: Record<PortionState, string> = {
  out: 'text-error font-bold',
  low: 'text-warning font-semibold',
  ok: 'text-primary',
};

/**
 * Card Raciones del dashboard: lo que queda de cada plato con contador, para
 * que sala sepa qué puede ofrecer. Se refresca sola cada minuto (ventas de
 * Cuiner). La card abre la página de Raciones.
 */
/** fitToHeight: la card llena una celda de la rejilla y nombra los platos que caben enteros. */
export function RacionesDashboardCard({ fitToHeight = false }: { fitToHeight?: boolean }) {
  const router = useRouter();
  const { data, isLoading } = usePortionOverview();
  const active = (data?.counters ?? [])
    .filter((c) => c.active)
    .sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state] || a.name.localeCompare(b.name, 'es'));
  const outCount = active.filter((c) => c.state === 'out').length;
  const lowCount = active.filter((c) => c.state === 'low').length;
  // Filas que caben enteras en la lista (la última, "+N más", si no caben todos).
  const { ref: listRef, rows } = useRowsThatFit(COUNTER_LIST_LIMIT, 1);
  const limit = fitToHeight ? rows : COUNTER_LIST_LIMIT;
  const shown = active.length <= limit ? active.length : Math.max(limit - 1, 0);
  const hidden = active.length - shown;

  return (
    <div
      onClick={() => router.push('/dashboard/raciones')}
      className="tonal-layer-2 rounded-xl p-stack-lg md:p-stack-md flex flex-col gap-stack-md border border-border cursor-pointer hover:border-secondary transition-colors h-full"
    >
      <div className="flex flex-wrap items-center justify-between gap-stack-sm">
        <div className="flex items-center gap-stack-md">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary-container/40 text-secondary">
            <UtensilsCrossed aria-hidden className="h-[22px] w-[22px]" />
          </span>
          <div>
            <h5 className="font-label-md text-label-md text-primary uppercase tracking-wide">Contador de platos</h5>
            <p className="font-label-sm text-label-sm text-on-surface-variant">Lo que queda de cada plato</p>
          </div>
        </div>
        {(outCount > 0 || lowCount > 0) && (
          <div className="flex flex-wrap gap-stack-sm">
            {outCount > 0 && (
              <span className="rounded-full bg-error-container px-3 py-1 font-label-sm text-label-sm text-on-error-container">
                {outCount} {outCount === 1 ? 'agotado' : 'agotados'}
              </span>
            )}
            {lowCount > 0 && (
              <span className="rounded-full bg-warning/10 px-3 py-1 font-label-sm text-label-sm text-warning">
                {lowCount} {lowCount === 1 ? 'queda poco' : 'quedan pocos'}
              </span>
            )}
          </div>
        )}
      </div>

      {isLoading ? (
        <p className="font-label-md text-label-md text-on-surface-variant">Cargando…</p>
      ) : active.length === 0 ? (
        <p className="font-label-md text-label-md text-on-surface-variant">Sin platos con contador</p>
      ) : (
        <ul ref={fitToHeight ? listRef : undefined} className={`space-y-1${fitToHeight ? ' min-h-0 flex-1 overflow-hidden' : ''}`}>
          {active.slice(0, shown).map((c) => (
            <li key={c.id} className="flex items-start justify-between gap-stack-md text-sm leading-snug">
              {/* Nombre del TPV entero (hasta dos líneas) y en letra normal: recortado no se reconocía el plato. */}
              <span
                className={`min-w-0 line-clamp-2 break-words ${c.state === 'low' ? 'text-warning font-semibold' : 'text-primary'}`}
              >
                {c.name}
              </span>
              <span className={`shrink-0 tabular-nums ${STATE_CLASS[c.state]}`}>
                {c.state === 'out' ? 'Agotado' : c.available}
              </span>
            </li>
          ))}
          {hidden > 0 && <li className="font-label-sm text-label-sm text-on-surface-variant">+{hidden} más</li>}
        </ul>
      )}
    </div>
  );
}
