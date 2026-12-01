import { createHash } from "crypto";

const MAX_ENDPOINT_LENGTH = 2048;

/** Servicios push de los navegadores. `*.` admite cualquier subdominio. */
const ALLOWED_HOSTS = [
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "*.push.apple.com",
  "*.notify.windows.com",
];

/**
 * La dirección de envío la manda el navegador y el servidor le hace una
 * petición: solo se admiten los servicios push conocidos, para que nadie
 * pueda usarla contra la red interna.
 */
export function isAllowedPushEndpoint(value: string): boolean {
  if (value.length > MAX_ENDPOINT_LENGTH) {
    return false;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port || url.username || url.password) {
    return false;
  }
  return ALLOWED_HOSTS.some((host) =>
    host.startsWith("*.")
      ? url.hostname.endsWith(host.slice(1))
      : url.hostname === host,
  );
}

/** Identifica una dirección de envío sin tener que descifrarla. */
export function hashPushEndpoint(endpoint: string): string {
  return createHash("sha256").update(endpoint).digest("hex");
}
