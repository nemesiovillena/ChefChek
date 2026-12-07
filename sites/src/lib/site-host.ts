/**
 * Dominio de una petición en minúsculas y sin puerto, o null si no vale.
 * En desarrollo, localhost hace de la web indicada en SITES_DEV_HOST.
 */
export function siteHost(rawHost: string | null): string | null {
  const host = (rawHost ?? "").toLowerCase().replace(/:\d+$/, "");
  if (process.env.NODE_ENV !== "production" && host === "localhost") {
    return process.env.SITES_DEV_HOST?.toLowerCase() ?? null;
  }
  return /^[a-z0-9.-]+$/.test(host) ? host : null;
}
