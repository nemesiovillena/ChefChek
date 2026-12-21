/**
 * Traducciones de la carta de la web. Se guardan en el campo `translations`
 * de cada plato o categoría: { en: { name, description, labels } }, donde
 * `labels` traduce las etiquetas de precio («Ración» → «Portion»). Lo que
 * falta se ve en el idioma principal de la web.
 */

export interface ItemTranslation {
  name?: string;
  description?: string;
  labels?: Record<string, string>;
  [field: string]: string | Record<string, string> | undefined;
}
export type Translations = Record<string, ItemTranslation>;

/** Campos traducibles de un tipo de elemento: longitud máxima y limpieza extra. */
export type TranslationFields = Record<
  string,
  { max: number; clean?: (value: string) => string }
>;

/** Platos y categorías de la carta. */
export const CARTA_FIELDS: TranslationFields = {
  name: { max: 160 },
  description: { max: 1200 },
};

/** Lo que hay que traducir de un elemento: sus textos por campo y etiquetas de precio. */
export interface TranslatableItem {
  key: string;
  fields: Record<string, string | null | undefined>;
  labels?: string[];
}

const LANGUAGE_NAMES: Record<string, string> = {
  en: "inglés",
  fr: "francés",
  de: "alemán",
  ca: "catalán",
  es: "español",
};

const MAX_LABEL = 40;

function cleanText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const text = value.trim().slice(0, max);
  return text || undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Deja solo idiomas activos de la web y textos válidos; descarta el resto
 * sin error (venga del panel o de la IA).
 */
export function sanitizeTranslations(
  input: unknown,
  locales: string[],
  fields: TranslationFields = CARTA_FIELDS,
): Translations {
  const out: Translations = {};
  if (!isRecord(input)) {
    return out;
  }
  for (const locale of locales) {
    const raw = input[locale];
    if (!isRecord(raw)) {
      continue;
    }
    const entry: ItemTranslation = {};
    for (const [field, spec] of Object.entries(fields)) {
      let text = cleanText(raw[field], spec.max);
      if (text && spec.clean) {
        text = spec.clean(text) || undefined;
      }
      if (text) {
        entry[field] = text;
      }
    }
    if (isRecord(raw.labels)) {
      const labels: Record<string, string> = {};
      for (const [from, to] of Object.entries(raw.labels)) {
        const source = cleanText(from, MAX_LABEL);
        const target = cleanText(to, MAX_LABEL);
        if (source && target) {
          labels[source] = target;
        }
      }
      if (Object.keys(labels).length) {
        entry.labels = labels;
      }
    }
    if (Object.keys(entry).length) {
      out[locale] = entry;
    }
  }
  return out;
}

/** ¿Le falta a este elemento algún texto en alguno de los idiomas? */
export function missingTranslation(
  item: TranslatableItem,
  current: unknown,
  locales: string[],
  fields: TranslationFields = CARTA_FIELDS,
): boolean {
  const t = sanitizeTranslations(current, locales, fields);
  return locales.some((locale) => {
    const e = t[locale];
    return (
      Object.entries(item.fields).some(([f, v]) => !!v?.trim() && !e?.[f]) ||
      (item.labels ?? []).some((l) => !e?.labels?.[l])
    );
  });
}

/** Mensajes para pedir a la IA la traducción de varios elementos de una vez. */
export function translationPrompt(
  items: TranslatableItem[],
  sourceLocale: string,
  locales: string[],
): { system: string; user: string } {
  const targets = locales
    .map((l) => `"${l}" (${LANGUAGE_NAMES[l] ?? l})`)
    .join(", ");
  const system = [
    `Traduces la carta de un restaurante desde el ${LANGUAGE_NAMES[sourceLocale] ?? sourceLocale} a: ${targets}.`,
    "Tono de carta de restaurante, breve y natural. No inventes ni añadas nada.",
    "Respeta nombres propios, marcas, denominaciones de origen y nombres de vinos o bebidas: esos no se traducen.",
    'Responde SOLO con JSON: {"<key>": {"<idioma>": {"<campo>": "...", "labels": {"<etiqueta original>": "<traducida>"}}}}, con los mismos campos que el original.',
    "Incluye labels solo con las etiquetas recibidas. En los campos HTML conserva exactamente las etiquetas y traduce solo el texto.",
  ].join("\n");
  const payload = items.map((i) => ({
    key: i.key,
    ...Object.fromEntries(
      Object.entries(i.fields)
        .map(([f, v]) => [f, v?.trim()])
        .filter(([, v]) => !!v),
    ),
    ...(i.labels?.length ? { labels: i.labels } : {}),
  }));
  return { system, user: JSON.stringify(payload) };
}

/**
 * La IA pide un objeto por clave, pero a veces devuelve una lista donde cada
 * elemento lleva su `key`. Ambas formas se leen igual.
 */
function keyedReply(parsed: unknown): Record<string, unknown> {
  if (Array.isArray(parsed)) {
    const out: Record<string, unknown> = {};
    for (const item of parsed) {
      if (isRecord(item) && typeof item.key === "string") {
        const { key, ...rest } = item;
        out[key] = rest;
      }
    }
    return out;
  }
  return isRecord(parsed) ? parsed : {};
}

/** Lee la respuesta de la IA: traducciones saneadas por clave de elemento. */
export function parseTranslationResponse(
  content: string,
  keys: string[],
  locales: string[],
  fields: TranslationFields = CARTA_FIELDS,
): Map<string, Translations> {
  const json = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const byKey = keyedReply(JSON.parse(json));
  const result = new Map<string, Translations>();
  for (const key of keys) {
    const t = sanitizeTranslations(byKey[key], locales, fields);
    if (Object.keys(t).length) {
      result.set(key, t);
    }
  }
  return result;
}

/**
 * Al cambiar la descripción original, la traducción que no se ha tocado en el
 * mismo guardado describe el texto anterior: se quita para que vuelva a
 * traducirse. Una traducción editada a mano en ese guardado se conserva.
 */
export function withoutStaleDescriptions(
  incoming: Translations,
  stored: unknown,
): Translations {
  const previous = sanitizeTranslations(stored, Object.keys(incoming));
  const out: Translations = {};
  for (const [locale, entry] of Object.entries(incoming)) {
    const { description, ...rest } = entry;
    const stale =
      description !== undefined &&
      previous[locale]?.description === description;
    const kept = stale ? rest : entry;
    if (Object.keys(kept).length) {
      out[locale] = kept;
    }
  }
  return out;
}

/** Une traducciones: lo nuevo rellena, y con `overwrite` también sustituye. */
export function mergeTranslations(
  current: Translations,
  incoming: Translations,
  overwrite: boolean,
): Translations {
  const out: Translations = { ...current };
  for (const [locale, entry] of Object.entries(incoming)) {
    const base = out[locale] ?? {};
    out[locale] = overwrite
      ? { ...base, ...entry, labels: { ...base.labels, ...entry.labels } }
      : {
          ...entry,
          ...base,
          labels: { ...entry.labels, ...base.labels },
        };
    if (!Object.keys(out[locale].labels ?? {}).length) {
      delete out[locale].labels;
    }
  }
  return out;
}
