import type { PublicSite } from "./chefchek-public-api";

/** «/» lleva al idioma por defecto de la web; 404 si el dominio no tiene web. */
export function redirectToDefaultLocale(site: PublicSite | null, request: Request) {
  if (!site) return new Response("Not found", { status: 404 });
  // Se conserva la query (?preview=…) y se usa la URL pública, no la interna.
  const url = new URL(request.url);
  return new Response(null, {
    status: 307,
    headers: { Location: `/${site.defaultLocale}${url.search}` },
  });
}
