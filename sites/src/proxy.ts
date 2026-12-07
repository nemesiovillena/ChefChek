import { NextResponse, type NextRequest } from "next/server";
import { siteHost } from "@/lib/site-host";

/**
 * Todas las webs las sirve este mismo servidor. Por cada petición se lee el
 * dominio y se reescribe la ruta a `/web/<dominio>/…`, de modo que cada
 * web tiene sus propias páginas en caché. Con `?preview=<token>` se va a
 * `/web-preview/<dominio>/…`, que nunca se guarda en caché.
 */
export function proxy(request: NextRequest) {
  const host = siteHost(request.headers.get("host"));
  if (!host) return new NextResponse(null, { status: 400 });

  const url = request.nextUrl.clone();
  const preview = url.searchParams.get("preview");
  const base = preview ? "/web-preview" : "/web";
  url.pathname = `${base}/${encodeURIComponent(host)}${url.pathname === "/" ? "" : url.pathname}`;
  return NextResponse.rewrite(url);
}

export const config = {
  // Todo pasa por el reescritor salvo los ficheros de Next, la API interna y
  // los pictogramas de alérgenos (comunes a todas las webs).
  // /web/… también se reescribe: desde un dominio nunca se puede pedir
  // directamente la web de otro.
  matcher: ["/((?!_next/|api/|allergens/|favicon.ico|robots.txt).*)"],
};
