/** DPI por defecto de la Zebra ZD220D (203 dpi ≈ 8 dots/mm). */
export const DEFAULT_ZPL_DPI = 203;

/** Margen de seguridad (mm) dentro del área imprimible de la etiqueta térmica. */
export const ZPL_PADDING_MM = 2.5;

/**
 * Márgenes de la etiqueta compacta (57×32): con 2,5 mm el nombre y la última
 * línea quedaban pegados al borde, así que se da algo más de aire, sobre todo
 * arriba y abajo.
 */
export const ZPL_COMPACT_PADDING_X_MM = 3;
export const ZPL_COMPACT_PADDING_Y_MM = 3.5;

/** dots por mm para un DPI dado (203 dpi ⇒ ~8 dots/mm). */
export const dotsPerMm = (dpi: number): number => dpi / 25.4;

/** Milímetros → dots enteros, redondeando (posiciones/tamaños ZPL son enteros). */
export const toDots = (valueMm: number, dpi: number): number =>
  Math.round(valueMm * dotsPerMm(dpi));

/**
 * Umbral de alto (mm) por debajo del cual la etiqueta es "compacta": sin QR
 * (el hueco se dedica a los ingredientes) y con tipografía más apretada.
 * 60×40 → estándar (con QR); 57×32 → compacta. Se deriva de la geometría, no
 * del id del perfil, porque Ajustes admite medidas libres.
 */
export const ZPL_COMPACT_MAX_HEIGHT_MM = 36;

/** Especificación resuelta de una etiqueta térmica Zebra que consume `FoodLabelZplService`. */
export interface ZplLabelSpec {
  widthMm: number;
  heightMm: number;
  /** DPI de la impresora (configurable por perfil en Ajustes; 203 por defecto). */
  dpi: number;
  /** Margen izquierdo y derecho (mm). */
  paddingMm: number;
  /** Margen superior e inferior (mm). */
  paddingYMm: number;
  /** Etiqueta baja: sin QR y tipografía compacta (ver `ZPL_COMPACT_MAX_HEIGHT_MM`). */
  compact: boolean;
}

export function zplSpec(
  widthMm: number,
  heightMm: number,
  dpi: number = DEFAULT_ZPL_DPI,
): ZplLabelSpec {
  const compact = heightMm < ZPL_COMPACT_MAX_HEIGHT_MM;
  return {
    widthMm,
    heightMm,
    dpi,
    paddingMm: compact ? ZPL_COMPACT_PADDING_X_MM : ZPL_PADDING_MM,
    paddingYMm: compact ? ZPL_COMPACT_PADDING_Y_MM : ZPL_PADDING_MM,
    compact,
  };
}
