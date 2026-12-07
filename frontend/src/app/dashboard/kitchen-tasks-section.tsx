'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { UpcomingProductionTask } from '@/hooks/use-dashboard-kpis';
import { useDelayedTaskComplete } from '@/hooks/use-delayed-task-complete';
import { KitchenTaskRow, kitchenDayLabel } from './kitchen-task-row';

interface KitchenTasksSectionProps {
  tasks: UpcomingProductionTask[];
  isLoading: boolean;
  onComplete: (task: UpcomingProductionTask) => Promise<unknown>;
  onPostpone?: (task: UpcomingProductionTask) => void;
  onLabel?: (task: UpcomingProductionTask) => void;
  /** Tareas a la vista; la lista de cocina la hace desplazable en su columna. */
  className?: string;
  /** Texto más pequeño para el móvil. */
  compact?: boolean;
}

/**
 * «Qué hay que hacer»: las tareas de hoy, atrasadas y en marcha a la vista, y
 * las de mañana y después plegadas. Cada una se marca con «Hecho» y unos
 * segundos para deshacer. La usan la lista de cocina y el inicio en móvil.
 */
export function KitchenTasksSection({
  tasks,
  isLoading,
  onComplete,
  onPostpone,
  onLabel,
  className = '',
  compact = false,
}: KitchenTasksSectionProps) {
  const [showLater, setShowLater] = useState(false);
  const done = useDelayedTaskComplete(onComplete);

  const isToday = (task: UpcomingProductionTask) =>
    task.status === 'IN_PROGRESS' || kitchenDayLabel(task.lotDate) === 'para hoy';
  const todayTasks = tasks.filter(isToday);
  const laterTasks = tasks.filter((t) => !isToday(t));

  const renderRow = (task: UpcomingProductionTask) => (
    <KitchenTaskRow
      key={task.id}
      task={task}
      pendingDone={done.isPending(task.id)}
      onDone={() => done.markDone(task)}
      onUndo={() => done.undo(task.id)}
      onPostpone={onPostpone && (() => onPostpone(task))}
      onLabel={onLabel && (() => onLabel(task))}
    />
  );

  return (
    <section aria-labelledby="kitchen-tasks-title" className={`flex flex-col gap-3 ${className}`}>
      <h2
        id="kitchen-tasks-title"
        className={`flex items-baseline gap-3 font-semibold text-primary ${compact ? 'text-lg' : 'text-[22px]'}`}
      >
        {compact ? 'Tareas de hoy' : 'Qué hay que hacer'}
        {!isLoading && (
          <span className={`font-normal text-on-surface-variant ${compact ? 'text-base' : 'text-[17px]'}`}>
            {compact ? todayTasks.length : `${todayTasks.length} para hoy`}
          </span>
        )}
      </h2>
      {isLoading ? (
        <div aria-hidden className="flex flex-col gap-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-[84px] animate-pulse rounded-xl bg-surface-container" />
          ))}
        </div>
      ) : todayTasks.length === 0 ? (
        <p className="rounded-xl bg-surface-container-low px-5 py-6 text-lg text-on-surface-variant">
          Nada pendiente para hoy.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">{todayTasks.map(renderRow)}</ul>
      )}
      {laterTasks.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={showLater}
            onClick={() => setShowLater((v) => !v)}
            className="flex min-h-[56px] items-center justify-between rounded-xl border border-border px-5 text-lg font-semibold text-on-surface-variant hover:border-secondary hover:text-primary cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Mañana y después ({laterTasks.length})
            <ChevronDown aria-hidden className={`h-6 w-6 transition-transform ${showLater ? 'rotate-180' : ''}`} />
          </button>
          {showLater && <ul className="flex flex-col gap-3">{laterTasks.map(renderRow)}</ul>}
        </>
      )}
    </section>
  );
}
