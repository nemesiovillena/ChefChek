import { toDots, ZplLabelSpec } from "../constants/zpl-presets";

export interface ZplFieldLayout {
  x: number;
  y: number;
  fontHeightDots: number;
  widthDots: number;
  maxLines: number;
  bold: boolean;
  /** Ancho medio de carácter / alto de fuente con el que se estima el ajuste de líneas. */
  charWidthRatio: number;
}

/**
 * Plantilla de calibración: posición/tamaño de cada campo en dots, ya
 * resuelta para un `ZplLabelSpec` + contenido concreto (nº de módulos de QR,
 * y qué campos opcionales aparecen). Cuando se pruebe en la Zebra física, los
 * ajustes de tamaño/posición se hacen tocando las constantes `*_TUNING` de
 * este archivo (no la lógica de generación) — este objeto es lo que hay que
 * inspeccionar/loggear para calibrar.
 */
export interface ZplLayout {
  widthDots: number;
  heightDots: number;
  dpi: number;
  /** Margen izquierdo/derecho en dots. */
  padDots: number;
  /** Margen superior/inferior en dots. */
  padYDots: number;
  product: ZplFieldLayout;
  lot: ZplFieldLayout;
  prep: ZplFieldLayout;
  consume: ZplFieldLayout;
  conservation: ZplFieldLayout;
  /** Solo se imprime si `hasHandledExtra`. */
  handledExtra: ZplFieldLayout;
  /** Solo se imprime si `hasAllergens`. */
  allergens: ZplFieldLayout;
  /** Ocupa todo el hueco libre; `maxLines` 0 = no cabe ninguna línea. */
  ingredients: ZplFieldLayout;
  responsable: ZplFieldLayout;
  /** Null en etiquetas compactas (sin QR). */
  qr: { x: number; y: number; magnification: number; modules: number } | null;
}

export interface ZplLayoutContent {
  /** Módulos reales del QR codificado; ignorado en etiquetas compactas. */
  qrModules: number;
  hasHandledExtra: boolean;
  hasAllergens: boolean;
  /**
   * Texto de alérgenos: si cabe en 1 línea no se reserva la 2ª (quedaba un
   * hueco vacío). Sin él se reservan las `maxLines` de alérgenos.
   */
  allergens?: string | null;
  /**
   * Nombre del producto: si cabe en 1 línea, el resto sube. Sin él se reservan
   * las `maxLines` del nombre.
   */
  productName?: string;
  /**
   * Texto de ingredientes (null = no lleva). Con él, el responsable va justo
   * tras la última línea estimada; sin él (undefined) se reserva todo el hueco
   * y el responsable queda al pie.
   */
  ingredients?: string | null;
}

/**
 * El 0,85 descuenta el hueco que deja el ajuste por palabras. El ancho medio
 * de carácter (respecto al alto) va en cada `*_TUNING`: estimar de más solo
 * deja aire, estimar de menos montaría líneas.
 */
const WORD_WRAP_FILL = 0.85;

/** Caracteres que caben (estimado a la baja) en una línea de `widthDots`. */
function charsPerLine(
  fontDots: number,
  widthDots: number,
  charWidthRatio: number,
): number {
  return Math.max(
    1,
    Math.floor((widthDots * WORD_WRAP_FILL) / (fontDots * charWidthRatio)),
  );
}

/** Líneas que ocupará `text` en el bloque `^FB` de `field` (mínimo 1). */
function estimateLines(text: string, field: ZplFieldLayout): number {
  return Math.max(
    1,
    Math.ceil(
      text.length /
        charsPerLine(
          field.fontHeightDots,
          field.widthDots,
          field.charWidthRatio,
        ),
    ),
  );
}

const ELLIPSIS = "...";

/**
 * Recorta `text` para que quepa en `field.maxLines` líneas, terminando en
 * "..." en un límite de palabra. Necesario porque `^FB` de Zebra NO corta lo
 * que no cabe: lo sobreimprime todo encima de la última línea.
 */
export function fitTextToField(text: string, field: ZplFieldLayout): string {
  const lineChars = charsPerLine(
    field.fontHeightDots,
    field.widthDots,
    field.charWidthRatio,
  );
  const capacity = lineChars * field.maxLines;
  if (text.length <= capacity) {
    return text;
  }
  const hard = text.slice(0, Math.max(0, capacity - ELLIPSIS.length));
  const lastSpace = hard.lastIndexOf(" ");
  // Corta en la última palabra completa salvo que eso tire más de media línea.
  const cut =
    lastSpace > hard.length - lineChars / 2 ? hard.slice(0, lastSpace) : hard;
  return cut.replace(/[\s,;:(]+$/, "") + ELLIPSIS;
}

/** Tamaño de fuente y alto de línea (mm) de un campo. */
interface FieldMetrics {
  fontMm: number;
  lineMm: number;
}

/**
 * Tipografía/espaciado de cada formato — únicos números a tocar tras una
 * prueba de impresión real. `standard` (60×40: con QR) y `compact` (57×32:
 * sin QR, todo el ancho para texto e ingredientes). Ver `ZPL_COMPACT_MAX_HEIGHT_MM`.
 */
interface ZplLayoutTuning {
  /** Ancho medio de carácter de la fuente 0 de Zebra respecto a su alto. */
  charWidthRatio: number;
  /** Tamaño físico objetivo del QR (mm). */
  qrTargetMm: number;
  qrGapMm: number;
  product: FieldMetrics & { maxLines: number };
  lot: FieldMetrics;
  prep: FieldMetrics;
  consume: FieldMetrics;
  conservation: FieldMetrics;
  handledExtra: FieldMetrics;
  allergens: FieldMetrics & { maxLines: number };
  ingredients: FieldMetrics;
  responsable: { fontMm: number; heightMm: number };
}

// Probado en una ZD220 real con rollo 60×40: con la tipografía anterior el
// texto quedaba pequeño y sobraban varias líneas vacías sobre el responsable,
// así que se agranda ~20-25% (a costa de una línea de ingredientes con alérgenos).
const STANDARD_TUNING: ZplLayoutTuning = {
  charWidthRatio: 0.65,
  qrTargetMm: 15,
  qrGapMm: 1.0,
  product: { fontMm: 2.9, lineMm: 3.3, maxLines: 2 },
  lot: { fontMm: 3.4, lineMm: 3.9 },
  prep: { fontMm: 2.5, lineMm: 2.9 },
  consume: { fontMm: 2.7, lineMm: 3.1 },
  conservation: { fontMm: 2.5, lineMm: 2.9 },
  handledExtra: { fontMm: 2.4, lineMm: 2.8 },
  allergens: { fontMm: 2.1, lineMm: 2.5, maxLines: 2 },
  ingredients: { fontMm: 1.9, lineMm: 2.2 },
  responsable: { fontMm: 2.3, heightMm: 2.7 },
};

// Medido en una etiqueta 57×32 impresa en la ZD220: 70 caracteres de
// ingredientes ocupaban ~42 de los 51 mm (ancho medio ≈ 0,40 del alto), pero
// con 0,65 se cortaban con «...» a ~45 por línea. Se usa 0,45 (con el 0,85 de
// ajuste por palabras queda ~30% de margen) y la letra sube ~15% con más aire
// arriba y abajo (ver ZPL_COMPACT_PADDING_*).
const COMPACT_TUNING: ZplLayoutTuning = {
  charWidthRatio: 0.45,
  qrTargetMm: 0,
  qrGapMm: 0,
  product: { fontMm: 2.6, lineMm: 2.9, maxLines: 2 },
  lot: { fontMm: 2.9, lineMm: 3.2 },
  prep: { fontMm: 2.1, lineMm: 2.4 },
  consume: { fontMm: 2.4, lineMm: 2.7 },
  conservation: { fontMm: 2.1, lineMm: 2.4 },
  handledExtra: { fontMm: 1.8, lineMm: 2.0 },
  allergens: { fontMm: 1.9, lineMm: 2.15, maxLines: 2 },
  ingredients: { fontMm: 1.7, lineMm: 2.0 },
  responsable: { fontMm: 1.9, heightMm: 2.2 },
};

/**
 * Calcula la geometría (posiciones/tamaños en dots) de cada campo para un
 * `spec` y el contenido concreto de la etiqueta (nº de módulos de QR ya
 * resuelto + qué campos opcionales aparecen, para que el resto cierre el
 * hueco). Función pura, sin ZPL — es la "plantilla de prueba" para calibrar
 * en la Zebra física ajustando solo las constantes `*_TUNING` de arriba.
 */
export function computeZplLayout(
  spec: ZplLabelSpec,
  content: ZplLayoutContent,
): ZplLayout {
  const tuning = spec.compact ? COMPACT_TUNING : STANDARD_TUNING;
  const d = (valueMm: number) => toDots(valueMm, spec.dpi);
  const widthDots = d(spec.widthMm);
  const heightDots = d(spec.heightMm);
  const pad = d(spec.paddingMm);
  const padY = d(spec.paddingYMm);
  const x0 = pad;
  const contentW = widthDots - pad * 2;
  const contentH = heightDots - padY * 2;

  // QR (esquina superior derecha) solo en etiquetas estándar; en compactas
  // ese hueco se dedica al texto a todo el ancho.
  let qr: ZplLayout["qr"] = null;
  let qrSize = 0;
  if (!spec.compact) {
    const magnification = Math.max(
      2,
      Math.round(d(tuning.qrTargetMm) / content.qrModules),
    );
    qrSize = magnification * content.qrModules;
    qr = {
      x: x0 + contentW - qrSize,
      y: padY,
      magnification,
      modules: content.qrModules,
    };
  }
  const qrBottom = padY + qrSize;
  const narrowW = contentW - qrSize - (qr ? d(tuning.qrGapMm) : 0);
  const widthAt = (y: number): number => (y < qrBottom ? narrowW : contentW);

  let y = padY;
  const field = (
    metrics: FieldMetrics,
    opts: { maxLines: number; bold: boolean },
  ): ZplFieldLayout => ({
    x: x0,
    y,
    fontHeightDots: d(metrics.fontMm),
    widthDots: widthAt(y),
    maxLines: opts.maxLines,
    bold: opts.bold,
    charWidthRatio: tuning.charWidthRatio,
  });

  const product = field(tuning.product, {
    maxLines: tuning.product.maxLines,
    bold: true,
  });
  const productLines =
    content.productName === undefined
      ? tuning.product.maxLines
      : Math.min(
          tuning.product.maxLines,
          estimateLines(content.productName, product),
        );
  y += d(tuning.product.lineMm) * productLines;

  const lot = field(tuning.lot, { maxLines: 1, bold: true });
  y += d(tuning.lot.lineMm);

  const prep = field(tuning.prep, { maxLines: 1, bold: false });
  y += d(tuning.prep.lineMm);

  const consume = field(tuning.consume, { maxLines: 1, bold: true });
  y += d(tuning.consume.lineMm);

  const conservation = field(tuning.conservation, {
    maxLines: 1,
    bold: false,
  });
  y += d(tuning.conservation.lineMm);

  const handledExtra = field(tuning.handledExtra, {
    maxLines: 1,
    bold: false,
  });
  if (content.hasHandledExtra) {
    y += d(tuning.handledExtra.lineMm);
  }

  // Alérgenos: si hay línea HANDLED, va debajo; si no (caso ELABORATED, el
  // más común), sube a ocupar ese hueco — se resuelve aquí con `content`,
  // sin ambigüedad para quien consuma este layout.
  const allergens = field(tuning.allergens, {
    maxLines: tuning.allergens.maxLines,
    bold: true,
  });
  if (content.hasAllergens) {
    const allergenLines = content.allergens
      ? Math.min(
          tuning.allergens.maxLines,
          estimateLines(content.allergens, allergens),
        )
      : tuning.allergens.maxLines;
    allergens.maxLines = allergenLines;
    y += d(tuning.allergens.lineMm) * allergenLines;
  }

  // Tope inferior: el responsable nunca baja de aquí (pie de la etiqueta).
  const responsableMaxY = padY + contentH - d(tuning.responsable.heightMm);

  // Ingredientes: como mucho las líneas que caben hasta el pie (más en 60×40
  // que en 57×32); si se conoce el texto, solo las que necesita.
  const ingredientsFit = Math.max(
    0,
    Math.floor((responsableMaxY - y) / d(tuning.ingredients.lineMm)),
  );
  const ingredients = field(tuning.ingredients, {
    maxLines: ingredientsFit,
    bold: false,
  });
  let ingredientLines = ingredientsFit;
  if (content.ingredients !== undefined) {
    ingredientLines = content.ingredients
      ? Math.min(
          ingredientsFit,
          estimateLines(content.ingredients, ingredients),
        )
      : 0;
    ingredients.maxLines = ingredientLines;
  }

  // Responsable justo tras la última línea impresa (sin hueco hasta el pie).
  const responsableY =
    content.ingredients === undefined
      ? responsableMaxY
      : Math.min(
          responsableMaxY,
          y + ingredientLines * d(tuning.ingredients.lineMm),
        );
  const responsable: ZplFieldLayout = {
    x: x0,
    y: responsableY,
    fontHeightDots: d(tuning.responsable.fontMm),
    // Al subir puede quedar a la altura del QR: entonces no debe invadirlo.
    widthDots: widthAt(responsableY),
    maxLines: 1,
    bold: false,
    charWidthRatio: tuning.charWidthRatio,
  };

  return {
    widthDots,
    heightDots,
    dpi: spec.dpi,
    padDots: pad,
    padYDots: padY,
    product,
    lot,
    prep,
    consume,
    conservation,
    handledExtra,
    allergens,
    ingredients,
    responsable,
    qr,
  };
}
