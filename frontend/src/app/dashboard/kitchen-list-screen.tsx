'use client';

import Link from 'next/link';
import { BookOpen, ClipboardPlus, Clock, IdCard, NotebookPen, ShoppingCart, Tag, TriangleAlert } from 'lucide-react';
import type { UpcomingProductionTask } from '@/hooks/use-dashboard-kpis';
import type { SalaTask } from '@/hooks/use-sala-tasks';
import { useAuth } from '@/contexts/auth.context';
import { useSictedStatus } from '@/hooks/use-sicted';
import { sictedAlertsHref } from '@/lib/sicted-types';
import { KitchenTasksSection } from './kitchen-tasks-section';
import { ManagerSalaWeek } from './manager-sala-week';
import { RacionesDashboardCard } from './raciones-dashboard-card';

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
  /** Pedidos pendientes de Compras; null: sin acceso. */
  pendingOrders?: number | null;
  showFichar?: boolean;
  showNotas?: boolean;
  showCrearOrden?: boolean;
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
  const { user } = useAuth();
  const { overdue, withIssues } = useSictedStatus(props.showSicted);

  const expiring = props.expiringLabels;
  const today = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="mt-stack-md flex flex-col gap-stack-lg md:min-h-0 md:flex-1">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3 md:shrink-0">
        <div className="mr-auto">
          <h1 className="text-[28px] font-bold leading-tight text-primary">{props.title}</h1>
          <p className="text-[17px] text-on-surface-variant first-letter:uppercase">{today}</p>
        </div>
        {props.showSicted && (overdue.length > 0 || withIssues.length > 0) && (
          <Link href={sictedAlertsHref(user?.role)} className={`${HEADER_LINK} border-error text-error hover:bg-error-container/30`}>
            <TriangleAlert aria-hidden className="h-5 w-5" />
            SICTED:{' '}
            {[
              overdue.length > 0 && `${overdue.length} ${overdue.length === 1 ? 'hoja atrasada' : 'hojas atrasadas'}`,
              withIssues.length > 0 && `${withIssues.length} con fallos`,
            ]
              .filter(Boolean)
              .join(' · ')}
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
        {props.pendingOrders != null && props.pendingOrders > 0 && (
          <Link href="/dashboard/compras" className={`${HEADER_LINK} border-border text-primary hover:border-secondary`}>
            <ShoppingCart aria-hidden className="h-5 w-5" strokeWidth={1.5} />
            Pedidos: {props.pendingOrders}
          </Link>
        )}
        {props.showFichar && (
          <Link href="/fichar" className={`${HEADER_LINK} border-border text-primary hover:border-secondary`}>
            <IdCard aria-hidden className="h-5 w-5" strokeWidth={1.5} />
            Fichar
          </Link>
        )}
        {props.showNotas && (
          <Link href="/dashboard/notas" className={`${HEADER_LINK} border-border text-primary hover:border-secondary`}>
            <NotebookPen aria-hidden className="h-5 w-5" strokeWidth={1.5} />
            Notas
          </Link>
        )}
        {props.showCrearOrden && (
          <Link href="/dashboard/production" className={`${HEADER_LINK} border-border text-primary hover:border-secondary`}>
            <ClipboardPlus aria-hidden className="h-5 w-5" strokeWidth={1.5} />
            Crear orden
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
          <KitchenTasksSection
            tasks={props.tasks}
            isLoading={props.tasksLoading}
            onComplete={props.onComplete}
            onPostpone={props.onPostpone}
            onLabel={props.onLabel}
            className="md:min-h-0 lg:flex-[2_1_0%] lg:overflow-y-auto lg:pr-1"
          />
        )}

        {(props.sala || props.showRaciones) && (
          <aside className="flex flex-col gap-stack-lg md:min-h-0 lg:flex-[1_1_0%] lg:overflow-y-auto lg:border-l lg:border-border lg:pl-stack-lg">
            {props.sala && <ManagerSalaWeek {...props.sala} />}
            {/* Envuelta: la card trae h-full para el bento y aquí estiraría hasta el fondo. */}
            {props.showRaciones && (
              <div>
                <RacionesDashboardCard />
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
