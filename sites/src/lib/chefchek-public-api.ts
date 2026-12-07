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
