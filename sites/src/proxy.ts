import { NextResponse, type NextRequest } from "next/server";

/**
 * Todas las webs las sirve este mismo servidor. Por cada petición se lee el
 * dominio y se reescribe la ruta a `/web/<dominio>/…`, de modo que cada
 * web tiene sus propias páginas en caché. Con `?preview=<token>` se va a
 * `/web-preview/<dominio>/…`, que nunca se guarda en caché.
 */
export function proxy(request: NextRequest) {
  const host = siteHost(request);
  if (!host) return new NextResponse(null, { status: 400 });

  const url = request.nextUrl.clone();
  const preview = url.searchParams.get("preview");
  const base = preview ? "/web-preview" : "/web";
  url.pathname = `${base}/${encodeURIComponent(host)}${url.pathname === "/" ? "" : url.pathname}`;
  return NextResponse.rewrite(url);
}

/** Dominio de la petición en minúsculas y sin puerto. */
function siteHost(request: NextRequest): string | null {
  const raw = request.headers.get("host") ?? "";
  const host = raw.toLowerCase().replace(/:\d+$/, "");
  // En desarrollo, localhost hace de la web indicada en SITES_DEV_HOST.
  if (process.env.NODE_ENV !== "production" && host === "localhost") {
    return process.env.SITES_DEV_HOST?.toLowerCase() ?? null;
  }
  return /^[a-z0-9.-]+$/.test(host) ? host : null;
}

export const config = {
  // Todo pasa por el reescritor salvo los ficheros de Next, la API interna y
  // los pictogramas de alérgenos (comunes a todas las webs).
  // /web/… también se reescribe: desde un dominio nunca se puede pedir
  // directamente la web de otro.
  matcher: ["/((?!_next/|api/|allergens/|favicon.ico|robots.txt).*)"],
};
