import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Formato monetario español: coma decimal y símbolo detrás ("1.234,56 €").
export function formatEuro(value: number, decimals = 2): string {
  const n = (value ?? 0).toLocaleString('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${n} €`;
}

// Precio por unidad de referencia (€/kg, €/l, €/ud): 2 decimales, o 3 si los
// tiene. Un sobre de azúcar a 0,002 € no puede salir como «0,00 €».
export function formatUnitPrice(value: number): string {
  const n = (value ?? 0).toLocaleString('es-ES', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 3,
  });
  return `${n} €`;
}

// Porcentaje en formato español ("8,1 %", "+8,1 %" con signed).
export function formatPercent(value: number, decimals = 1, signed = false): string {
  const n = (value ?? 0).toLocaleString('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${signed && value > 0 ? '+' : ''}${n} %`;
}

// Cantidad en formato español: sin decimales si es entera, hasta 2 si no ("1.250", "2,5").
export function formatQuantity(value: number): string {
  return (value ?? 0).toLocaleString('es-ES', { maximumFractionDigits: 2 });
}

// Fecha corta española ("10 dic 2026"), la misma en todo el grupo Almacén.
export function formatShortDate(date: string | Date): string {
  return new Date(date).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
}

// Convierte un texto en slug URL-safe: minúsculas, sin acentos, guiones.
// El backend exige slug único por tenant+context al crear categorías.
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Minúsculas y sin tildes, para búsquedas que no distinguen "cafe" de "Café".
export function foldAccents(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

// Descarga un Blob como archivo en el navegador (ancla un <a> y hace click).
// Centraliza el patrón que se repetía inline en digital-menu/articulos/recipes.
export function downloadBlob(filename: string, blob: Blob): void {
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  window.URL.revokeObjectURL(url);
  document.body.removeChild(a);
}

// Formatea bytes (Number o string desde BigInt del backend) a humano: "1,2 MB".
export function formatBytes(bytes: number | string | null | undefined): string {
  if (bytes === null || bytes === undefined) return '—';
  const n = typeof bytes === 'string' ? Number(bytes) : bytes;
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), units.length - 1);
  const v = n / Math.pow(1024, i);
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

// Número con su palabra en singular o plural: «1 marca», «5 marcas».
export function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
