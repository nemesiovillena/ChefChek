'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ClipboardPlus, Clock, ShoppingCart, TriangleAlert } from 'lucide-react';
import type { UpcomingProductionTask } from '@/hooks/use-dashboard-kpis';
import type { SalaTask } from '@/hooks/use-sala-tasks';
import { useSictedStatus } from '@/hooks/use-sicted';
import { ManagerAttentionSection } from './manager-attention-section';
import { ManagerSalaWeek } from './manager-sala-week';
import { ManagerPrepTasksCompact } from './manager-prep-tasks-compact';
import { RacionesDashboardCard } from './raciones-dashboard-card';
import { NotasDashboardCard } from './notas-dashboard-card';
import { PersonalDashboardCard } from './personal-dashboard-card';

interface ManagerListScreenProps {
  title: string;
  /** null: sin permiso de tareas. */
  tasks: { list: UpcomingProductionTask[]; isLoading: boolean; onComplete: (task: UpcomingProductionTask) => Promise<unknown>; canOpenProduction: boolean } | null;
  /** null: Sala no activa o sin permiso. */
  sala: { tasks: SalaTask[] | undefined; isLoading: boolean; onOpen: (task: SalaTask) => void } | null;
  attention: Parameters<typeof ManagerAttentionSection>[0]['alerts'];
  pendingOrders: number | null;
  /** null: sin etiquetado. */
  expiringLabels: { count: number; isLoading: boolean } | null;
  showSicted: boolean;
  showRaciones: boolean;
  showNotas: boolean;
  /** Incidencias de fichaje del personal, para quien gestiona el equipo. */
  showPersonal?: boolean;
  showCompras: boolean;
  showCrearOrden: boolean;
}

const HEADER_LINK =
  'flex min-h-[48px] items-center gap-2 rounded-xl border px-4 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';
const URGENT = 'border-error text-error hover:bg-error-container/30';
const NEUTRAL = 'border-border text-primary hover:border-secondary';

// Sin anclaje de scroll: al llegar los datos la columna se quedaba desplazada y ocultaba el primer día.
// Cada columna se encoge y hace scroll solo desde xl, cuando van lado a lado. Apiladas
// (md a lg) conservan su alto: encogidas, su contenido se pintaba sobre la siguiente.
const COLUMN = 'flex flex-col gap-stack-lg xl:min-h-0 xl:overflow-y-auto [overflow-anchor:none]';

/**
 * Inicio «Lista de gerencia» (pantalla del ordenador): lo que pide atención
 * agrupado, Sala de la semana en el centro (lo que más se mira) y, al lado,
 * producción, contador de platos y notas en pequeño. Arriba, como en la lista
 * de cocina, solo lo urgente y los accesos de cada día.
 */
export function ManagerListScreen(props: ManagerListScreenProps) {
  const { overdue, pendingValidation } = useSictedStatus(props.showSicted);
  const expiring = props.expiringLabels;
  const today = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });

  const side: ReactNode[] = [];
  if (props.showPersonal) side.push(<div key="personal"><PersonalDashboardCard /></div>);
  if (props.tasks) {
    side.push(<ManagerPrepTasksCompact key="prep" tasks={props.tasks.list} isLoading={props.tasks.isLoading} onComplete={props.tasks.onComplete} canOpenProduction={props.tasks.canOpenProduction} />);
  }
  // Envueltas: las cards traen h-full para la rejilla y aquí estirarían hasta el fondo.
  if (props.showRaciones) side.push(<div key="raciones"><RacionesDashboardCard /></div>);
  if (props.showNotas) side.push(<div key="notas"><NotasDashboardCard sharedDevice={false} /></div>);

  return (
    <div className="mt-stack-md flex flex-col gap-stack-lg md:min-h-0 md:flex-1">
      <header className="flex flex-wrap items-center gap-x-3.5 gap-y-3 md:shrink-0">
        <div className="mr-auto">
          <h1 className="text-[28px] font-bold leading-tight text-primary">{props.title}</h1>
          <p className="text-[17px] text-on-surface-variant first-letter:uppercase">{today}</p>
        </div>
        {props.showSicted && overdue.length > 0 && (
          <Link href="/dashboard/sicted" className={`${HEADER_LINK} ${URGENT}`}>
            <TriangleAlert aria-hidden className="h-5 w-5" />
            SICTED: {overdue.length} {overdue.length === 1 ? 'hoja atrasada' : 'hojas atrasadas'}
          </Link>
        )}
        {props.showSicted && pendingValidation.length > 0 && (
          <Link href="/dashboard/sicted" className={`${HEADER_LINK} ${NEUTRAL}`}>
            {pendingValidation.length} {pendingValidation.length === 1 ? 'hoja por validar' : 'hojas por validar'}
          </Link>
        )}
        {expiring && !expiring.isLoading && expiring.count > 0 && (
          <Link href="/dashboard/appcc/caducidades" className={`${HEADER_LINK} ${URGENT}`}>
            <Clock aria-hidden className="h-5 w-5" />
            Caducan: {expiring.count}
          </Link>
        )}
        {props.showCompras && (
          <Link href="/dashboard/compras" className={`${HEADER_LINK} ${NEUTRAL}`}>
            <ShoppingCart aria-hidden className="h-5 w-5" />
            Compras
          </Link>
        )}
        {props.showCrearOrden && (
          <Link href="/dashboard/production" className={`${HEADER_LINK} border-primary bg-primary text-primary-foreground hover:opacity-90`}>
            <ClipboardPlus aria-hidden className="h-5 w-5" />
            Crear orden de producción
          </Link>
        )}
      </header>

      {/* De md a lg la pantalla tiene alto fijo y las columnas van apiladas: hace scroll este bloque. */}
      <div className="flex flex-col gap-stack-lg md:min-h-0 md:flex-1 md:overflow-y-auto [overflow-anchor:none] xl:grid xl:grid-cols-[1fr_1.25fr_0.8fr] xl:gap-0 xl:overflow-visible">
        <ManagerAttentionSection
          pendingOrders={props.pendingOrders}
          alerts={props.attention}
          className={`${COLUMN} xl:pr-stack-lg`}
        />
        {props.sala && (
          <ManagerSalaWeek {...props.sala} className={`${COLUMN} xl:border-l xl:border-border xl:px-stack-lg`} />
        )}
        {side.length > 0 && (
          <aside className={`${COLUMN} xl:border-l xl:border-border xl:pl-stack-lg`}>{side}</aside>
        )}
      </div>
    </div>
  );
}
