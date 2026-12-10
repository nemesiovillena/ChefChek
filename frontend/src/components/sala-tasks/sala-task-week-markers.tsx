'use client';

import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { SALA_MEAL_SERVICE_LABELS, salaTaskDayLabel, type SalaTask } from '@/hooks/use-sala-tasks';

/** «HOY», «MAÑANA», «JUEVES»… para esta semana y la que viene (lunes a domingo); nada para el resto. */
export function SalaTaskDayChip({ task }: { task: SalaTask }) {
  const label = salaTaskDayLabel(task);
  if (!label) return null;
  return (
    <span className="font-label-sm text-label-sm font-bold uppercase tracking-wide bg-primary text-primary-foreground rounded px-1.5 py-px whitespace-nowrap">
      {label}
    </span>
  );
}

/** «MEDIODÍA» o «NOCHE» en el mismo recuadro que el día; nada si no tiene servicio. */
export function SalaTaskServiceChip({ task, className = '' }: { task: SalaTask; className?: string }) {
  if (!task.mealService) return null;
  return (
    <span className={`font-label-sm text-label-sm font-bold uppercase tracking-wide bg-primary text-primary-foreground rounded px-1.5 py-px whitespace-nowrap ${className}`}>
      {SALA_MEAL_SERVICE_LABELS[task.mealService]}
    </span>
  );
}

/** Encabezado de bloque («Esta semana», «Más adelante», «Pasadas») con una línea hasta el borde. */
function SalaTaskSectionHeader({ label, className = '' }: { label: string; className?: string }) {
  return (
    <div className={`flex items-center gap-stack-sm ${className}`}>
      <span className="font-label-sm text-label-sm uppercase tracking-widest text-on-surface-variant whitespace-nowrap">
        {label}
      </span>
      <span aria-hidden className="h-px flex-1 bg-border" />
    </div>
  );
}

interface SalaTaskSectionProps {
  label: string;
  count: number;
  /** Plegado de entrada (las pasadas): se despliega al pulsar el encabezado. */
  collapsible?: boolean;
  headerClassName?: string;
  className?: string;
  children: ReactNode;
}

/** Bloque de notificaciones con su encabezado; las pasadas quedan plegadas hasta pedirlas. */
export function SalaTaskSection({
  label,
  count,
  collapsible = false,
  headerClassName = '',
  className = '',
  children,
}: SalaTaskSectionProps) {
  const [open, setOpen] = useState(!collapsible);

  if (!collapsible) {
    return (
      <div className={className}>
        <SalaTaskSectionHeader label={label} className={headerClassName} />
        {children}
      </div>
    );
  }

  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={`w-full flex items-center gap-stack-sm cursor-pointer text-on-surface-variant hover:text-primary transition-colors ${headerClassName}`}
      >
        <span className="font-label-sm text-label-sm uppercase tracking-widest whitespace-nowrap">
          {label} ({count})
        </span>
        <span aria-hidden className="h-px flex-1 bg-border" />
        <span className="font-label-sm text-label-sm whitespace-nowrap">{open ? 'Ocultar' : 'Ver'}</span>
        <ChevronDown aria-hidden className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && children}
    </div>
  );
}
