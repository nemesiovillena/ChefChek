/**
 * Opciones cerradas de la web pública: plantillas, secciones e idiomas.
 * Las comparten el backend (validación) y el panel (lo que se ofrece).
 */

export interface WebTemplateDefinition {
  key: string;
  name: string;
  description: string;
  /** Las plantillas todavía sin maquetar no se pueden elegir. */
  available: boolean;
}

export const WEB_TEMPLATES: WebTemplateDefinition[] = [
  {
    key: "elegante",
    name: "Elegante",
    description: "Restaurante clásico: fotos grandes, tipografía con serifa",
    available: true,
  },
  {
    key: "informal",
    name: "Informal",
    description: "Hamburguesería o bar: colores vivos y tono desenfadado",
    available: false,
  },
];

/** Secciones que se pueden mostrar u ocultar en la web. */
export const WEB_SECTIONS = [
  { key: "carta", label: "Carta" },
  { key: "menus", label: "Menús" },
  { key: "galeria", label: "Galería" },
  { key: "espacios", label: "Espacios" },
  { key: "experiencias", label: "Experiencias" },
  { key: "reservas", label: "Reservas" },
  { key: "contacto", label: "Contacto" },
  { key: "resenas", label: "Reseñas" },
] as const;

export type WebSectionKey = (typeof WEB_SECTIONS)[number]["key"];

/** Idiomas que puede tener la web. El español es siempre el idioma base. */
export const WEB_LOCALES = [
  { code: "es", name: "Español" },
  { code: "en", name: "Inglés" },
  { code: "fr", name: "Francés" },
  { code: "de", name: "Alemán" },
  { code: "ca", name: "Catalán" },
] as const;

export const WEB_BASE_LOCALE = "es";

export const WEB_TEMPLATE_KEYS = WEB_TEMPLATES.map((t) => t.key);
export const WEB_SECTION_KEYS: string[] = WEB_SECTIONS.map((s) => s.key);
export const WEB_EXTRA_LOCALE_CODES: string[] = WEB_LOCALES.map(
  (l) => l.code,
).filter((code) => code !== WEB_BASE_LOCALE);

/** Todas las secciones visibles: el punto de partida de una web nueva. */
export function defaultWebSections(): Record<string, boolean> {
  return Object.fromEntries(WEB_SECTION_KEYS.map((key) => [key, true]));
}
