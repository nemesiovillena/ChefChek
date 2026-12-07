import { NextResponse, type NextRequest } from "next/server";
import { unlockMenuGroup } from "@/lib/chefchek-public-api";
import { siteHost } from "@/lib/site-host";

/**
 * Abre un grupo de menús con contraseña. El navegador del visitante llama
 * aquí y esta ruta pregunta a ChefChek por el dominio de la propia petición,
 * así que solo puede abrir grupos de la web en la que está.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const host = siteHost(request.headers.get("host"));
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as { password?: unknown; preview?: unknown } | null;
  const password = typeof body?.password === "string" ? body.password.slice(0, 100) : "";
  const preview = typeof body?.preview === "string" ? body.preview : undefined;
  if (!host || !password) return NextResponse.json(null, { status: 400 });

  const result = await unlockMenuGroup(host, id, password, preview);
  // Solo se reenvían los estados que la página sabe explicar.
  const status = [200, 201, 401, 404, 429].includes(result.status) ? result.status : 502;
  return NextResponse.json(result.body, { status: status === 201 ? 200 : status, headers: { "Cache-Control": "no-store" } });
}
