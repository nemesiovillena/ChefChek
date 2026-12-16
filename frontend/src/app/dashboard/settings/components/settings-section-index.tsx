'use client';

import { useAuth } from '@/contexts/auth.context';
import { usePushState } from '@/hooks/use-push-alerts';
import { useModules } from '@/features/modules/hooks/use-modules';

interface SettingsSectionLink {
  id: string;
  label: string;
  /** Módulo que debe estar activo para que la sección se muestre. */
  moduleId?: string;
  /** Solo visible para OWNER/ADMIN (misma regla que RoleAccessPanel). */
  managerOnly?: boolean;
  /** Solo visible para quien está autorizado a recibir avisos. */
  pushOnly?: boolean;
}

/**
 * Índice de Configuración: una entrada por sección, en el mismo orden que la
 * página. Al añadir una sección nueva, darle un `id` en page.tsx y añadirla
 * aquí; las condiciones replican las de la propia sección para no enlazar a
 * algo oculto.
 */
export const SETTINGS_SECTIONS: SettingsSectionLink[] = [
  { id: 'negocio', label: 'Datos del negocio' },
  { id: 'idioma', label: 'Idioma' },
  { id: 'moneda', label: 'Moneda' },
  { id: 'costeo', label: 'Costeo de recetas' },
  { id: 'avisos-precio', label: 'Avisos de precio' },
  { id: 'etiquetas', label: 'Etiquetas', moduleId: 'etiquetado' },
  { id: 'conservacion', label: 'Conservación' },
  { id: 'sicted', label: 'SICTED', moduleId: 'sicted' },
  { id: 'contador-platos', label: 'Contador de platos', moduleId: 'raciones', managerOnly: true },
  { id: 'locales', label: 'Locales', moduleId: 'compras' },
  { id: 'ocr', label: 'Motor de extracción (OCR)' },
  { id: 'correo', label: 'Correo de envío (SMTP)' },
  { id: 'correo-restaurante', label: 'Correo del restaurante', moduleId: 'correo', managerOnly: true },
  { id: 'asistente', label: 'Asistente IA' },
  { id: 'captura-recetas-ia', label: 'Captura de recetas', moduleId: 'captura-recetas' },
  { id: 'mensaje-proveedor', label: 'Mensaje al proveedor' },
  { id: 'claves-api', label: 'Claves API' },
  { id: 'modulos', label: 'Módulos' },
  { id: 'check-in', label: 'Check-in', moduleId: 'check-in', managerOnly: true },
  { id: 'avisos', label: 'Avisos', moduleId: 'check-in', pushOnly: true },
  { id: 'copias-seguridad', label: 'Copias de seguridad', managerOnly: true },
  { id: 'permisos', label: 'Permisos por rol', managerOnly: true },
  { id: 'pantallas', label: 'Pantallas de inicio', managerOnly: true },
];

const MANAGER_ROLES = ['OWNER', 'ADMIN'];

/** Barra fija con enlaces a cada sección de Configuración (la página es larga). */
export function SettingsSectionIndex() {
  const { user } = useAuth();
  const { isEnabled } = useModules();
  const { data: push } = usePushState();
  const isManager = MANAGER_ROLES.includes(user?.role ?? '');
  const visible = SETTINGS_SECTIONS.filter(
    (s) => (!s.moduleId || isEnabled(s.moduleId)) && (!s.managerOnly || isManager) && (!s.pushOnly || push?.allowed),
  );

  return (
    <div
      role="navigation"
      aria-label="Secciones de configuración"
      className="sticky top-14 z-10 mb-6 -mx-2 flex gap-2 overflow-x-auto md:flex-wrap rounded-lg bg-surface-sunken/95 px-2 py-3 backdrop-blur"
    >
      {visible.map((s) => (
        <a
          key={s.id}
          href={`#${s.id}`}
          className="shrink-0 whitespace-nowrap rounded-full border border-line bg-surface-raised px-3 py-1.5 text-sm hover:border-primary/60 hover:text-primary"
        >
          {s.label}
        </a>
      ))}
    </div>
  );
}
