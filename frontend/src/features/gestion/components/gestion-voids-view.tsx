'use client';

import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import { presetRange } from '@/lib/cuiner-sales-report-ranges';
import { inputCls, labelCls } from '@/app/dashboard/check-in/components/check-in-form-styles';
import { type VoidLine, type VoidsTotals, useGestionVoids } from '../api/gestion-api';
import { type VoidOutcome, filterVoidDays } from '../gestion-voids-filter';
import { formatEuros, formatQty } from '../gestion-format';
import { TicketDetailDialog } from './ticket-detail-dialog';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

const cardCls = 'rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container)] p-4';
const statLabel = 'text-xs font-medium uppercase tracking-wide text-[var(--on-surface-variant)]';
const navBtn =
  'flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container)] text-[var(--on-surface)] transition hover:bg-[var(--surface-container-high)] disabled:opacity-40';

const dateOf = (iso: string) => new Date(`${iso}T00:00:00`);

/** «Semana del 1 al 7 de diciembre» o, si cruza de mes, «del 29 de diciembre al 4 de enero». */
function weekTitle(from: string, to: string): string {
  const a = dateOf(from);
  const b = dateOf(to);
  const end = `${b.getDate()} de ${MONTHS[b.getMonth()]}`;
  return a.getMonth() === b.getMonth()
    ? `Semana del ${a.getDate()} al ${end}`
    : `Semana del ${a.getDate()} de ${MONTHS[a.getMonth()]} al ${end}`;
}

const dayTitle = (iso: string) => {
  const d = dateOf(iso);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()}`;
};

const lines = (n: number) => `${n} ${n === 1 ? 'línea' : 'líneas'}`;

function Stat({ label, totals, hint }: { label: string; totals: VoidsTotals; hint: string }) {
  return (
    <div className={cardCls}>
      <div className={statLabel}>{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-[var(--on-surface)]">{formatEuros(totals.total)}</div>
      <div className="mt-1 text-xs text-[var(--on-surface-variant)]">
        {lines(totals.lines)}
        {hint && ` · ${hint}`}
      </div>
    </div>
  );
}

/** Etiqueta de qué pasó con la línea: se volvió a marcar (corregido) o no se cobró. */
function Outcome({ line }: { line: VoidLine }) {
  return line.chargedUnits === null ? (
    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">
      Quitado de la cuenta
    </span>
  ) : (
    <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-900 dark:bg-blue-900/40 dark:text-blue-200">
      Corregido · cobró {formatQty(line.chargedUnits)}
    </span>
  );
}

const grid = 'grid grid-cols-[3.5rem_3.5rem_8rem_minmax(10rem,1fr)_3.5rem_6.5rem_12rem] items-center gap-3';

/**
 * Lo anulado en el TPV semana a semana (lunes a domingo): separa lo que se
 * corrigió (se anuló y se volvió a marcar) de lo que se quitó de la cuenta.
 */
export function GestionVoidsView() {
  const [weekOffset, setWeekOffset] = useState(0);
  const [openId, setOpenId] = useState<number | null>(null);
  const ref = new Date();
  ref.setDate(ref.getDate() + weekOffset * 7);
  const range = presetRange('thisWeek', ref);
  const { data, isLoading, isFetching, error } = useGestionVoids(range);
  const [waiter, setWaiter] = useState('');
  const [outcome, setOutcome] = useState<VoidOutcome>('all');
  const filtered = waiter !== '' || outcome !== 'all';
  const days = useMemo(() => (data ? filterVoidDays(data.days, waiter, outcome) : []), [data, waiter, outcome]);
  const shown = days.reduce((t, d) => ({ lines: t.lines + d.lines, total: t.total + d.total }), { lines: 0, total: 0 });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={navBtn} aria-label="Semana anterior" onClick={() => setWeekOffset((w) => w - 1)}>
          <ChevronLeft className="h-5 w-5" strokeWidth={1.5} />
        </button>
        <h2 className="text-lg font-semibold text-[var(--on-surface)]">{weekTitle(range.from, range.to)}</h2>
        <button
          type="button"
          className={navBtn}
          aria-label="Semana siguiente"
          disabled={weekOffset >= 0}
          onClick={() => setWeekOffset((w) => w + 1)}
        >
          <ChevronRight className="h-5 w-5" strokeWidth={1.5} />
        </button>
        {isFetching && !isLoading && (
          <Loader2 className="h-4 w-4 animate-spin text-[var(--on-surface-variant)]" aria-label="Actualizando" />
        )}
      </div>

      {error && <p className="text-sm text-[var(--error)]">No se pudieron cargar las anulaciones: {error.message}</p>}
      {isLoading && <Loader2 className="mx-auto h-6 w-6 animate-spin text-[var(--on-surface-variant)]" />}

      {data && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Total anulado" totals={data.totals} hint="" />
            <Stat label="Corregido" totals={data.corrected} hint="se volvieron a marcar" />
            <Stat label="Quitado de la cuenta" totals={data.removed} hint="no se cobraron" />
            <div className={cardCls}>
              <div className={statLabel}>Por camarero</div>
              {data.waiters.length === 0 ? (
                <div className="mt-2 text-sm text-[var(--on-surface-variant)]">—</div>
              ) : (
                <ul className="mt-2 space-y-1 text-sm tabular-nums text-[var(--on-surface)]">
                  {data.waiters.map((w) => (
                    <li key={w.name} className="flex justify-between gap-2">
                      <span className="truncate">
                        {w.name} · {w.lines}
                      </span>
                      <span className="shrink-0">{formatEuros(w.total)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {data.days.length > 0 && (
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex min-w-[12rem] flex-col">
                <span className={labelCls}>Camarero</span>
                <select className={inputCls} value={waiter} onChange={(e) => setWaiter(e.target.value)}>
                  <option value="">Todos</option>
                  {data.waiters.map((w) => (
                    <option key={w.name} value={w.name}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex min-w-[12rem] flex-col">
                <span className={labelCls}>Qué pasó</span>
                <select className={inputCls} value={outcome} onChange={(e) => setOutcome(e.target.value as VoidOutcome)}>
                  <option value="all">Todo</option>
                  <option value="corrected">Corregido</option>
                  <option value="removed">Quitado de la cuenta</option>
                </select>
              </label>
              {filtered && (
                <p className="pb-3 text-sm tabular-nums text-[var(--on-surface-variant)]">
                  Mostrando {lines(shown.lines)} · {formatEuros(shown.total)}
                </p>
              )}
            </div>
          )}

          {days.length === 0 ? (
            <p className={`${cardCls} text-center text-sm text-[var(--on-surface-variant)]`}>
              {data.days.length === 0 ? 'Ninguna anulación esta semana.' : 'Ninguna anulación con estos filtros.'}
            </p>
          ) : (
            <div className={`${cardCls} overflow-x-auto`}>
              <div className="min-w-[52rem]">
                <div className={`${grid} border-b border-[var(--outline-variant)] pb-2 text-xs text-[var(--on-surface-variant)]`}>
                  <span>Hora</span>
                  <span>Mesa</span>
                  <span>Camarero</span>
                  <span>Producto</span>
                  <span className="text-right">Uds.</span>
                  <span className="text-right">Importe</span>
                  <span>Qué pasó</span>
                </div>
                {days.map((day) => (
                  <section key={day.date} aria-label={dayTitle(day.date)}>
                    <div className="flex justify-between pb-1 pt-4 text-sm font-semibold text-[var(--on-surface)]">
                      <span>{dayTitle(day.date)}</span>
                      <span className="tabular-nums">
                        {lines(day.lines)} · {formatEuros(day.total)}
                      </span>
                    </div>
                    <ul className="divide-y divide-[var(--outline-variant)]">
                      {day.items.map((l) => (
                        <li key={`${l.ticketId}-${l.line}`}>
                          <button
                            type="button"
                            onClick={() => setOpenId(l.ticketId)}
                            title={`Ver ticket ${l.ticketId}`}
                            className={`${grid} w-full py-2 text-left text-sm text-[var(--on-surface)] transition hover:bg-[var(--surface-container-high)]`}
                          >
                            <span className="text-[var(--on-surface-variant)]">{l.openedAt ?? '—'}</span>
                            <span>{l.table ?? '—'}</span>
                            <span className="truncate">{l.waiter ?? '—'}</span>
                            <span className="truncate">{l.name}</span>
                            <span className="text-right tabular-nums">{formatQty(l.units)}</span>
                            <span className="text-right font-medium tabular-nums">{formatEuros(l.total)}</span>
                            <span>
                              <Outcome line={l} />
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </div>
          )}
          <p className="text-xs text-[var(--on-surface-variant)]">
            La hora es la de apertura del ticket. Pulsa una línea para ver el ticket entero.
          </p>
        </>
      )}

      <TicketDetailDialog id={openId} onClose={() => setOpenId(null)} />
    </div>
  );
}
