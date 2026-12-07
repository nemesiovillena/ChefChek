/** Estilos compartidos de las pantallas de la carta de la web (tokens del tema). */
export const cardCls = 'rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container)]';
export const hintCls = 'text-sm text-[var(--on-surface-variant)]';
export const labelCls = 'mb-1 block text-sm font-medium text-[var(--on-surface-variant)]';
// 16 px como mínimo: iOS no hace zoom al escribir.
export const inputCls =
  'min-h-[48px] w-full rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 text-base';
// Campo de texto dentro de una caja con icono: la caja lleva el borde y el foco.
export const bareInputCls = 'min-h-[46px] w-full bg-transparent text-base outline-none';
export const searchBoxCls =
  'flex items-center gap-2 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 focus-within:border-[var(--primary)]';
export const primaryBtnCls =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[var(--primary)] px-4 text-sm font-medium text-primary-foreground disabled:opacity-40';
export const secondaryBtnCls =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[var(--outline-variant)] px-4 text-sm font-medium disabled:opacity-40';
export const warnCls = 'text-[var(--warning,#b45309)] dark:text-[#ffb870]';

export function pillCls(active: boolean): string {
  return `inline-flex min-h-[40px] items-center gap-2 rounded-full border px-3.5 text-sm ${
    active
      ? 'border-[var(--primary)] bg-[var(--secondary-container)] text-[var(--on-secondary-container)]'
      : 'border-[var(--outline-variant)]'
  }`;
}

export function errorMessage(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'Inténtalo de nuevo.';
}
