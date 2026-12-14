'use client';

import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';

/**
 * Pantalla de error de cualquier sección del panel, en español. Sustituye a la
 * de Next («This page couldn't load»). El fallo más común es un corte de red o
 * una versión nueva publicada mientras la página estaba abierta: recargar basta.
 */
export default function DashboardError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="content-container flex min-h-[50vh] flex-col items-center justify-center gap-4 px-4 py-12 text-center">
      <h1 className="text-headline-md font-semibold text-[var(--on-surface)]">No se pudo cargar esta pantalla</h1>
      <p className="max-w-md text-[var(--on-surface-variant)]">
        Puede ser la conexión o que acabamos de publicar una versión nueva. Vuelve a intentarlo; si sigue fallando, recarga
        la página.
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button onClick={reset}>
          <RotateCcw className="mr-2 h-4 w-4" />
          Reintentar
        </Button>
        <Button variant="outline" onClick={() => window.location.reload()}>
          Recargar la página
        </Button>
      </div>
    </div>
  );
}
