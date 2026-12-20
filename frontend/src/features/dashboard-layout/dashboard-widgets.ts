/**
 * Cards del dashboard que el administrador puede mostrar u ocultar en cada
 * dispositivo compartido. Mismos ids que el backend
 * (backend/src/modules/dashboard-layout/dashboard-widgets.ts): al añadir una
 * card, darla de alta en los dos.
 */
export const DASHBOARD_WIDGETS = [
  { id: 'prep-tasks', label: 'Tareas de preparación' },
  { id: 'sala-notificaciones', label: 'Notificaciones de Sala' },
  { id: 'pedidos-pendientes', label: 'Pedidos pendientes' },
  { id: 'alertas', label: 'Notificaciones y alertas' },
  { id: 'caducidades', label: 'Caducidades' },
  { id: 'sicted', label: 'Hojas SICTED' },
  { id: 'recetas', label: 'Recetas' },
  { id: 'etiquetado', label: 'Etiquetado' },
  { id: 'compras', label: 'Compras' },
  { id: 'crear-orden', label: 'Botón «Crear orden de producción»' },
  { id: 'raciones', label: 'Contador de platos' },
  { id: 'fichar', label: 'Fichar' },
  { id: 'notas', label: 'Notas' },
  { id: 'personal', label: 'Personal: incidencias' },
] as const;

export type DashboardWidgetId = (typeof DASHBOARD_WIDGETS)[number]['id'];

/** Rejilla del inicio configurado: 3 columnas; cada card ocupa 1-3 de ancho y 1-2 de alto. */
export const DASHBOARD_MAX_COLS = 3;
export const DASHBOARD_MAX_ROWS = 2;

/** Una card de la pantalla: qué card y cuánto ocupa. */
export interface DashboardWidgetSlot {
  id: string;
  cols: number;
  rows: number;
}

/**
 * Cómo se pinta el inicio: rejilla de cards, lista de cocina a pantalla
 * completa (tareas, Sala y accesos), pensada para la tablet de cocina, o
 * lista de gerencia (avisos agrupados y Sala de la semana), para el
 * ordenador. Mismos valores que el backend.
 */
export type DashboardView = 'cards' | 'kitchen-list' | 'manager-list';

export interface DashboardLayout {
  title: string;
  /** Cards visibles con su tamaño, en orden. */
  widgets: DashboardWidgetSlot[];
  /** Sin indicar: rejilla de cards. */
  view?: DashboardView;
}

export interface SharedDeviceLayout {
  userId: string;
  name: string;
  /**
   * device = dispositivo compartido; admin = cuenta de administración (OWNER/ADMIN);
   * role = pantalla común de las cuentas personales con rol Usuario.
   */
  kind: 'device' | 'admin' | 'role';
  /** null = sin configurar: ve el dashboard completo. */
  layout: DashboardLayout | null;
}

/** Título del dashboard cuando el dispositivo no tiene configuración. */
export const DEFAULT_DASHBOARD_TITLE = 'Cocina Principal';

export const cloneLayout = (layout: DashboardLayout): DashboardLayout => ({
  title: layout.title,
  widgets: layout.widgets.map((w) => ({ ...w })),
  view: layout.view ?? 'cards',
});

/** Roles que, con cuenta propia, ven el inicio de gerencia si no tienen pantalla configurada. */
const MANAGEMENT_HOME_ROLES = ['SUPERADMIN', 'OWNER', 'ADMIN', 'GESTION'];

/**
 * Qué inicio ve una cuenta: hay dos, la lista del personal (tareas en grande)
 * y la de gerencia (avisos y Sala de la semana). Los dos se adaptan al ancho
 * sin cambiar de estructura, así que la misma persona ve lo mismo en el
 * ordenador y en la tablet. Una pantalla configurada como lista manda; si no
 * (sin configurar o de las antiguas de tarjetas), decide el rol.
 */
export function homeView(
  layout: DashboardLayout | null | undefined,
  user: { role?: string; isSharedAccount?: boolean } | null | undefined,
): Exclude<DashboardView, 'cards'> {
  if (layout?.view === 'kitchen-list' || layout?.view === 'manager-list') return layout.view;
  return MANAGEMENT_HOME_ROLES.includes(user?.role ?? '') && user?.isSharedAccount !== true
    ? 'manager-list'
    : 'kitchen-list';
}
