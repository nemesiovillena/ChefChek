'use client';

import { useDraggable } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import {
  salaTaskDisplayName,
  salaTaskLegacyTitle,
  salaTaskMissingMenu,
  type SalaTask,
} from '@/hooks/use-sala-tasks';
import { CalendarDays, Users } from 'lucide-react';
import { SalaTaskDayChip, SalaTaskServiceChip } from '@/components/sala-tasks/sala-task-week-markers';
import { SalaTaskNotes } from '@/components/sala-tasks/sala-task-notes';

interface SalaTaskCardProps {
  task: SalaTask;
  onClick: () => void;
}

// Arrastrable solo para moverse entre columnas (cambio de estado): el orden
// dentro de cada columna es cronológico, no manual.
export function SalaTaskCard({ task, onClick }: SalaTaskCardProps) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
  });
  const eventDate = new Date(task.eventDate);
  const legacyTitle = salaTaskLegacyTitle(task);

  return (
    <div
      ref={setNodeRef}
      // Solo traslación: el transform de dnd-kit trae scaleX/scaleY = tamaño del
      // droppable bajo el cursor ÷ tamaño de la card, y aquí el droppable es la
      // columna entera → con CSS.Transform la card se estiraba al alto de la columna.
      style={{ transform: CSS.Translate.toString(transform) }}
      onClick={onClick}
      {...attributes}
      {...listeners}
      className={`tonal-layer-2 rounded-lg border border-border p-stack-md cursor-grab active:cursor-grabbing select-none transition-shadow hover:shadow-md ${
        isDragging ? 'relative z-10 opacity-90 shadow-lg bg-surface-container-high' : ''
      }`}
    >
      <h4 className="font-body-lg text-body-lg text-primary truncate">{salaTaskDisplayName(task)}</h4>
      <div className="flex flex-wrap items-center gap-x-stack-sm gap-y-1 mt-stack-xs text-on-surface-variant">
        <SalaTaskDayChip task={task} />
        {/* Fecha en negrita y con más contraste: es lo primero que se busca. */}
        <span className="font-label-sm text-label-sm font-bold text-on-surface flex items-center gap-1 whitespace-nowrap">
          <CalendarDays aria-hidden className="h-[14px] w-[14px]" />
          {eventDate.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}
        </span>
        <SalaTaskServiceChip task={task} />
        {task.guestCount != null && (
          <span className="font-label-sm text-label-sm flex items-center gap-1 min-w-0" title={task.guestCount}>
            <Users aria-hidden className="h-[14px] w-[14px] shrink-0" />
            <span className="truncate">{task.guestCount}</span>
          </span>
        )}
      </div>
      {legacyTitle && (
        <p className="font-label-sm text-label-sm text-on-surface-variant mt-stack-xs truncate" title={legacyTitle}>
          {legacyTitle}
        </p>
      )}
      {/* Como en el dashboard: la primera línea del menú, o el aviso si falta. */}
      {salaTaskMissingMenu(task) ? (
        <p className="font-label-sm text-label-sm font-medium text-warning mt-stack-xs">Falta menú</p>
      ) : (
        <p className="font-label-sm text-label-sm text-on-surface-variant mt-stack-xs truncate" title={task.menuNotes?.trim()}>
          {task.menuNotes?.trim().split('\n')[0]}
        </p>
      )}
      <SalaTaskNotes task={task} />
    </div>
  );
}
