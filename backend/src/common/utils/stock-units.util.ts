import { getUnitMeta } from "./product-costing.util";

/**
 * El stock de un artículo se guarda siempre en su UNIDAD DE REFERENCIA (la de
 * las recetas: kg, L o ud). Lo que llega en otra unidad se convierte aquí:
 *  - kg/g/L/ml → factor de magnitud (500 g → 0,5 kg).
 *  - Formato de compra («bolsa», «caja», o «unidad» = un formato) → × tamaño
 *    del formato (unitsPerFormat × referenceUnitSize): 4 bolsas de 0,5 kg = 2 kg.
 *  - «unidad» en un artículo cuyo formato lleva varias (caja de 24): el precio
 *    de la línea dice si era una caja o una lata suelta.
 *  - Peso en un artículo que va por unidades → peso medio por unidad.
 * Cuando no hay forma segura de saberlo se aplica la regla más probable y se
 * marca `certain: false`, para revisarlo; nunca se inventa un factor.
 */
export interface StockUnitProduct {
  referenceUnit: string | null;
  purchaseFormat?: string | null;
  unitSize?: number | null;
  unitsPerFormat?: number | null;
  referenceUnitSize?: number | null;
  avgUnitWeight?: number | null;
  purchasePrice?: number | null;
}

export type StockUnitRule =
  | "measure"
  | "format"
  | "single-unit"
  | "unit-weight"
  | "unconverted";

export interface ReferenceQuantity {
  quantity: number;
  certain: boolean;
  rule: StockUnitRule;
  /**
   * «ud» de un formato que lleva varias (caja 3 × 5 L) cuyo precio no se
   * parece ni al de la caja ni al de la garrafa: hay que preguntar qué es.
   */
  needsBasis?: boolean;
}

/** Qué es una «ud» de la línea cuando lo ha dicho el usuario. */
export type LineUnitBasisChoice = "FORMAT" | "SINGLE";

/** Tolerancia al comparar el precio de la línea con el de la ficha (±35 %). */
const PRICE_MATCH_LOG_TOLERANCE = Math.log(1.35);

const positive = (n: number | null | undefined, fallback: number) =>
  n !== null && n !== undefined && n > 0 ? n : fallback;

/** Redondeo a 4 decimales para no arrastrar 0,30000000000000004. */
const round4 = (n: number) => Math.round(n * 10000) / 10000;

/**
 * ¿El precio de la línea es el de un formato entero o el de una unidad suelta?
 * null si no hay precios o no se parece a ninguno de los dos.
 */
function priceBasis(
  product: StockUnitProduct,
  unitsPerFormat: number,
  unitPrice: number | null | undefined,
): "format" | "single" | null {
  const price = Math.abs(Number(unitPrice ?? 0));
  const formatPrice = Number(product.purchasePrice ?? 0);
  if (!(price > 0) || !(formatPrice > 0)) {
    return null;
  }
  const toFormat = Math.abs(Math.log(price / formatPrice));
  const toSingle = Math.abs(Math.log(price / (formatPrice / unitsPerFormat)));
  const best = Math.min(toFormat, toSingle);
  if (best > PRICE_MATCH_LOG_TOLERANCE) {
    return null;
  }
  return toFormat <= toSingle ? "format" : "single";
}

/** «caja» encaja con el formato «Caja 6 und»; «bolsa» con «Bolsa». */
function matchesPurchaseFormat(unit: string, purchaseFormat?: string | null) {
  const u = unit.trim().toLowerCase();
  const f = (purchaseFormat ?? "").trim().toLowerCase();
  return u.length > 0 && f.length > 0 && (f === u || f.startsWith(`${u} `));
}

export function toReferenceQuantity(
  product: StockUnitProduct,
  quantity: number,
  unit: string | null | undefined,
  unitPrice?: number | null,
  basis?: LineUnitBasisChoice | null,
): ReferenceQuantity {
  const ref = getUnitMeta(product.referenceUnit);
  const line = getUnitMeta(unit);
  const unitsPerFormat = positive(product.unitsPerFormat, 1);
  const perUnit = positive(product.referenceUnitSize, 1);
  const formatSize = positive(product.unitSize, unitsPerFormat * perUnit);
  const result = (
    factor: number,
    certain: boolean,
    rule: StockUnitRule,
  ): ReferenceQuantity => ({
    quantity: round4(quantity * factor),
    certain,
    rule,
  });

  // kg↔g, L↔ml…: conversión exacta.
  if (
    ref &&
    line &&
    line.category === ref.category &&
    ref.category !== "unidad"
  ) {
    return result(line.toBase / ref.toBase, true, "measure");
  }

  // «unidad» (o un formato por su nombre: «bolsa», «caja»): un formato, o una
  // unidad suelta de un formato que lleva varias.
  const isUnitWord = line?.category === "unidad";
  if (isUnitWord || (!line && (unit ?? "").trim() !== "")) {
    if (!isUnitWord && !matchesPurchaseFormat(unit!, product.purchaseFormat)) {
      // Unidad desconocida («manojo», «25»): lo más probable es un formato.
      return result(formatSize, false, "format");
    }
    if (unitsPerFormat <= 1) {
      return result(formatSize, true, "format");
    }
    if (basis === "SINGLE") {
      return result(perUnit, true, "single-unit");
    }
    if (basis === "FORMAT") {
      return result(formatSize, true, "format");
    }
    const byPrice = priceBasis(product, unitsPerFormat, unitPrice);
    if (byPrice === "single") {
      return result(perUnit, true, "single-unit");
    }
    if (byPrice === "format") {
      return result(formatSize, true, "format");
    }
    return { ...result(formatSize, false, "format"), needsBasis: true };
  }

  // Peso o volumen en un artículo que va por unidades: peso medio por unidad.
  if (ref?.category === "unidad" && line) {
    const avg = Number(product.avgUnitWeight ?? 0);
    if (avg > 0) {
      return result(line.toBase / avg, true, "unit-weight");
    }
  }

  // Peso frente a volumen, sin unidad o sin peso medio: se deja como llega.
  return result(1, false, "unconverted");
}

/**
 * Precio de compra de la ficha (€ por FORMATO entero) a partir de una línea de
 * albarán facturada en cualquier unidad: el jet de caja 3 × 5 L facturado a
 * 2,30 €/l son 34,50 €/caja; la garrafa de Ruiz a 8,08 €/ud, 24,24 €/caja.
 * Misma conversión que el stock: coste de la línea ÷ cantidad en unidad de
 * referencia × tamaño del formato.
 *
 * `unitCost` es el coste efectivo por unidad de la línea (neto si aplica el
 * descuento): es lo que se guarda, así que también es lo que se compara con el
 * precio de la ficha para saber si una «ud» es la caja o la garrafa (una caja
 * de cerveza a 32,75 € de tarifa con un 33 % de descuento es la caja de 21,94 €).
 * Si las unidades no se pueden convertir (litros en un artículo de kilo) el
 * precio de la línea se toma como el del formato, como siempre.
 *
 * Cantidad y precio en unidades distintas («530 g × 220», precio por kilo):
 * cantidad × precio no cuadra con el importe del papel (`lineTotal`) por un
 * factor de 5 o más. Entonces el precio ya va por unidad de referencia.
 */
export function toFormatPrice(
  product: StockUnitProduct,
  quantity: number,
  unit: string | null | undefined,
  unitPrice: number | null | undefined,
  unitCost: number,
  basis?: LineUnitBasisChoice | null,
  lineTotal?: number | null,
): { price: number; certain: boolean; needsBasis: boolean } {
  const qty = quantity !== 0 && Number.isFinite(quantity) ? quantity : 1;
  const ref = toReferenceQuantity(product, qty, unit, unitCost, basis);
  const needsBasis = !!ref.needsBasis;
  if (ref.rule === "unconverted" || ref.quantity === 0) {
    return { price: unitCost, certain: false, needsBasis };
  }
  const unitsPerFormat = positive(product.unitsPerFormat, 1);
  const formatSize = positive(
    product.unitSize,
    unitsPerFormat * positive(product.referenceUnitSize, 1),
  );
  if (
    ref.rule === "measure" &&
    quantityAndPriceDisagree(qty, Number(unitPrice ?? unitCost), lineTotal)
  ) {
    return {
      price: round4(unitCost * formatSize),
      certain: false,
      needsBasis,
    };
  }
  const perReference = (unitCost * qty) / ref.quantity;
  return {
    price: round4(perReference * formatSize),
    certain: ref.certain,
    needsBasis,
  };
}

/** Factor a partir del cual cantidad × precio y el importe no son la misma cuenta. */
const UNIT_MISMATCH_FACTOR = 5;

function quantityAndPriceDisagree(
  quantity: number,
  unitPrice: number,
  lineTotal: number | null | undefined,
): boolean {
  const total = Math.abs(Number(lineTotal ?? 0));
  const gross = Math.abs(quantity * unitPrice);
  if (!(total > 0) || !(gross > 0)) {
    return false;
  }
  const ratio = gross / total;
  return ratio >= UNIT_MISMATCH_FACTOR || ratio <= 1 / UNIT_MISMATCH_FACTOR;
}

/**
 * `originalUnit` de los movimientos que nacen en la unidad del stock (recuentos
 * y traspasos): no vienen de un documento, así que no hay nada que convertir.
 */
export const ALREADY_IN_STOCK_UNIT = "unidad del stock";

/** Campos del artículo que necesita la conversión (para `select`). */
export const STOCK_UNIT_PRODUCT_FIELDS = {
  referenceUnit: true,
  purchaseFormat: true,
  unitSize: true,
  unitsPerFormat: true,
  referenceUnitSize: true,
  avgUnitWeight: true,
  purchasePrice: true,
} as const;

/**
 * Cantidad para `stocks` y datos del movimiento a partir de lo que dice el
 * documento (albarán, devolución, corrección): convertida a la unidad de
 * referencia y con el original guardado para poder revisarlo.
 */
export function toStockEntry(
  product: StockUnitProduct,
  quantity: number,
  unit: string | null | undefined,
  unitPrice?: number | null,
  referenceUnitLabel?: string,
  basis?: LineUnitBasisChoice | null,
) {
  const ref = toReferenceQuantity(product, quantity, unit, unitPrice, basis);
  return {
    quantity: ref.quantity,
    movement: {
      quantity: ref.quantity,
      unit: referenceUnitLabel ?? product.referenceUnit ?? "",
      originalQuantity: quantity,
      originalUnit: unit ?? null,
      unitUncertain: !ref.certain,
    },
  };
}
