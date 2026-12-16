import type { NavItem } from './nav-config';

/** Entradas entre «Inicio» y «Más» en la barra inferior del móvil. */
export const MOBILE_NAV_SLOTS = 3;

/**
 * Aperturas que debe sumar un grupo (rol o cuentas compartidas) en 30 días para
 * que la barra se ordene por su uso. Con menos, el uso aún no dice nada fiable
 * y se muestran las entradas por defecto del grupo.
 */
export const MIN_USAGE_TO_RANK = 30;

export interface SectionUsage {
  href: string;
  count: number;
}

/**
 * Lo que cada grupo usa a diario según su trabajo, para cuando todavía no hay
 * uso medido. Cocina y sala fichan, rellenan hojas y etiquetan; la dirección
 * compra, recibe y escandalla; Gestión mira cifras y jornadas.
 */
const DEFAULTS_BY_AUDIENCE: Record<string, string[]> = {
  SHARED: ['/dashboard/check-in', '/dashboard/sicted', '/dashboard/etiquetado'],
  USER: ['/dashboard/check-in', '/dashboard/sicted', '/dashboard/etiquetado'],
  USER_CUINER: ['/dashboard/cuiner', '/dashboard/recipes', '/dashboard/compras'],
  GESTION: ['/dashboard/gestion', '/dashboard/check-in/informes', '/dashboard/rrhh/solicitudes'],
  ADMIN: ['/dashboard/compras', '/dashboard/albaranes', '/dashboard/recipes'],
  OWNER: ['/dashboard/compras', '/dashboard/albaranes', '/dashboard/recipes'],
};
const FALLBACK_DEFAULTS = DEFAULTS_BY_AUDIENCE.ADMIN;

/** Grupo con el que se mide el uso: rol, o SHARED en cuentas compartidas. */
export function usageAudience(user: { role?: string; isSharedAccount?: boolean } | null | undefined): string {
  if (user?.isSharedAccount) return 'SHARED';
  return user?.role ?? 'USER';
}

/**
 * Elige las entradas de la barra entre las que el usuario puede abrir: primero
 * las más abiertas por su grupo, y si faltan, las de por defecto de su grupo y
 * después las del menú en su orden.
 */
export function pickMobileNav(
  candidates: NavItem[],
  usage: SectionUsage[] | undefined,
  audience: string,
): NavItem[] {
  const byHref = new Map(candidates.filter((item) => item.href !== '/dashboard').map((item) => [item.href, item]));
  const picked: NavItem[] = [];
  const add = (href: string) => {
    const item = byHref.get(href);
    if (item && !picked.includes(item) && picked.length < MOBILE_NAV_SLOTS) picked.push(item);
  };

  const total = (usage ?? []).reduce((sum, row) => sum + row.count, 0);
  if (total >= MIN_USAGE_TO_RANK) {
    [...(usage ?? [])].sort((a, b) => b.count - a.count).forEach((row) => add(row.href));
  }
  (DEFAULTS_BY_AUDIENCE[audience] ?? FALLBACK_DEFAULTS).forEach(add);
  byHref.forEach((_, href) => add(href));
  return picked;
}

/**
 * Sección del menú a la que pertenece una ruta: la de prefijo más largo. Así
 * `/dashboard/albaranes/123/lineas` cuenta como «Albaranes».
 */
export function sectionHrefFor(pathname: string, items: NavItem[]): string | null {
  let best: string | null = null;
  for (const { href } of items) {
    const matches = pathname === href || pathname.startsWith(`${href}/`);
    if (matches && (!best || href.length > best.length)) best = href;
  }
  return best;
}
