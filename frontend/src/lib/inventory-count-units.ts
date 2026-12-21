import { formatQuantity } from '@/lib/utils';

/**
 * Textos de cantidades del recuento de inventario: la unidad siempre escrita
 * entera y en plural cuando toca, y el formato de compra con su nombre
 * («Cajas», «Sacos»), para que no se confunda contar cajas con unidades.
 */

interface UnitWords {
  singular: string;
  plural: string;
  /** Concuerda «suelto/suelta». */
  feminine: boolean;
}

const KNOWN_UNITS: Record<string, UnitWords> = {
  kilo: { singular: 'kilo', plural: 'kilos', feminine: false },
  kg: { singular: 'kilo', plural: 'kilos', feminine: false },
  gr: { singular: 'gramo', plural: 'gramos', feminine: false },
  g: { singular: 'gramo', plural: 'gramos', feminine: false },
  litro: { singular: 'litro', plural: 'litros', feminine: false },
  l: { singular: 'litro', plural: 'litros', feminine: false },
  unidad: { singular: 'unidad', plural: 'unidades', feminine: true },
  ud: { singular: 'unidad', plural: 'unidades', feminine: true },
  und: { singular: 'unidad', plural: 'unidades', feminine: true },
  u: { singular: 'unidad', plural: 'unidades', feminine: true },
};

export function unitWords(unit: string): UnitWords {
  const key = unit.trim().toLowerCase().replace(/\.$/, '');
  return KNOWN_UNITS[key] ?? { singular: unit || 'unidad', plural: unit || 'unidades', feminine: true };
}

/** «1 kilo», «2,5 kilos», «3 unidades». */
export function quantityText(n: number, unit: string) {
  const w = unitWords(unit);
  return `${formatQuantity(n)} ${n === 1 ? w.singular : w.plural}`;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Plural español de una palabra: vocal + s, consonante + es. */
const pluralWord = (word: string) => (/[aeiouáéíóú]$/i.test(word) ? `${word}s` : `${word}es`);

/** Nombre del formato en singular, de su primera palabra: «Caja 24 u» → «caja». */
function formatSingular(purchaseFormat: string) {
  const first = purchaseFormat.trim().split(/\s+/)[0] ?? '';
  return !first || /\d/.test(first) ? 'caja' : first.toLowerCase();
}

/** Nombre del formato en plural: «Caja 24 u» → «Cajas», «Saco 25 kg» → «Sacos». */
export function formatPlural(purchaseFormat: string) {
  return capitalize(pluralWord(formatSingular(purchaseFormat)));
}

/** Etiqueta del campo de cajas: «Cajas (de 24 unidades)». */
export function boxesLabel(purchaseFormat: string, formatSize: number, unit: string) {
  return `${formatPlural(purchaseFormat)} (de ${quantityText(formatSize, unit)})`;
}

/** Etiqueta del campo de sueltas: «Kilos sueltos», «Unidades sueltas». */
export function looseLabel(unit: string, withBoxes: boolean) {
  const w = unitWords(unit);
  if (!withBoxes) return capitalize(w.plural);
  return `${capitalize(w.plural)} ${w.feminine ? 'sueltas' : 'sueltos'}`;
}

/** «2 cajas + 5 unidades» si se contó en cajas; si no, solo el total. */
export function entryBreakdown(
  e: { boxes: number | null; loose: number | null; quantity: number },
  unit: string,
  purchaseFormat: string,
) {
  if (!e.boxes) return quantityText(e.quantity, unit);
  const name = e.boxes === 1 ? formatSingular(purchaseFormat) : formatPlural(purchaseFormat).toLowerCase();
  const boxes = `${formatQuantity(e.boxes)} ${name}`;
  return e.loose ? `${boxes} + ${quantityText(e.loose, unit)}` : boxes;
}

export type UnitMixup = 'boxes-as-units' | 'units-as-boxes';

const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.15 * b, 0.0001);

/**
 * Detecta la confusión más típica al contar: escribir cajas en el campo de
 * sueltas, o sueltas en el de cajas. Solo avisa cuando lo escrito no cuadra
 * con lo que figura y sí cuadraría tomado en la otra unidad.
 *
 * @param already   lo que ya contaron otros de este artículo (unidad de referencia)
 * @param system    lo que figura en el sistema (unidad de referencia)
 */
export function detectUnitMixup(input: {
  boxes: number | null;
  loose: number | null;
  formatSize: number;
  already: number;
  system: number;
}): UnitMixup | null {
  const { boxes, loose, formatSize: f, already, system } = input;
  if (system <= 0 || f <= 1) return null;
  if (boxes === null && loose !== null && loose > 0) {
    const asTyped = already + loose;
    const asBoxes = already + loose * f;
    if (!near(asTyped, system) && near(asBoxes, system)) return 'boxes-as-units';
  }
  if (loose === null && boxes !== null && boxes > 0) {
    const asTyped = already + boxes * f;
    const asUnits = already + boxes;
    if (!near(asTyped, system) && near(asUnits, system)) return 'units-as-boxes';
  }
  return null;
}
