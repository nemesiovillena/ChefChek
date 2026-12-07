'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { BookOpen, ChevronDown, Clock, Tag, TriangleAlert } from 'lucide-react';
import type { UpcomingProductionTask } from '@/hooks/use-dashboard-kpis';
import type { SalaTask } from '@/hooks/use-sala-tasks';
import { useSictedStatus } from '@/hooks/use-sicted';
import { useNotification } from '@/components/notification-system';
import { KitchenTaskRow, kitchenDayLabel } from './kitchen-task-row';
import { KitchenSalaPanel } from './kitchen-sala-panel';
import { RacionesDashboardCard } from './raciones-dashboard-card';

/** Tiempo para deshacer «Hecho» antes de guardarlo. */
const UNDO_MS = 5000;

interface KitchenListScreenProps {
  title: string;
  tasks: UpcomingProductionTask[];
  tasksLoading: boolean;
  /** Ver tareas (Producción o el permiso de solo tareas). */
  showTasks: boolean;
  onComplete: (task: UpcomingProductionTask) => Promise<unknown>;
  onPostpone?: (task: UpcomingProductionTask) => void;
  onLabel?: (task: UpcomingProductionTask) => void;
  /** null: Sala no activa o sin permiso. */
  sala: { tasks: SalaTask[] | undefined; isLoading: boolean; onOpen: (task: SalaTask) => void } | null;
  /** null: sin etiquetado. */
  expiringLabels: { count: number; isLoading: boolean } | null;
  showSicted: boolean;
  showRaciones: boolean;
  showRecipes: boolean;
  showLabels: boolean;
}

const HEADER_LINK =
  'flex min-h-[48px] items-center gap-2 rounded-xl border px-4 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/**
 * Inicio «Lista de cocina» (tablet de cocina): qué hay que hacer y marcarlo.
 * Las tareas de hoy, atrasadas y en marcha a la vista; las de mañana y
 * después, plegadas. Sala de hoy y mañana al lado y, arriba, solo lo que
 * cocina tiene que atender: SICTED atrasado, caducidades, etiquetar y recetas.
 */
export function KitchenListScreen(props: KitchenListScreenProps) {
  const { tasks, tasksLoading, onComplete } = props;
  const notify = useNotification();
  const { overdue } = useSictedStatus(props.showSicted);
  const [showLater, setShowLater] = useState(false);
  // «Hecho» espera UNDO_MS antes de guardar; mientras, la fila ofrece Deshacer.
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const forget = (id: string) => {
    timers.current.delete(id);
    setPendingIds((ids) => ids.filter((x) => x !== id));
  };

  const markDone = (task: UpcomingProductionTask) => {
    setPendingIds((ids) => [...ids, task.id]);
    timers.current.set(
      task.id,
      setTimeout(() => {
        onComplete(task)
          .catch(() =>
            notify({
              type: 'error',
              title: `No se pudo marcar «${task.title}»`,
              message: 'Sigue pendiente. Vuelve a pulsar Hecho.',
            }),
          )
          .finally(() => forget(task.id));
      }, UNDO_MS),
    );
  };

  const undo = (id: string) => {
    clearTimeout(timers.current.get(id));
    forget(id);
  };

  const isToday = (task: UpcomingProductionTask) =>
    task.status === 'IN_PROGRESS' || kitchenDayLabel(task.lotDate) === 'para hoy';
  const todayTasks = tasks.filter(isToday);
  const laterTasks = tasks.filter((t) => !isToday(t));

  const renderRow = (task: UpcomingProductionTask) => (
    <KitchenTaskRow
      key={task.id}
      task={task}
      pendingDone={pendingIds.includes(task.id)}
      onDone={() => markDone(task)}
      onUndo={() => undo(task.id)}
      onPostpone={props.onPostpone && (() => props.onPostpone?.(task))}
      onLabel={props.onLabel && (() => props.onLabel?.(task))}
    />
  );

  const expiring = props.expiringLabels;
  const today = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="mt-stack-md flex flex-col gap-stack-lg md:min-h-0 md:flex-1">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3 md:shrink-0">
        <div className="mr-auto">
          <h1 className="text-[28px] font-bold leading-tight text-primary">{props.title}</h1>
          <p className="text-[17px] text-on-surface-variant first-letter:uppercase">{today}</p>
        </div>
        {props.showSicted && overdue.length > 0 && (
          <Link href="/dashboard/sicted" className={`${HEADER_LINK} border-error text-error hover:bg-error-container/30`}>
            <TriangleAlert aria-hidden className="h-5 w-5" />
            SICTED: {overdue.length} {overdue.length === 1 ? 'hoja atrasada' : 'hojas atrasadas'}
          </Link>
        )}
        {expiring && (
          <Link
            href="/dashboard/appcc/caducidades"
            className={`${HEADER_LINK} ${
              expiring.count > 0 ? 'border-error text-error hover:bg-error-container/30' : 'border-border text-on-surface-variant hover:border-secondary hover:text-primary'
            }`}
          >
            <Clock aria-hidden className="h-5 w-5" />
            {expiring.isLoading ? 'Caducidades' : expiring.count > 0 ? `Caducan: ${expiring.count}` : 'Caducidades al día'}
          </Link>
        )}
        {props.showLabels && (
          <Link href="/dashboard/etiquetado/nueva" className={`${HEADER_LINK} border-border text-primary hover:border-secondary`}>
            <Tag aria-hidden className="h-5 w-5" />
            Etiquetar
          </Link>
        )}
        {props.showRecipes && (
          <Link href="/dashboard/recipes" className={`${HEADER_LINK} border-border text-primary hover:border-secondary`}>
            <BookOpen aria-hidden className="h-5 w-5" />
            Recetas
          </Link>
        )}
      </header>

      <div className="flex flex-col gap-stack-lg md:min-h-0 md:flex-1 lg:flex-row">
        {props.showTasks && (
          <section aria-labelledby="kitchen-tasks-title" className="flex flex-col gap-3 md:min-h-0 lg:flex-[2_1_0%] lg:overflow-y-auto lg:pr-1">
            <h2 id="kitchen-tasks-title" className="flex items-baseline gap-3 text-[22px] font-semibold text-primary">
              Qué hay que hacer
              {!tasksLoading && <span className="text-[17px] font-normal text-on-surface-variant">{todayTasks.length} para hoy</span>}
            </h2>
            {tasksLoading ? (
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
        )}

        {(props.sala || props.showRaciones) && (
          <aside className="flex flex-col gap-stack-lg md:min-h-0 lg:flex-[1_1_0%] lg:overflow-y-auto lg:border-l lg:border-border lg:pl-stack-lg">
            {props.sala && <KitchenSalaPanel {...props.sala} />}
            {props.showRaciones && <RacionesDashboardCard />}
          </aside>
        )}
      </div>
    </div>
  );
}
