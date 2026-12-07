import { revalidateTag } from "next/cache";
import { timingSafeEqual } from "crypto";
import { hostTag } from "@/lib/chefchek-public-api";

/**
 * El backend llama aquí al guardar algo de una web: se invalida la caché de
 * sus dominios para que el siguiente visitante vea el cambio.
 * Cuerpo: { "hosts": ["chefchek.warynessy.com", …] }.
 */
export async function POST(request: Request) {
  const secret = process.env.SITES_REVALIDATE_SECRET;
  const given = request.headers.get("x-revalidate-secret") ?? "";
  if (!secret || !sameSecret(given, secret)) {
    return Response.json({ error: "No autorizado" }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as { hosts?: unknown } | null;
  const hosts = Array.isArray(body?.hosts)
    ? body.hosts.filter((h): h is string => typeof h === "string" && h.length > 0)
    : [];
  for (const host of hosts) revalidateTag(hostTag(host.toLowerCase()), { expire: 0 });
  return Response.json({ revalidated: hosts.length });
}

function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
