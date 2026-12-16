/**
 * Tema elegido con el botón de la cabecera del panel, guardado en este
 * dispositivo. Sin elección guardada la app va en oscuro. En el servidor no hay
 * localStorage: se devuelve oscuro, que es el valor por defecto.
 */
export function readSavedThemeIsDark(): boolean {
  if (typeof window === 'undefined') return true;
  return localStorage.getItem('theme') !== 'light';
}
