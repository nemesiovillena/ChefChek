'use client';

import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth.context';
import { useSictedStatus } from '@/hooks/use-sicted';
import { canManageSicted, sictedAlertsHref } from '@/lib/sicted-types';
import { useRowsThatFit } from '@/hooks/use-rows-that-fit';
import { BadgeCheck, Circle, CircleCheckBig } from 'lucide-react';

// Hojas pendientes que se nombran antes de medir el alto de la card; luego,
// las que caben enteras. El resto se resume en "+N más".
const PENDING_LIST_LIMIT = 4;

/**
 * Card SICTED del dashboard: hojas de hoy que faltan (con su nombre), y avisos
 * de hojas vencidas sin completar y de hojas de hoy con tareas mal. «Por
 * validar» solo lo ve el encargado, que es quien valida. La card abre Hojas de
 * hoy; los avisos del encargado abren la portada SICTED, y los del resto, Hojas
 * de hoy (que los lista sin las pantallas de gestión).
 */
/** fitToHeight: la card llena una celda de la rejilla y nombra las hojas que caben enteras. */
export function SictedDashboardCard({ fitToHeight = false }: { fitToHeight?: boolean }) {
  const router = useRouter();
  const { user } = useAuth();
  const canManage = canManageSicted(user?.role);
  const { runsToday, pendingToday, pendingValidation, overdue, withIssues, isLoading } = useSictedStatus();
  // Filas que caben enteras en la lista (la última, "+N más", si no caben todas).
  const { ref: listRef, rows } = useRowsThatFit(PENDING_LIST_LIMIT, 1);
  const limit = fitToHeight ? rows : PENDING_LIST_LIMIT;
  const shown = pendingToday.length <= limit ? pendingToday.length : Math.max(limit - 1, 0);
  const hidden = pendingToday.length - shown;

  const openAlerts = (e: React.MouseEvent) => {
    e.stopPropagation();
    router.push(sictedAlertsHref(user?.role));
  };

  return (
    <div
      onClick={() => router.push('/dashboard/sicted/hoy')}
      className="group tonal-layer-2 rounded-xl p-stack-lg md:p-stack-md flex flex-col gap-stack-md border border-border cursor-pointer hover:border-secondary transition-colors h-full"
    >
      <div className="flex flex-wrap items-center justify-between gap-stack-sm">
        <div className="flex items-center gap-stack-md">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary-container/40 text-secondary">
            <BadgeCheck aria-hidden className="h-[22px] w-[22px]" />
          </span>
          <div>
            <h5 className="font-label-md text-label-md text-primary uppercase tracking-wide">SICTED</h5>
            <p className="font-label-sm text-label-sm text-on-surface-variant">Hojas de hoy</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-stack-sm">
          {canManage && pendingValidation.length > 0 && (
            <button
              type="button"
              onClick={openAlerts}
              className="rounded-full border border-secondary px-3 py-1 font-label-sm text-label-sm text-secondary hover:bg-surface-container-low"
            >
              {pendingValidation.length} por validar
            </button>
          )}
          {overdue.length > 0 && (
            <button
              type="button"
              onClick={openAlerts}
              className="rounded-full bg-error-container px-3 py-1 font-label-sm text-label-sm text-on-error-container"
            >
              Atrasadas: {overdue.length}
            </button>
          )}
          {withIssues.length > 0 && (
            <button
              type="button"
              onClick={openAlerts}
              className="rounded-full bg-error-container px-3 py-1 font-label-sm text-label-sm text-on-error-container"
            >
              Con tareas mal: {withIssues.length}
            </button>
          )}
        </div>
      </div>

      {isLoading ? (
        <p className="font-label-md text-label-md text-on-surface-variant">Cargando…</p>
      ) : runsToday.length === 0 ? (
        <p className="font-label-md text-label-md text-on-surface-variant">Hoy no hay hojas</p>
      ) : pendingToday.length === 0 ? (
        <p className="flex items-center gap-stack-sm font-headline-md text-headline-md text-primary">
          <CircleCheckBig aria-hidden className="h-[28px] w-[28px]" />
          Todo hecho por hoy
        </p>
      ) : (
        <div className={`flex flex-col gap-stack-md md:flex-row${fitToHeight ? ' min-h-0 flex-1' : ' md:items-start'}`}>
          <div className="md:w-32 md:shrink-0 md:self-start">
            <span className="font-headline-lg text-headline-lg text-primary">{pendingToday.length}</span>
            <p className="font-label-sm text-label-sm text-on-surface-variant">
              de {runsToday.length} por hacer
            </p>
          </div>
          <ul ref={fitToHeight ? listRef : undefined} className={`min-w-0 flex-1 space-y-1${fitToHeight ? ' min-h-0 overflow-hidden' : ''}`}>
            {pendingToday.slice(0, shown).map((run) => (
              <li key={run.id} className="flex min-w-0 items-center gap-stack-sm font-label-md text-label-md text-primary">
                <Circle aria-hidden className="h-[16px] w-[16px] shrink-0 text-on-surface-variant" />
                <span className="truncate">
                  {run.template.name}
                  <span className="text-on-surface-variant"> · {run.template.area}</span>
                </span>
              </li>
            ))}
            {hidden > 0 && <li className="font-label-sm text-label-sm text-on-surface-variant">+{hidden} más</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
