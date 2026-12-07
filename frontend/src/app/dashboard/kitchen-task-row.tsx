'use client';

import { CalendarClock, Check, LoaderCircle, Tag, Undo2 } from 'lucide-react';
import type { UpcomingProductionTask } from '@/hooks/use-dashboard-kpis';

interface KitchenTaskRowProps {
  task: UpcomingProductionTask;
  /** Marcada como hecha y a la espera de que pase el plazo para deshacer. */
  pendingDone: boolean;
  onDone: () => void;
  onUndo: () => void;
  /** Sin permiso de Producción no se pospone. */
  onPostpone?: () => void;
  /** Sin permiso de etiquetado no se etiqueta. */
  onLabel?: () => void;
}

const SECONDARY_BUTTON =
  'flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-border text-on-surface-variant hover:border-secondary hover:text-primary active:scale-95 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

/** Quién y para cuándo, en palabras de cocina: «Andrea · para hoy». */
function taskMeta(task: UpcomingProductionTask, dayLabel: string): string {
  const who = task.assignedStaffNames.length > 0 ? task.assignedStaffNames.join(', ') : 'Sin asignar';
  if (task.status === 'IN_PROGRESS') return `En marcha · ${who}`;
  return `${who} · ${task.isPostponed ? `pospuesta, ${dayLabel}` : dayLabel}`;
}

/** «para hoy», «mañana» o el día («jue 10 dic»). Lo atrasado cuenta como hoy. */
export function kitchenDayLabel(lotDate: string): string {
  const day = new Date(lotDate);
  day.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((day.getTime() - today.getTime()) / 86_400_000);
  if (days <= 0) return 'para hoy';
  if (days === 1) return 'mañana';
  return day.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' });
}

/**
 * Fila de la lista de cocina: nombre grande, quién y cuándo, y botones de
 * 56px para usarlos de pie con prisa. «Hecho» lleva texto y va separado de
 * posponer y etiquetar para no tocarlo por error; tras pulsarlo la fila
 * ofrece «Deshacer» unos segundos antes de guardar.
 */
export function KitchenTaskRow({ task, pendingDone, onDone, onUndo, onPostpone, onLabel }: KitchenTaskRowProps) {
  const inProgress = task.status === 'IN_PROGRESS';

  if (pendingDone) {
    return (
      <li className="flex min-h-[84px] items-center gap-4 rounded-xl bg-surface-container-low px-5 py-3">
        <Check aria-hidden className="h-6 w-6 shrink-0 text-on-surface-variant" />
        <p className="min-w-0 flex-1 text-lg text-on-surface-variant">
          <span className="line-through">{task.title}</span> · hecha
        </p>
        <button
          type="button"
          onClick={onUndo}
          className="flex h-14 min-w-[148px] shrink-0 items-center justify-center gap-2 rounded-xl border border-primary px-4 text-lg font-semibold text-primary hover:bg-surface-container-high cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Undo2 aria-hidden className="h-5 w-5" />
          Deshacer
        </button>
      </li>
    );
  }

  return (
    <li
      className={`flex min-h-[84px] flex-wrap items-center gap-3 rounded-xl border bg-surface-container px-5 py-3 ${
        inProgress ? 'border-secondary' : 'border-transparent'
      }`}
    >
      {/* Móvil: el nombre ocupa la línea entera y los botones bajan a otra. */}
      <div className="min-w-0 flex-1 basis-full sm:basis-0">
        <h3 className="text-[22px] font-semibold leading-snug text-primary break-words">{task.title}</h3>
        <p className={`mt-1 flex items-center gap-1.5 text-base ${inProgress ? 'text-secondary' : 'text-on-surface-variant'}`}>
          {inProgress && <LoaderCircle aria-hidden className="h-4 w-4 shrink-0 animate-spin [animation-duration:3s]" />}
          {taskMeta(task, kitchenDayLabel(task.lotDate))}
        </p>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-3">
      {onPostpone && !inProgress && (
        <button type="button" onClick={onPostpone} aria-label={`Posponer ${task.title}`} title="Posponer" className={SECONDARY_BUTTON}>
          <CalendarClock aria-hidden className="h-6 w-6" />
        </button>
      )}
      {onLabel && (
        <button type="button" onClick={onLabel} aria-label={`Etiquetar ${task.title}`} title="Etiquetar" className={SECONDARY_BUTTON}>
          <Tag aria-hidden className="h-6 w-6" />
        </button>
      )}
      <button
        type="button"
        onClick={onDone}
        aria-label={`Marcar ${task.title} como hecha`}
        className="ml-3 flex h-14 min-w-[132px] shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-lg font-bold text-primary-foreground hover:opacity-90 active:scale-95 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <Check aria-hidden className="h-6 w-6" />
        Hecho
      </button>
      </div>
    </li>
  );
}
