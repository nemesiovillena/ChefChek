import type { VoidsSummary } from './api/gestion-api';

export type VoidOutcome = 'all' | 'corrected' | 'removed';
const NO_WAITER = 'Sin camarero';

/** Días con solo las líneas que pasan los filtros, con sus totales rehechos. */
export function filterVoidDays(days: VoidsSummary['days'], waiter: string, outcome: VoidOutcome) {
  return days
    .map((day) => {
      const items = day.items.filter(
        (l) =>
          (!waiter || (l.waiter ?? NO_WAITER) === waiter) &&
          (outcome === 'all' || (outcome === 'removed') === (l.chargedUnits === null)),
      );
      const total = Math.round(items.reduce((n, l) => n + l.total, 0) * 100) / 100;
      return { ...day, items, lines: items.length, total };
    })
    .filter((day) => day.items.length > 0);
}
