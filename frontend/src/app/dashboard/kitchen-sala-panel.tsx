'use client';

import Link from 'next/link';
import { TriangleAlert, Users } from 'lucide-react';
import {
  SALA_MEAL_SERVICE_LABELS,
  compareSalaTasksByEventDate,
  salaTaskDayLabel,
  salaTaskDisplayName,
  type SalaTask,
} from '@/hooks/use-sala-tasks';

interface KitchenSalaPanelProps {
  tasks: SalaTask[] | undefined;
  isLoading: boolean;
  onOpen: (task: SalaTask) => void;
}

/**
 * Sala en la lista de cocina: solo lo de hoy y mañana, que es lo que cocina
 * prepara. Las alergias van grandes y en negrita: es lo que no se puede
 * pasar por alto. Cada reserva abre su ficha.
 */
export function KitchenSalaPanel({ tasks, isLoading, onOpen }: KitchenSalaPanelProps) {
  const upcoming = (tasks ?? [])
    .filter((t) => t.status !== 'COMPLETADO')
    .map((task) => ({ task, day: salaTaskDayLabel(task) }))
    .filter((item): item is { task: SalaTask; day: 'Hoy' | 'Mañana' } => item.day === 'Hoy' || item.day === 'Mañana')
    .sort((a, b) => compareSalaTasksByEventDate(a.task, b.task));

  return (
    <section aria-labelledby="kitchen-sala-title" className="flex flex-col gap-3">
      <h2 id="kitchen-sala-title" className="text-[22px] font-semibold text-primary">
        Sala · hoy y mañana
      </h2>
      {isLoading ? (
        <div aria-hidden className="h-24 animate-pulse rounded-xl bg-surface-container" />
      ) : upcoming.length === 0 ? (
        <p className="text-base text-on-surface-variant">Nada de sala para hoy ni mañana.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {upcoming.map(({ task, day }) => (
            <li key={task.id}>
              <button
                type="button"
                onClick={() => onOpen(task)}
                className="w-full rounded-xl border border-transparent bg-surface-container px-4 py-3 text-left hover:border-secondary cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span className={`block text-[15px] font-semibold ${day === 'Hoy' ? 'text-secondary' : 'text-on-surface-variant'}`}>
                  {day}
                  {task.mealService && ` · ${SALA_MEAL_SERVICE_LABELS[task.mealService]}`}
                </span>
                <span className="mt-1 flex items-baseline justify-between gap-3">
                  <span className="min-w-0 text-[19px] font-semibold text-primary break-words">
                    {salaTaskDisplayName(task)}
                  </span>
                  {task.guestCount && (
                    <span className="flex shrink-0 items-center gap-1 text-base text-on-surface-variant">
                      <Users aria-hidden className="h-4 w-4" />
                      {task.guestCount}
                    </span>
                  )}
                </span>
                {task.allergies?.trim() && (
                  <span className="mt-2 flex items-start gap-1.5 text-[17px] font-bold text-error">
                    <TriangleAlert aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
                    Alergias: {task.allergies.trim()}
                  </span>
                )}
                {task.menuNotes?.trim() && (
                  <span className="mt-1 block text-base text-on-surface-variant line-clamp-2">{task.menuNotes.trim()}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      <Link
        href="/dashboard/sala-notificaciones"
        className="flex min-h-[44px] items-center text-base font-medium text-secondary hover:text-primary"
      >
        Todas las reservas →
      </Link>
    </section>
  );
}
