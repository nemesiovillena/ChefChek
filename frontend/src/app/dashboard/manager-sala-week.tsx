'use client';

import { plural } from '@/lib/utils';
import { splitGuestCount, totalGuests } from '@/lib/guest-count';
import Link from 'next/link';
import { SalaTaskServiceChip } from '@/components/sala-tasks/sala-task-week-markers';
import { MessageSquareText, TriangleAlert } from 'lucide-react';
import {
  compareSalaTasksByEventDate,
  groupSalaTasksByWeek,
  salaTaskDisplayName,
  salaTaskMissingMenu,
  type SalaTask,
} from '@/hooks/use-sala-tasks';

interface ManagerSalaWeekProps {
  tasks: SalaTask[] | undefined;
  isLoading: boolean;
  onOpen: (task: SalaTask) => void;
  className?: string;
}

const guests = (task: SalaTask) => totalGuests(task.guestCount);

const dayKey = (task: SalaTask) => new Date(task.eventDate).toDateString();

function dayHeading(task: SalaTask): string {
  const label = new Date(task.eventDate).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Cifra en grande y el resto («menús y 5 niños») en pequeño debajo, sin salirse de su columna. */
function GuestCount({ value }: { value: SalaTask['guestCount'] }) {
  const { figure, detail } = splitGuestCount(value);
  return (
    <span className="w-16 shrink-0 text-primary">
      {(figure || !detail) && (
        <span className={`block font-semibold tabular-nums leading-none ${figure.length > 3 ? 'text-lg' : 'text-[26px]'}`}>
          {figure || '–'}
        </span>
      )}
      {detail && <span className="mt-1 block break-words text-[13px] leading-tight text-on-surface-variant">{detail}</span>}
    </span>
  );
}

/**
 * Sala de la semana para gerencia: reservas de hoy al domingo, por día y con
 * el total de comensales de cada día. Alergias en rojo y «Falta menú» en
 * aviso, que es lo que gerencia tiene que cerrar. Las observaciones, si las
 * hay, debajo. La semana que viene, en
 * una línea de resumen.
 */
export function ManagerSalaWeek({ tasks, isLoading, onOpen, className = '' }: ManagerSalaWeekProps) {
  const sections = groupSalaTasksByWeek(
    (tasks ?? []).filter((t) => t.status !== 'COMPLETADO').sort(compareSalaTasksByEventDate),
  );
  const week = sections.find((s) => s.key === 'week')?.tasks ?? [];
  const nextWeek = sections.find((s) => s.key === 'next-week')?.tasks ?? [];
  const days = week.reduce<{ key: string; tasks: SalaTask[] }[]>((acc, task) => {
    const last = acc[acc.length - 1];
    if (last && last.key === dayKey(task)) last.tasks.push(task);
    else acc.push({ key: dayKey(task), tasks: [task] });
    return acc;
  }, []);
  const weekGuests = week.reduce((sum, t) => sum + guests(t), 0);
  const nextMissing = nextWeek.filter(salaTaskMissingMenu).length;

  return (
    <section aria-labelledby="manager-sala-title" className={`flex flex-col gap-3 ${className}`}>
      <h2 id="manager-sala-title" className="sticky top-0 z-10 bg-background pb-1 flex items-baseline gap-2.5 text-xl font-semibold text-primary">
        Sala · esta semana
        {!isLoading && week.length > 0 && (
          <span className="text-[15px] font-normal text-on-surface-variant">
            {plural(week.length, 'encargo', 'encargos')} · {plural(weekGuests, 'comensal', 'comensales')}
          </span>
        )}
      </h2>

      {isLoading ? (
        <div aria-hidden className="h-24 animate-pulse rounded-xl bg-surface-container" />
      ) : week.length === 0 ? (
        <p className="text-base text-on-surface-variant">No hay reservas ni encargos de aquí al domingo.</p>
      ) : (
        days.map((day) => (
          <div key={day.key} className="flex flex-col gap-2">
            <div className="flex items-center gap-2.5 pt-1">
              <span className="font-label-sm text-label-sm uppercase tracking-widest text-primary whitespace-nowrap">
                {dayHeading(day.tasks[0])} · {plural(day.tasks.reduce((s, t) => s + guests(t), 0), 'comensal', 'comensales')}
              </span>
              <span aria-hidden className="h-px flex-1 bg-border" />
            </div>
            <ul className="flex flex-col gap-2">
              {day.tasks.map((task) => (
                <li key={task.id}>
                  <button
                    type="button"
                    onClick={() => onOpen(task)}
                    className="flex w-full min-h-[60px] items-center gap-4 rounded-xl border border-transparent bg-surface-container-low px-4 py-2.5 text-left hover:border-secondary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <GuestCount value={task.guestCount} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className="min-w-0 truncate text-[17px] font-medium text-primary">{salaTaskDisplayName(task)}</span>
                        <SalaTaskServiceChip task={task} className="shrink-0 self-center" />
                      </span>
                      {task.allergies?.trim() ? (
                        <span className="flex items-start gap-1.5 text-sm font-medium text-error">
                          <TriangleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                          {/* Hasta dos líneas: es lo que no se puede pasar por alto. */}
                          <span className="line-clamp-2">Alergias: {task.allergies.trim()}</span>
                        </span>
                      ) : salaTaskMissingMenu(task) ? (
                        <span className="block text-sm font-medium text-warning">Falta menú</span>
                      ) : (
                        <span className="block truncate text-sm text-on-surface-variant">{task.menuNotes?.trim().split('\n')[0]}</span>
                      )}
                      {task.observations?.trim() && (
                        <span className="flex items-start gap-1.5 text-sm text-on-surface-variant">
                          <MessageSquareText aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                          {/* Hasta dos líneas; el texto entero, en la ficha. */}
                          <span className="line-clamp-2">Observaciones: {task.observations.trim()}</span>
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}

      <p className="flex flex-wrap items-center gap-x-2 px-1 text-sm text-on-surface-variant">
        {nextWeek.length > 0 && (
          <span>
            Semana que viene: {plural(nextWeek.length, 'encargo', 'encargos')} ·{' '}
            {plural(nextWeek.reduce((s, t) => s + guests(t), 0), 'comensal', 'comensales')}
            {nextMissing > 0 && <span className="text-warning"> · {nextMissing} sin menú</span>}
          </span>
        )}
        <Link href="/dashboard/sala-notificaciones" className="flex min-h-[44px] items-center font-medium text-secondary hover:text-primary">
          Todas las reservas →
        </Link>
      </p>
    </section>
  );
}
