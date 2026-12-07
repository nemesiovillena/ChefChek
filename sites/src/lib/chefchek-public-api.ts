import "server-only";

/** Lo que el backend dice de una web (GET /api/v1/public/web/resolve). */
export interface PublicSite {
  tenantSlug: string;
  restaurantName: string;
  templateKey: string;
  published: boolean;
  sections: Record<string, boolean>;
  defaultLocale: string;
  locales: string[];
}

const API_URL = process.env.CHEFCHEK_API_URL ?? "http://localhost:3001";
/** Cada cuánto se vuelve a preguntar al backend aunque nadie avise. */
const REVALIDATE_SECONDS = 300;

/** Etiqueta de caché de la web de un dominio: el backend la invalida al guardar. */
export const hostTag = (host: string) => `host:${host}`;

/** Web publicada de un dominio (en caché), o null si no hay. */
export function getPublishedSite(host: string): Promise<PublicSite | null> {
  return fetchSite(host, undefined, {
    next: { revalidate: REVALIDATE_SECONDS, tags: [hostTag(host)] },
  });
}

/** Web en borrador vista con un enlace de vista previa: nunca en caché. */
export function getPreviewSite(host: string, token: string): Promise<PublicSite | null> {
  return fetchSite(host, token, { cache: "no-store" });
}

async function fetchSite(
  host: string,
  preview: string | undefined,
  init: RequestInit,
): Promise<PublicSite | null> {
  const url = new URL("/api/v1/public/web/resolve", API_URL);
  url.searchParams.set("host", host);
  if (preview) url.searchParams.set("preview", preview);
  const response = await fetch(url, init);
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(`ChefChek respondió ${response.status} al pedir la web de ${host}`);
  }
  return (await response.json()) as PublicSite;
}

/** Textos de otro idioma de una categoría o plato: { en: { name, description } }. */
export type Translations = Record<
  string,
  { name?: string; description?: string; labels?: Record<string, string> } | undefined
>;

export interface PublicDish {
  name: string;
  description: string | null;
  photoUrl: string | null;
  translations: Translations;
  /** IDs de alérgeno (1-14); null si el restaurante no los ha revisado. */
  allergens: number[] | null;
  prices: { label: string | null; amount: number | null; byWeight: boolean }[];
}

export interface PublicCategory {
  name: string;
  translations: Translations;
  dishes: PublicDish[];
  subcategories: PublicCategory[];
}

/** Carta publicada de un dominio. Con token de vista previa, sin caché. */
export async function getCarta(host: string, preview?: string): Promise<PublicCategory[]> {
  const url = new URL("/api/v1/public/web/carta", API_URL);
  url.searchParams.set("host", host);
  if (preview) url.searchParams.set("preview", preview);
  const response = await fetch(
    url,
    preview ? { cache: "no-store" } : { next: { revalidate: REVALIDATE_SECONDS, tags: [hostTag(host)] } },
  );
  if (!response.ok) {
    throw new Error(`ChefChek respondió ${response.status} al pedir la carta de ${host}`);
  }
  return ((await response.json()) as { categories: PublicCategory[] }).categories;
}
