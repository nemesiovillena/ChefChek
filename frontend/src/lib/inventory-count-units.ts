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

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** Peso limpio → cantidad comprada: 6 kilos con un 5 % de merma son 6,3158. */
export function cleanToRaw(net: number, wastePercentage: number) {
  const hasWaste = wastePercentage > 0 && wastePercentage < 100;
  return round4(hasWaste ? net / (1 - wastePercentage / 100) : net);
}

/**
 * Piezas ya porcionadas → unidad de referencia, para enseñar el total antes de
 * apuntarlo. El peso es limpio: en lo sucio se suma la merma, porque ese stock
 * va en cantidad comprada. El valor que se guarda lo calcula el backend igual.
 */
export function piecesToReference(
  pieces: number,
  pieceWeight: number,
  unit: string,
  wastePercentage: number,
  clean: boolean,
) {
  const small = ['g', 'gr', 'gramo', 'gramos', 'ml'].includes(unit.trim().toLowerCase());
  const net = pieces * pieceWeight * (small ? 1 : 0.001);
  return clean ? round4(net) : cleanToRaw(net, wastePercentage);
}

/** «2 cajas + 5 unidades», «6 kilos limpios»; si solo hay sueltas, el total. */
export function entryBreakdown(
  e: { boxes: number | null; loose: number | null; looseClean: boolean; pieces: number | null; quantity: number },
  unit: string,
  purchaseFormat: string,
) {
  if (!e.boxes && !e.pieces && !e.looseClean) return quantityText(e.quantity, unit);
  const parts: string[] = [];
  if (e.boxes) {
    const name = e.boxes === 1 ? formatSingular(purchaseFormat) : formatPlural(purchaseFormat).toLowerCase();
    parts.push(`${formatQuantity(e.boxes)} ${name}`);
  }
  if (e.pieces) parts.push(`${formatQuantity(e.pieces)} ${e.pieces === 1 ? 'pieza' : 'piezas'}`);
  if (e.loose) {
    const clean = e.looseClean ? (e.loose === 1 ? ' limpio' : ' limpios') : '';
    parts.push(quantityText(e.loose, unit) + clean);
  }
  return parts.join(' + ') || quantityText(e.quantity, unit);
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

/** Texto del campo → número; null si está vacío, undefined si no es válido. */
export const parseQty = (raw: string) => {
  const t = raw.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/** «12 raciones» de un plato elaborado. */
export const portionsText = (n: number) => `${formatQuantity(n)} ${n === 1 ? 'ración' : 'raciones'}`;

/** Lo que escribió quien contó un elaborado: «12 raciones + 4,5 kilos». */
export const recipeEntryText = (e: { portions: number | null; kilos: number | null }) =>
  [
    e.portions !== null ? portionsText(e.portions) : null,
    e.kilos !== null ? `${formatQuantity(e.kilos)} ${e.kilos === 1 ? 'kilo' : 'kilos'}` : null,
  ]
    .filter(Boolean)
    .join(' + ');
