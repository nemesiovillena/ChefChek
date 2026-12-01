import apiClient from './api-client';

/** Avisos push en este navegador: qué admite, activarlos y darlos de baja. */

export type PushPlatform = 'IOS' | 'ANDROID' | 'DESKTOP';

/**
 * ready: se pueden activar. install: es un iPhone o iPad y antes hay que
 * añadir la app a la pantalla de inicio. blocked: se denegó el permiso.
 * unsupported: este navegador no admite avisos.
 */
export type PushSupport = 'ready' | 'install' | 'blocked' | 'unsupported';

export interface PushDeviceState {
  platform: PushPlatform;
  support: PushSupport;
  /** Identifica a este navegador entre los dispositivos activados; null = sin activar. */
  endpointHash: string | null;
}

/** Margen para que cerrar o iniciar sesión nunca se quede esperando a los avisos. */
const SESSION_TIMEOUT_MS = 4000;

function detectPlatform(): PushPlatform {
  const ua = navigator.userAgent;
  // El iPad se presenta como un Mac, pero con pantalla táctil.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'IOS';
  return /Android/.test(ua) ? 'ANDROID' : 'DESKTOP';
}

function isInstalled(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function detectSupport(platform: PushPlatform): PushSupport {
  // En iPhone y iPad los avisos solo existen dentro de la app instalada.
  if (platform === 'IOS' && !isInstalled()) return 'install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission === 'denied' ? 'blocked' : 'ready';
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  // getRegistration y no ready: sin service worker, ready no termina nunca.
  const registration = await navigator.serviceWorker.getRegistration('/');
  return (await registration?.pushManager?.getSubscription()) ?? null;
}

/** Mismo cálculo que el servidor (sha256 en hexadecimal). */
async function hashEndpoint(endpoint: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function getPushDeviceState(): Promise<PushDeviceState> {
  const platform = detectPlatform();
  const subscription = await currentSubscription();
  return {
    platform,
    support: detectSupport(platform),
    endpointHash: subscription ? await hashEndpoint(subscription.endpoint) : null,
  };
}

function decodeKey(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function sameKey(current: ArrayBuffer | null | undefined, expected: Uint8Array): boolean {
  if (!current) return false;
  const bytes = new Uint8Array(current);
  return bytes.length === expected.length && bytes.every((byte, i) => byte === expected[i]);
}

/**
 * Activa los avisos en este navegador. Hay que llamarla al pulsar un botón y
 * sin esperas antes: si no, iOS no deja pedir el permiso.
 */
export async function activatePush(publicKey: string): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('No has dado permiso para recibir avisos en este dispositivo.');
  }
  const registration =
    (await navigator.serviceWorker.getRegistration('/')) ?? (await navigator.serviceWorker.register('/sw.js'));
  const key = decodeKey(publicKey);

  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
    // Se hizo con otra clave del servidor: ya no sirve.
    await subscription.unsubscribe();
    subscription = null;
  }
  const isNew = !subscription;
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });

  const { keys } = subscription.toJSON();
  try {
    await apiClient.post('/v1/push/devices', {
      endpoint: subscription.endpoint,
      p256dh: keys?.p256dh,
      auth: keys?.auth,
      platform: detectPlatform(),
    });
  } catch (error) {
    // Sin registrar en el servidor no llegaría nada: se deja como estaba.
    if (isNew) await subscription.unsubscribe().catch(() => false);
    throw error;
  }
}

/** Anula los avisos en el propio navegador. */
export async function unsubscribeThisBrowser(): Promise<void> {
  await (await currentSubscription())?.unsubscribe();
}

/** Espera como mucho el margen y nunca falla: la sesión no depende de los avisos. */
async function withinSessionMargin(task: () => Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const margin = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, SESSION_TIMEOUT_MS);
  });
  await Promise.race([task().catch(() => undefined), margin]);
  clearTimeout(timer);
}

/** Antes de cerrar sesión, mientras todavía es válida: este navegador deja de recibir avisos. */
export function stopPushOnLogout(): Promise<void> {
  return withinSessionMargin(async () => {
    const subscription = await currentSubscription();
    if (!subscription) return;
    // La baja en el navegador vale aunque el servidor no responda.
    await Promise.allSettled([
      subscription.unsubscribe(),
      apiClient.post('/v1/push/unregister', { endpoint: subscription.endpoint }),
    ]);
  });
}

/**
 * Tras iniciar sesión: si los avisos de este navegador eran de otra cuenta (no
 * cerró sesión), dejan de llegar. Si no se puede comprobar, también: es
 * preferible volver a activarlos a enseñar avisos a quien no toca.
 */
export function stopForeignPushOnLogin(): Promise<void> {
  return withinSessionMargin(async () => {
    const subscription = await currentSubscription();
    if (!subscription) return;
    const released = await apiClient
      .post<{ released: boolean }>('/v1/push/release', { endpoint: subscription.endpoint })
      .then(({ data }) => data.released)
      .catch(() => true);
    if (released) await subscription.unsubscribe();
  });
}
