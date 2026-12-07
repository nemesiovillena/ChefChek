'use client';

import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { UpcomingProductionTask } from '@/hooks/use-dashboard-kpis';
import { CalendarClock, Check, CircleCheckBig, GripVertical, LoaderCircle, Tag, Undo2, User } from 'lucide-react';

interface UpcomingTaskRowProps {
  task: UpcomingProductionTask;
  onComplete: (e: React.MouseEvent) => void;
  completeDisabled: boolean;
  /** Row click → production detail. Omit in read-only mode (Producción hidden). */
  onNavigate?: () => void;
  /** Postpone action. Omit in read-only mode. */
  onPostpone?: (e: React.MouseEvent) => void;
  /** Emit a food label for this task. Omit when the role cannot label. */
  onLabel?: (e: React.MouseEvent) => void;
  /**
   * Read-only: no drag-reorder, no navigation, no postpone — only "complete".
   * Used for the restricted role that can see prep tasks but not Producción.
   */
  readOnly?: boolean;
  /** Marcada como hecha, a la espera del plazo para deshacer. */
  pendingDone?: boolean;
  onUndo?: () => void;
}

/** Shared inner content — identical in draggable and read-only rows. */
function RowBody({
  task,
  onComplete,
  onPostpone,
  onLabel,
  completeDisabled,
  showDragHandle,
}: {
  task: UpcomingProductionTask;
  onComplete: (e: React.MouseEvent) => void;
  onPostpone?: (e: React.MouseEvent) => void;
  onLabel?: (e: React.MouseEvent) => void;
  completeDisabled: boolean;
  showDragHandle: boolean;
}) {
  const inProgress = task.status === 'IN_PROGRESS';
  const lotDate = new Date(task.lotDate);

  return (
    <>
      {/* Por ancho de la card (@container en el board), no de la pantalla: en
          una card estrecha (p. ej. 1 columna de una pantalla configurada) el
          nombre ocupa la línea entera y fecha y botones bajan a otra. */}
      <div className="flex items-center gap-stack-xs @md:gap-stack-sm min-w-0 flex-1 basis-full @md:basis-auto">
        {showDragHandle && (
          <span
            title="Arrastrar para reordenar"
            className="shrink-0 flex items-center text-on-surface-variant/40 -ml-1.5"
          >
            <GripVertical aria-hidden className="h-[16px] w-[16px]" />
          </span>
        )}
        <div className={`w-2 h-12 shrink-0 rounded-full ${inProgress ? 'bg-secondary' : 'bg-primary'}`}></div>
        <div className="min-w-0">
          <h4 className="font-body-lg text-body-lg text-primary truncate">{task.title}</h4>
          <p className="font-label-sm text-label-sm text-on-surface-variant flex items-center gap-1 mt-0.5 truncate">
            <User aria-hidden className="h-[14px] w-[14px] shrink-0" />
            <span className="truncate">
              {task.assignedStaffNames.length > 0 ? task.assignedStaffNames.join(', ') : 'Sin asignar'}
            </span>
          </p>
        </div>
      </div>
      <div className="flex items-center gap-stack-sm @md:gap-stack-lg shrink-0 ml-auto">
        <div className="text-right shrink-0">
          {inProgress ? (
            <div className="flex flex-col items-end">
              <LoaderCircle aria-hidden className="h-6 w-6 text-secondary animate-pulse" />
              <p className="text-[11px] text-secondary font-label-sm mt-1 uppercase">En progreso</p>
            </div>
          ) : (
            <div className="flex flex-col items-end gap-0.5">
              {task.isPostponed && (
                <span className="text-[11px] text-secondary font-label-sm uppercase">Pospuesta</span>
              )}
              <span className="font-label-md text-label-md text-secondary whitespace-nowrap">
                {lotDate.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}
              </span>
            </div>
          )}
        </div>
        {!inProgress && onPostpone && (
          <button
            type="button"
            onClick={onPostpone}
            onPointerDown={(e) => e.stopPropagation()}
            title="Posponer o trasladar tarea a otro lote"
            className="w-8 h-8 md:w-9 md:h-9 shrink-0 rounded-full flex items-center justify-center text-on-surface-variant bg-surface-variant/40 hover:bg-surface-variant hover:text-primary active:scale-90 transition-all duration-150 cursor-pointer"
          >
            <CalendarClock aria-hidden className="h-[20px] w-[20px]" />
          </button>
        )}
        {onLabel && (
          <button
            type="button"
            onClick={onLabel}
            onPointerDown={(e) => e.stopPropagation()}
            title="Etiquetar esta elaboración"
            aria-label="Etiquetar"
            className="w-8 h-8 md:w-9 md:h-9 shrink-0 rounded-full flex items-center justify-center text-on-surface-variant bg-surface-variant/40 hover:bg-surface-variant hover:text-primary active:scale-90 transition-all duration-150 cursor-pointer"
          >
            <Tag aria-hidden className="h-[20px] w-[20px]" />
          </button>
        )}
        <button
          type="button"
          onClick={onComplete}
          onPointerDown={(e) => e.stopPropagation()}
          disabled={completeDisabled}
          title="Marcar tarea como completada"
          aria-label={`Marcar ${task.title} como hecha`}
          className="w-8 h-8 md:w-9 md:h-9 shrink-0 rounded-full flex items-center justify-center text-secondary bg-secondary-container/15 hover:bg-secondary-container/30 hover:text-primary active:scale-90 transition-all duration-150 disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
        >
          <CircleCheckBig aria-hidden className="h-[20px] w-[20px]" />
        </button>
      </div>
    </>
  );
}

function SortableRow({
  task,
  onNavigate,
  onComplete,
  onPostpone,
  onLabel,
  completeDisabled,
}: Omit<UpcomingTaskRowProps, 'readOnly'>) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
  });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      onClick={onNavigate}
      {...attributes}
      {...listeners}
      className={`p-stack-md @md:p-stack-lg flex flex-wrap @md:flex-nowrap items-center gap-stack-sm hover:bg-surface-variant transition-colors cursor-grab active:cursor-grabbing select-none active:scale-[0.995] duration-100 ${
        isDragging ? 'relative z-10 opacity-90 shadow-lg bg-surface-container-high' : ''
      }`}
    >
      <RowBody
        task={task}
        onComplete={onComplete}
        onPostpone={onPostpone}
        onLabel={onLabel}
        completeDisabled={completeDisabled}
        showDragHandle
      />
    </div>
  );
}

function ReadOnlyRow({
  task,
  onComplete,
  onLabel,
  completeDisabled,
}: Pick<UpcomingTaskRowProps, 'task' | 'onComplete' | 'onLabel' | 'completeDisabled'>) {
  return (
    <div className="p-stack-md @md:p-stack-lg flex flex-wrap @md:flex-nowrap items-center gap-stack-sm select-none">
      <RowBody
        task={task}
        onComplete={onComplete}
        onLabel={onLabel}
        completeDisabled={completeDisabled}
        showDragHandle={false}
      />
    </div>
  );
}

/** Fila recién marcada: se guarda al acabar el plazo salvo que se deshaga. */
function PendingDoneRow({ task, onUndo }: { task: UpcomingProductionTask; onUndo?: () => void }) {
  return (
    <div className="p-stack-md @md:px-stack-lg flex items-center gap-stack-sm bg-surface-container-low">
      <Check aria-hidden className="h-5 w-5 shrink-0 text-on-surface-variant" />
      <p className="min-w-0 flex-1 truncate font-body-lg text-body-lg text-on-surface-variant">
        <span className="line-through">{task.title}</span> · hecha
      </p>
      <button
        type="button"
        onClick={onUndo}
        className="flex h-11 shrink-0 items-center gap-1.5 rounded-lg border border-primary px-stack-md font-label-md text-label-md text-primary hover:bg-surface-container-high cursor-pointer"
      >
        <Undo2 aria-hidden className="h-4 w-4" />
        Deshacer
      </button>
    </div>
  );
}

export function UpcomingTaskRow(props: UpcomingTaskRowProps) {
  if (props.pendingDone) {
    return <PendingDoneRow task={props.task} onUndo={props.onUndo} />;
  }
  if (props.readOnly) {
    return (
      <ReadOnlyRow
        task={props.task}
        onComplete={props.onComplete}
        onLabel={props.onLabel}
        completeDisabled={props.completeDisabled}
      />
    );
  }
  return (
    <SortableRow
      task={props.task}
      onNavigate={props.onNavigate}
      onComplete={props.onComplete}
      onPostpone={props.onPostpone}
      onLabel={props.onLabel}
      completeDisabled={props.completeDisabled}
    />
  );
}
