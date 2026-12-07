import sanitizeHtml from "sanitize-html";
import type { TranslationFields } from "../carta/web-carta-translations";

/**
 * HTML de la descripción de un menú (editor del panel o traducción de la IA)
 * limpio para publicarlo en la web: solo formato de texto, sin estilos,
 * scripts, imágenes ni enlaces.
 */
export function sanitizeMenuHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: [
      "p",
      "br",
      "strong",
      "b",
      "em",
      "i",
      "u",
      "s",
      "h2",
      "h3",
      "h4",
      "ul",
      "ol",
      "li",
      "blockquote",
      "hr",
    ],
    allowedAttributes: {},
    // Los títulos de nivel 1 pasan a 2: el título de la página es el nombre del menú.
    transformTags: { h1: "h2" },
  }).trim();
}

/** ¿Queda algún texto visible? («<p></p>» del editor vacío cuenta como nada). */
export function hasVisibleText(html: string | null | undefined): boolean {
  return (
    !!html &&
    sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} }).trim()
      .length > 0
  );
}

/** Dirección del menú a partir del nombre: «Menú Degustación» → «menu-degustacion». */
export function menuSlug(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
  return slug || "menu";
}

/** Primer slug libre: «menu», «menu-2», «menu-3»… */
export function uniqueSlug(base: string, taken: Set<string>): string {
  if (!taken.has(base)) {
    return base;
  }
  let n = 2;
  while (taken.has(`${base}-${n}`)) {
    n++;
  }
  return `${base}-${n}`;
}

/**
 * Un menú con fecha de fin deja de salir en la web al día siguiente; antes de
 * la fecha de inicio sí sale (se anuncia con sus fechas).
 */
export function menuIsCurrent(endDate: Date | null, today: Date): boolean {
  if (!endDate) {
    return true;
  }
  const end = endDate.toISOString().slice(0, 10);
  return end >= today.toISOString().slice(0, 10);
}

/** Campos traducibles de un menú y de un grupo. */
export const MENU_FIELDS: TranslationFields = {
  name: { max: 160 },
  label: { max: 120 },
  availabilityTag: { max: 120 },
  info: { max: 800 },
  schedule: { max: 300 },
  // Un editor vaciado deja «<p></p>»: cuenta como sin traducir.
  descriptionHtml: {
    max: 60000,
    clean: (html) => {
      const safe = sanitizeMenuHtml(html);
      return hasVisibleText(safe) ? safe : "";
    },
  },
};
export const GROUP_FIELDS: TranslationFields = {
  name: { max: 160 },
  description: { max: 800 },
};
