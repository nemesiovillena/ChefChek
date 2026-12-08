'use client';

import { Tag } from 'lucide-react';
import { useModules } from '@/features/modules/hooks/use-modules';
import { EtiquetadoConfigSection } from './etiquetado-config-section';

/**
 * Configuración para el rol Usuario: solo las etiquetas. Cocina cambia de
 * rollo con su cuenta, así que ve lo mismo que administración (medidas de los
 * rollos, formato en uso e impresora) salvo el aviso de caducidad.
 */
export function UserLabelSettings() {
  const { isEnabled } = useModules();

  return (
    <div className="min-h-screen bg-surface-sunken">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <h1 className="text-3xl font-bold text-text-strong mb-6">Configuración</h1>
        {isEnabled('etiquetado') ? (
          <div id="etiquetas">
            <EtiquetadoConfigSection />
          </div>
        ) : (
          <div id="etiquetas" className="bg-surface-raised shadow rounded-lg mb-6 p-6">
            <div className="flex items-center gap-2">
              <Tag className="h-5 w-5 text-primary" />
              <h2 className="text-xl font-semibold">Etiquetas</h2>
            </div>
            <p className="mt-2 text-sm text-text-muted">No hay nada que configurar.</p>
          </div>
        )}
      </div>
    </div>
  );
}
