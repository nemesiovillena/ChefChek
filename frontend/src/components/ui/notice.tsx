import type { ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from 'lucide-react';

export type NoticeVariant = 'success' | 'warning' | 'error' | 'info';

/**
 * Aviso dentro de la página, con los tokens del tema: se lee igual en claro y
 * en oscuro. El icono dice el tipo además del color.
 */
const VARIANTS: Record<NoticeVariant, { icon: LucideIcon; box: string; iconClass: string }> = {
  success: { icon: CircleCheck, box: 'border-success/40 bg-success/10', iconClass: 'text-success' },
  warning: { icon: TriangleAlert, box: 'border-warning/40 bg-warning/10', iconClass: 'text-warning' },
  error: { icon: CircleAlert, box: 'border-error/40 bg-error/10', iconClass: 'text-error' },
  info: { icon: Info, box: 'border-outline-variant bg-surface-container-high', iconClass: 'text-on-surface-variant' },
};

interface NoticeProps {
  variant: NoticeVariant;
  title?: string;
  children?: ReactNode;
  /** Sustituye al icono del tipo cuando otro explica mejor el aviso (p. ej. un candado). */
  icon?: LucideIcon;
  className?: string;
}

export function Notice({ variant, title, children, icon, className = '' }: NoticeProps) {
  const styles = VARIANTS[variant];
  const Icon = icon ?? styles.icon;
  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-sm text-on-surface ${styles.box} ${className}`}
    >
      <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${styles.iconClass}`} strokeWidth={1.5} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'mt-0.5 text-on-surface-variant' : ''}>{children}</div>}
      </div>
    </div>
  );
}

/** Etiqueta de estado (activo, válido…) con los tokens del tema. */
export const STATUS_PILL: Record<NoticeVariant | 'neutral', string> = {
  success: 'bg-success/15 text-success',
  warning: 'bg-warning/15 text-warning',
  error: 'bg-error/15 text-error',
  info: 'bg-primary/10 text-primary',
  neutral: 'bg-surface-container-high text-on-surface-variant',
};
