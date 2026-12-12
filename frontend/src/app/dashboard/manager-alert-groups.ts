import type { NotificationEvent } from '@/lib/websocket-client';

/**
 * Grupos de avisos de la lista de gerencia. Se reconocen por el título, que
 * es lo único fiable también en los avisos antiguos (no todos traen un tipo
 * semántico). El orden es el de la pantalla: lo que pide actuar, primero.
 */
const GROUPS: { key: string; label: string; urgent: boolean; titles: string[] }[] = [
  { key: 'recepcion', label: 'Recepciones incompletas', urgent: true, titles: ['Recepción parcial', 'No ha llegado todo el pedido', '¿Carga doble?'] },
  { key: 'incidencias', label: 'Incidencias de pedido sin cerrar', urgent: true, titles: ['Incidencia de pedido sin cerrar'] },
  { key: 'precio', label: 'Cambios de precio', urgent: false, titles: ['Cambio de precio'] },
  { key: 'pactado', label: 'Fuera del precio pactado', urgent: false, titles: ['Desviación de precio'] },
  { key: 'formato', label: 'Formatos dudosos', urgent: false, titles: ['Formato dudoso'] },
  { key: 'hoja', label: 'Hojas SICTED sin completar', urgent: true, titles: ['Hoja sin completar'] },
  { key: 'cuiner', label: 'No se pudo cargar en Cuiner', urgent: true, titles: ['No se pudo cargar en Cuiner'] },
  { key: 'platos', label: 'Platos agotados o quedan pocos', urgent: false, titles: ['Agotado', 'Quedan pocas'] },
];

export interface AlertGroup {
  key: string;
  label: string;
  urgent: boolean;
  items: NotificationEvent[];
  /** Primeros nombres distintos del grupo, para la línea de detalle. */
  names: string[];
}

const NAMES_SHOWN = 3;

/** «Cambio de precio: Punto Verde» → «Punto Verde»; «Hoja sin completar» → nombre de la hoja del mensaje. */
function itemName(notif: NotificationEvent): string {
  const colon = notif.title.indexOf(': ');
  if (colon !== -1) return notif.title.slice(colon + 2).trim();
  const quoted = /"([^"]+)"/.exec(notif.message);
  return quoted ? quoted[1] : notif.title;
}

/** Variantes de grafía («BARRAS DE PAN» / «Barras de pan») cuentan como un mismo nombre. */
function distinctNames(items: NotificationEvent[]): string[] {
  const seen = new Map<string, string>();
  for (const item of items) {
    const name = itemName(item);
    const key = name.toLocaleLowerCase('es');
    if (!seen.has(key)) seen.set(key, name);
  }
  return [...seen.values()];
}

/** Agrupa los avisos sin leer; los que no encajan van a «Otros avisos». Sin grupos vacíos. */
export function groupManagerAlerts(notifications: NotificationEvent[]): AlertGroup[] {
  const buckets = GROUPS.map((g) => ({ ...g, items: [] as NotificationEvent[] }));
  const other: NotificationEvent[] = [];
  for (const notif of notifications) {
    const group = buckets.find((g) => g.titles.some((t) => notif.title.startsWith(t)));
    (group ? group.items : other).push(notif);
  }
  const groups = buckets.map(({ key, label, urgent, items }) => ({ key, label, urgent, items, names: [] as string[] }));
  groups.push({ key: 'otros', label: 'Otros avisos', urgent: false, items: other, names: [] });
  return groups
    .filter((g) => g.items.length > 0)
    .map((g) => ({ ...g, names: distinctNames(g.items) }));
}

/** «Tasa Servicio · Punto Verde · Agua… · +120» */
export function groupDetail(group: AlertGroup): string {
  const shown = group.names.slice(0, NAMES_SHOWN);
  const rest = group.items.length - shown.length;
  return rest > 0 ? `${shown.join(' · ')} · +${rest}` : shown.join(' · ');
}
