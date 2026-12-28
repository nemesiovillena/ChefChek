import type { NavItem, NavSection } from '@/features/modules/lib/nav-config';
import type { HelpGuide } from './help-types';
import { ALMACEN_GUIDES } from './guides/almacen';
import { COCINA_GUIDES } from './guides/cocina';
import { EQUIPO_GUIDES } from './guides/equipo-y-fichajes';
import { GESTION_Y_CONTENIDO_GUIDES } from './guides/gestion-y-contenido';
import { HERRAMIENTAS_GUIDES } from './guides/herramientas';
import { SEGURIDAD_GUIDES } from './guides/seguridad-y-calidad';

/**
 * Guías de uso, una por módulo. Al cambiar una pantalla hay que actualizar aquí
 * su guía; al añadir un módulo al menú, escribir la suya (lo exige
 * e2e/ayuda-por-modulo.spec.ts).
 */
export const HELP_GUIDES: HelpGuide[] = [
  ...COCINA_GUIDES,
  ...ALMACEN_GUIDES,
  ...SEGURIDAD_GUIDES,
  ...EQUIPO_GUIDES,
  ...GESTION_Y_CONTENIDO_GUIDES,
  ...HERRAMIENTAS_GUIDES,
];

const covers = (path: string, pathname: string) => pathname === path || pathname.startsWith(`${path}/`);

/** Guía de una pantalla: la de la ruta más específica (Caducidades va con Etiquetado, no con APPCC). */
export function guideForPath(pathname: string): HelpGuide | undefined {
  let best: { guide: HelpGuide; length: number } | undefined;
  for (const guide of HELP_GUIDES) {
    for (const path of guide.paths) {
      if (covers(path, pathname) && path.length > (best?.length ?? 0)) best = { guide, length: path.length };
    }
  }
  return best?.guide;
}

export interface HelpGroup {
  title: string;
  guides: { guide: HelpGuide; icon: NavItem['icon'] }[];
}

/** Guías de lo que la persona ve en el menú, con el mismo orden y los mismos grupos. */
export function helpGroups(nav: NavSection[]): HelpGroup[] {
  const seen = new Set<string>();
  return nav
    .map(({ title = '', items }) => ({
      title,
      guides: items.flatMap((item) => {
        const guide = guideForPath(item.href);
        if (!guide || seen.has(guide.id)) return [];
        seen.add(guide.id);
        return [{ guide, icon: item.icon }];
      }),
    }))
    .filter((group) => group.guides.length > 0);
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\*\*/g, '')
    .toLowerCase();

/** ¿La guía habla de todo lo que se busca? Sin distinguir tildes ni mayúsculas. */
export function guideMatches(guide: HelpGuide, search: string): boolean {
  const text = plain(
    [guide.title, guide.summary, ...guide.sections.flatMap((s) => [s.title, ...s.items])].join(' '),
  );
  return plain(search)
    .split(/\s+/)
    .every((word) => text.includes(word));
}
