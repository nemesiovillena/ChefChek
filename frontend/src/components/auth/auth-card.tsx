import type { ReactNode } from 'react';

/** Caja común de la entrada de restaurantes y de la de plataforma. */
export function AuthCard({ heading, description, children }: { heading: string; description: string; children: ReactNode }) {
  return (
    <div className="dark min-h-screen flex items-center justify-center bg-[var(--background)] text-foreground px-margin-mobile">
      <main className="max-w-md w-full space-y-stack-lg p-stack-lg bg-[var(--tonal-2)] rounded-xl border border-border shadow-2xl">
        <div className="flex flex-col items-center">
          <h1 className="font-display text-display tracking-tight text-primary uppercase font-extrabold text-4xl mb-stack-xs select-none">
            CHEFCHEK
          </h1>
          <h2 className="mt-stack-sm text-center font-display text-headline-lg text-secondary tracking-tight">{heading}</h2>
          <p className="mt-stack-xs text-center font-body-md text-body-md text-on-surface-variant">{description}</p>
        </div>
        {children}
      </main>
    </div>
  );
}

export const authInputClass =
  'mt-1 block w-full min-h-[48px] px-stack-md py-stack-sm bg-[#1a1a1a] text-primary border border-[#333333] rounded-md shadow-inner focus:border-[var(--secondary)] focus:ring-2 focus:ring-[var(--secondary)]/30 focus:outline-none font-body-md text-body-md transition-all duration-200 placeholder:text-on-surface-variant/70';

export const authLabelClass = 'block font-label-md text-label-md text-on-surface-variant mb-stack-xs';

export const authSubmitClass =
  'w-full flex justify-center min-h-[48px] items-center px-stack-lg border border-transparent rounded-md font-label-md text-label-md text-[#2d3133] bg-primary hover:bg-opacity-90 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--secondary)] disabled:opacity-50 disabled:cursor-not-allowed transition-all duration-200 font-semibold cursor-pointer';

export function AuthError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div role="alert" className="bg-[#93000a] border border-[#ffb4ab] text-[#ffdad6] px-stack-md py-stack-sm rounded-md font-body-md text-body-md">
      {message}
    </div>
  );
}

export function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="mt-2 font-label-sm text-label-sm text-error">
      {message}
    </p>
  );
}
