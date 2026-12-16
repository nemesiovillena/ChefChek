'use client';

import { RotateCcw, CircleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Carga de una página entera: esqueleto con la forma de la pantalla (título y
 * filas) en vez de un texto suelto, para que no salte al llegar los datos.
 * Respeta prefers-reduced-motion (animate-pulse lo desactiva motion-reduce).
 */
export function PageLoading({ label = 'Cargando…', rows = 6 }: { label?: string; rows?: number }) {
  return (
    <div role="status" aria-live="polite" className="mx-auto w-full max-w-container-max-width px-margin-mobile pt-8 md:px-margin-desktop">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className="space-y-6 motion-safe:animate-pulse">
        <div className="space-y-3">
          <div className="h-9 w-56 rounded-lg bg-surface-container-high" />
          <div className="h-4 w-80 max-w-full rounded bg-surface-container-high" />
        </div>
        <div className="space-y-2 rounded-xl border border-outline-variant p-4">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="h-10 rounded-md bg-surface-container-high" />
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Error al cargar una página: qué ha pasado, el detalle técnico aparte y un
 * «Reintentar» que vuelve a pedir los datos sin recargar toda la app.
 */
export function PageError({
  title,
  detail,
  onRetry,
}: {
  title: string;
  detail?: string;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 px-6 py-16 text-center">
      <CircleAlert className="h-10 w-10 text-error" strokeWidth={1.5} aria-hidden="true" />
      <h1 className="text-xl font-semibold text-on-surface">{title}</h1>
      <p className="text-sm text-on-surface-variant">Comprueba la conexión y vuelve a intentarlo.</p>
      {detail && <p className="text-xs text-on-surface-variant">Detalle: {detail}</p>}
      {onRetry && (
        <Button onClick={onRetry} className="mt-2 min-h-11">
          <RotateCcw className="mr-2 h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          Reintentar
        </Button>
      )}
    </div>
  );
}
