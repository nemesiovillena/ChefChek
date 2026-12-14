import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface SectionTab<T extends string> {
  id: T;
  label: string;
  icon?: LucideIcon;
  /** Contador junto a la etiqueta (p. ej. «Revisar 153»); 0 o undefined no se pinta. */
  count?: number;
  disabled?: boolean;
}

interface SectionTabsProps<T extends string> {
  tabs: SectionTab<T>[];
  active: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
}

/**
 * Pestañas de sección de una página: subrayado bajo la activa y scroll lateral
 * si no caben. Una sola forma para todo el grupo Almacén; los filtros de una
 * lista (estados, fechas) van como chips, no con este componente.
 */
export default function SectionTabs<T extends string>({ tabs, active, onChange, label, className }: SectionTabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn('mb-6 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line-soft', className)}
    >
      {tabs.map(({ id, label: tabLabel, icon: Icon, count, disabled }) => {
        const selected = active === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={selected}
            disabled={disabled}
            onClick={() => onChange(id)}
            className={cn(
              '-mb-px flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:px-4',
              selected
                ? 'border-primary text-primary'
                : 'border-transparent text-text-muted hover:border-line hover:text-text-default',
            )}
          >
            {/* Sin icono en móvil: así caben más pestañas. */}
            {Icon && <Icon className="hidden h-4 w-4 sm:block" />}
            {tabLabel}
            {!!count && (
              <span className="rounded-full bg-warning/10 px-2 py-0.5 text-xs text-warning">{count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
