'use client';

import Link from 'next/link';
import { Check, Undo2 } from 'lucide-react';
import type { UpcomingProductionTask } from '@/hooks/use-dashboard-kpis';
import { useDelayedTaskComplete } from '@/hooks/use-delayed-task-complete';
import { kitchenDayLabel } from './kitchen-task-row';

interface ManagerPrepTasksCompactProps {
  tasks: UpcomingProductionTask[];
  isLoading: boolean;
  onComplete: (task: UpcomingProductionTask) => Promise<unknown>;
  /** Con permiso de Producción: enlace a la lista completa. */
  canOpenProduction: boolean;
}

/**
 * Producción en la lista de gerencia: secundaria, así que va compacta. Lo de
 * hoy (lo atrasado y lo que está en marcha) con su casilla para darlo por hecho, con unos segundos
 * para deshacer como en la lista de cocina.
 */
export function ManagerPrepTasksCompact({ tasks, isLoading, onComplete, canOpenProduction }: ManagerPrepTasksCompactProps) {
  const done = useDelayedTaskComplete(onComplete);
  const today = tasks.filter((t) => t.status === 'IN_PROGRESS' || kitchenDayLabel(t.lotDate) === 'para hoy');
  const later = tasks.length - today.length;

  return (
    <section aria-labelledby="manager-prep-title" className="flex flex-col gap-2.5">
      <h2 id="manager-prep-title" className="sticky top-0 z-10 bg-background pb-1 flex items-baseline gap-2.5 text-xl font-semibold text-primary">
        Producción de hoy
        {!isLoading && <span className="text-[15px] font-normal text-on-surface-variant">{today.length}</span>}
      </h2>
      {isLoading ? (
        <div aria-hidden className="h-20 animate-pulse rounded-xl bg-surface-container" />
      ) : today.length === 0 ? (
        <p className="text-base text-on-surface-variant">Nada pendiente para hoy.</p>
      ) : (
        <ul className="rounded-xl bg-surface-container-low px-2 py-1">
          {today.map((task) => {
            const pending = done.isPending(task.id);
            const who = task.assignedStaffNames.length > 0 ? task.assignedStaffNames.join(', ') : 'Sin asignar';
            return (
              <li key={task.id} className="flex min-h-[44px] items-center gap-3 px-2">
                <button
                  type="button"
                  onClick={() => (pending ? done.undo(task.id) : done.markDone(task))}
                  aria-label={pending ? `Deshacer «${task.title}»` : `Marcar «${task.title}» como hecha`}
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    pending ? 'border-primary bg-primary text-primary-foreground' : 'border-outline-variant hover:border-secondary'
                  }`}
                >
                  {pending && <Check aria-hidden className="h-4 w-4" />}
                </button>
                <span className={`min-w-0 flex-1 truncate text-[15px] ${pending ? 'text-on-surface-variant line-through' : 'text-primary'}`}>
                  {task.title}
                </span>
                {pending ? (
                  <button
                    type="button"
                    onClick={() => done.undo(task.id)}
                    className="flex shrink-0 items-center gap-1 text-[13px] font-medium text-secondary cursor-pointer"
                  >
                    <Undo2 aria-hidden className="h-3.5 w-3.5" /> Deshacer
                  </button>
                ) : (
                  <span className="shrink-0 text-[13px] text-on-surface-variant">{who}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canOpenProduction && (later > 0 || today.length > 0) && (
        <Link href="/dashboard/production/tasks" className="flex min-h-[44px] items-center px-1 text-sm font-medium text-secondary hover:text-primary">
          {later > 0 ? `Todas las tareas (${later} más adelante) →` : 'Todas las tareas →'}
        </Link>
      )}
    </section>
  );
}
