import { useSyncExternalStore } from 'react';

/**
 * Código del restaurante con el que se entró la última vez en este dispositivo.
 * Cerrar sesión no lo borra: así el personal solo escribe correo y contraseña.
 * Es un dato de comodidad, no de seguridad: el servidor valida igual el código.
 */
const KEY = 'restaurante_recordado';
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

function read(): string | null {
  return localStorage.getItem(KEY) || null;
}

export function rememberRestaurant(slug: string) {
  localStorage.setItem(KEY, slug);
  listeners.forEach((l) => l());
}

export function forgetRestaurant() {
  localStorage.removeItem(KEY);
  listeners.forEach((l) => l());
}

/** En el servidor no hay localStorage: se pinta como si no hubiera ninguno guardado. */
export function useRememberedRestaurant(): string | null {
  return useSyncExternalStore(subscribe, read, () => null);
}
