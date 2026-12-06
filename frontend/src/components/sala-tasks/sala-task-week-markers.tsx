import { salaTaskDayLabel, type SalaTask } from '@/hooks/use-sala-tasks';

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

/** Encabezado de bloque («Esta semana», «Más adelante», «Pasadas») con una línea hasta el borde. */
export function SalaTaskSectionHeader({ label, className = '' }: { label: string; className?: string }) {
  return (
    <div className={`flex items-center gap-stack-sm ${className}`}>
      <span className="font-label-sm text-label-sm uppercase tracking-widest text-on-surface-variant whitespace-nowrap">
        {label}
      </span>
      <span aria-hidden className="h-px flex-1 bg-border" />
    </div>
  );
}
