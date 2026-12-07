import type { MenuTranslations } from "@/lib/chefchek-public-api";

/** Texto de un campo en el idioma pedido; si no está traducido, el original. */
export function localized<T extends string | null>(
  translations: MenuTranslations,
  locale: string,
  field: string,
  original: T,
): T | string {
  return translations[locale]?.[field]?.trim() || original;
}

/** «1 de enero» en el idioma de la página. */
export function formatDay(isoDate: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${isoDate}T00:00:00Z`),
  );
}

/** Nombre del día de la semana (1 = lunes … 7 = domingo). */
export function weekDayName(day: number, locale: string): string {
  // El 1 de enero de 2024 fue lunes.
  return new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(2024, 0, day)),
  );
}

export function formatMenuPrice(amount: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).format(amount);
}
