'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { BookOpen, ChevronRight, ClipboardPlus, Clock, NotebookPen, ShoppingCart, Tag } from 'lucide-react';
import type { ExpiringLabelsSummary, UpcomingProductionTask } from '@/hooks/use-dashboard-kpis';
import { salaTaskDayLabel, type SalaTask } from '@/hooks/use-sala-tasks';
import { useAuth } from '@/contexts/auth.context';
import { useSictedStatus } from '@/hooks/use-sicted';
import { sictedAlertsHref } from '@/lib/sicted-types';
import { usePortionOverview } from '@/hooks/use-raciones';
import { useTeamIncidents } from '@/hooks/use-team-incidents';
import { summarizeIncidents } from '@/lib/check-in-incidents';
import { KitchenTasksSection } from './kitchen-tasks-section';

type Tone = 'error' | 'warning' | 'neutral';

interface AttentionRowData {
  key: string;
  label: string;
  value: number;
  detail?: string;
  tone: Tone;
  href?: string;
  onClick?: () => void;
}

interface AttentionListScreenProps {
  /** null: la pantalla no muestra tareas (permiso o card desactivada). */
  tasks: {
    list: UpcomingProductionTask[];
    isLoading: boolean;
    onComplete: (task: UpcomingProductionTask) => Promise<unknown>;
    onPostpone?: (task: UpcomingProductionTask) => void;
    onLabel?: (task: UpcomingProductionTask) => void;
  } | null;
  /** Lo que la pantalla no muestra va a false o null. */
  sictedEnabled: boolean;
  expiringLabels: ExpiringLabelsSummary | null | undefined;
  showExpiring: boolean;
  dishesEnabled: boolean;
  staffEnabled: boolean;
  pendingOrders: number | null;
  unreadNotices: { count: number; onOpen: () => void } | null;
  salaTasks: SalaTask[] | null;
  kpisLoading: boolean;
  /** Accesos de la pantalla: fichar, notas, recetas… */
  shortcuts: { href: string; label: string; icon: 'fichar' | 'notas' | 'recetas' | 'etiquetar' | 'compras' | 'orden' }[];
}

const TONE_TEXT: Record<Tone, string> = { error: 'text-error', warning: 'text-warning', neutral: 'text-primary' };
const TONE_ORDER: Record<Tone, number> = { error: 0, warning: 1, neutral: 2 };
const SHORTCUT_ICON: Record<AttentionListScreenProps['shortcuts'][number]['icon'], ReactNode> = {
  fichar: <Clock aria-hidden className="h-5 w-5" />,
  notas: <NotebookPen aria-hidden className="h-5 w-5" />,
  recetas: <BookOpen aria-hidden className="h-5 w-5" />,
  etiquetar: <Tag aria-hidden className="h-5 w-5" />,
  compras: <ShoppingCart aria-hidden className="h-5 w-5" />,
  orden: <ClipboardPlus aria-hidden className="h-5 w-5" />,
};

const ROW =
  'flex min-h-[56px] w-full items-center gap-3 rounded-xl bg-surface-container px-4 py-2 text-left hover:bg-surface-container-high cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/** «Pan de Calatrava y 10 más». */
function andMore(first: string, more: number): string {
  return more > 0 ? `${first} y ${more} más` : first;
}

/**
 * Inicio en móvil y tablet: en vez de tarjetas, una lista de lo que pide
 * atención, de lo más urgente a lo menos, y las tareas de hoy debajo. Lo que
 * está a cero no sale. Cada fila lleva a su pantalla.
 */
export function AttentionListScreen(props: AttentionListScreenProps) {
  const { user } = useAuth();
  const sicted = useSictedStatus(props.sictedEnabled);
  const dishes = usePortionOverview(props.dishesEnabled);
  const staff = useTeamIncidents();

  const rows: AttentionRowData[] = [];
  if (props.sictedEnabled) {
    if (sicted.overdue.length > 0) {
      rows.push({
        key: 'sicted-overdue',
        label: 'SICTED atrasadas',
        value: sicted.overdue.length,
        detail: sicted.pendingToday.length > 0 ? `${sicted.pendingToday.length} hojas por hacer hoy` : undefined,
        tone: 'error',
        href: sictedAlertsHref(user?.role),
      });
    } else if (sicted.pendingToday.length > 0) {
      rows.push({ key: 'sicted-today', label: 'Hojas SICTED de hoy', value: sicted.pendingToday.length, tone: 'neutral', href: '/dashboard/sicted/hoy' });
    }
    if (sicted.withIssues.length > 0) {
      rows.push({ key: 'sicted-issues', label: 'SICTED con tareas mal', value: sicted.withIssues.length, tone: 'error', href: '/dashboard/sicted/hoy' });
    }
  }
  if (props.showExpiring && props.expiringLabels && props.expiringLabels.count > 0) {
    rows.push({
      key: 'expiring',
      label: 'Caducan',
      value: props.expiringLabels.count,
      detail: props.expiringLabels.nearest ? andMore(props.expiringLabels.nearest.itemName, props.expiringLabels.count - 1) : undefined,
      tone: 'error',
      href: '/dashboard/appcc/caducidades',
    });
  }
  if (props.staffEnabled && staff.allowed && staff.data && staff.data.counts.total > 0) {
    rows.push({ key: 'staff', label: 'Personal', value: staff.data.counts.total, detail: summarizeIncidents(staff.data.counts), tone: 'error', href: '/dashboard/check-in' });
  }
  if (props.dishesEnabled) {
    const out = (dishes.data?.counters ?? []).filter((c) => c.active && c.state === 'out').map((c) => c.name);
    if (out.length > 0) {
      rows.push({ key: 'dishes', label: 'Platos agotados', value: out.length, detail: out.slice(0, 2).join(', ') + (out.length > 2 ? '…' : ''), tone: 'warning', href: '/dashboard/raciones' });
    }
  }
  if (props.salaTasks) {
    const soon = props.salaTasks.filter((t) => {
      const day = salaTaskDayLabel(t);
      return t.status !== 'COMPLETADO' && (day === 'Hoy' || day === 'Mañana');
    });
    if (soon.length > 0) {
      const allergies = soon.some((t) => t.allergies?.trim());
      rows.push({
        key: 'sala',
        label: 'Sala hoy y mañana',
        value: soon.length,
        detail: allergies ? 'Con alergias: míralas' : undefined,
        tone: allergies ? 'error' : 'neutral',
        href: '/dashboard/sala-notificaciones',
      });
    }
  }
  if (props.pendingOrders) {
    rows.push({ key: 'orders', label: 'Pedidos pendientes', value: props.pendingOrders, tone: 'neutral', href: '/dashboard/compras' });
  }
  if (props.unreadNotices && props.unreadNotices.count > 0) {
    rows.push({ key: 'notices', label: 'Avisos sin leer', value: props.unreadNotices.count, tone: 'neutral', onClick: props.unreadNotices.onOpen });
  }
  rows.sort((a, b) => TONE_ORDER[a.tone] - TONE_ORDER[b.tone]);

  const loading = props.kpisLoading || (props.sictedEnabled && sicted.isLoading);

  return (
    <div className="mt-stack-md flex flex-col gap-stack-lg">
      <section aria-labelledby="attention-title" className="flex flex-col gap-2">
        <h2 id="attention-title" className="text-lg font-semibold text-primary">
          Pide atención
        </h2>
        {rows.length === 0 ? (
          <p className="rounded-xl bg-surface-container-low px-4 py-4 text-base text-on-surface-variant">
            {loading ? 'Cargando…' : 'Todo al día.'}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {rows.map((row) => {
              const body = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-medium text-primary">{row.label}</span>
                    {row.detail && <span className="block truncate text-sm text-on-surface-variant">{row.detail}</span>}
                  </span>
                  <span className={`text-xl font-bold ${TONE_TEXT[row.tone]}`}>{row.value}</span>
                  <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-on-surface-variant" />
                </>
              );
              return (
                <li key={row.key}>
                  {row.href ? (
                    <Link href={row.href} className={ROW}>
                      {body}
                    </Link>
                  ) : (
                    <button type="button" onClick={row.onClick} className={ROW}>
                      {body}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {props.tasks && (
        <KitchenTasksSection
          tasks={props.tasks.list}
          isLoading={props.tasks.isLoading}
          onComplete={props.tasks.onComplete}
          onPostpone={props.tasks.onPostpone}
          onLabel={props.tasks.onLabel}
          compact
        />
      )}

      {props.shortcuts.length > 0 && (
        <nav aria-label="Accesos" className="flex flex-wrap gap-2">
          {props.shortcuts.map((s) => (
            <Link
              key={s.href}
              href={s.href}
              className="flex min-h-[48px] items-center gap-2 rounded-xl border border-border px-4 text-base font-medium text-primary hover:border-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {SHORTCUT_ICON[s.icon]}
              {s.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
