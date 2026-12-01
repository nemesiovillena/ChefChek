/**
 * Conversión de lo recibido en un albarán a la unidad de la línea de pedido.
 *
 * El pedido pide en su unidad de línea ("ud", "kilo", o el formato de compra
 * en texto libre tipo "Caja 6und") y el albarán factura en la unidad real del
 * proveedor (kg, ud…). Comparar números planos genera discrepancias falsas
 * (20 ud pedidas vs 7,4 kg servidos). Este módulo convierte la cantidad y el
 * precio recibidos a la unidad del pedido:
 *
 * - Misma magnitud (kg↔g, L↔ml): factores de UNIT_ALIASES.
 * - Magnitudes cruzadas (ud↔kg/L): puente con el peso/volumen medio por
 *   unidad del artículo (Product.avgUnitWeight). Si aún no existe, se deriva
 *   del ratio de precios del propio cruce pedido/albarán y se devuelve para
 *   que la conciliación lo persista (aprendizaje "una sola vez").
 * - Unidad de pedido irreconocible (cajas, texto libre) y albarán en uds o
 *   sin unidad legible: lo resuelve el llamador. Muchos proveedores no
 *   imprimen unidad (el OCR guarda "ud" por defecto) y facturan por caja,
 *   así que la cantidad pedida (y, si empata, el precio) decide si el
 *   número son formatos o uds (isBilledPerFormat).
 *
 * Toda la aritmética normaliza primero a la base de la categoría (kg / l /
 * ud) y solo al final re-expresa en la unidad destino, para que los factores
 * no se inviertan con submúltiplos (g, ml).
 */

import { getUnitMeta } from "./product-costing.util";

/** kg (o L) por unidad fuera de los cuales un ratio de precios no es fiable. */
const MIN_WEIGHT_PER_UNIT = 0.005; // una aceituna
const MAX_WEIGHT_PER_UNIT = 25; // un bidón

export interface ReceptionConversionInput {
  /** Unidad de la línea de pedido (texto libre: "ud", "kilo", "Caja 6und"…). */
  orderUnit: string | null | undefined;
  /** Cantidad tal como viene en la línea del albarán. */
  receivedQuantity: number;
  /** Unidad de la línea del albarán, cruda del papel. */
  receivedUnit: string | null | undefined;
  /** Precio unitario del albarán: € por receivedUnit. */
  receivedUnitPrice: number;
  /** Precio esperado de la línea de pedido: € por orderUnit (o null). */
  expectedPrice: number | null;
  /** Unidades reales por unidad de pedido cuando esta no es "ud" (caja). */
  unitsPerFormat: number;
  /** Peso/volumen medio por unidad (base kg o L) ya aprendido en el artículo. */
  avgUnitWeight: number | null;
  /** Contenido del formato de compra en unidades de referencia (30 L/barril). */
  unitSize?: number | null;
}

export interface ReceptionConversionResult {
  /** Cantidad recibida expresada en la unidad de la línea de pedido. */
  quantity: number;
  /** Precio recibido: € por unidad de la línea de pedido (coherente con quantity). */
  price: number;
  /** Cantidad cruda del albarán cuando su unidad difiere de la del pedido. */
  sourceQuantity: number | null;
  /** Unidad cruda del albarán (p.ej. "kg"), junto a sourceQuantity. */
  sourceUnit: string | null;
  /** true si hizo falta cruzar magnitudes (ud↔kg/L) para convertir. */
  crossCategory: boolean;
  /**
   * Peso por unidad recién derivado de los precios (para persistir en el
   * artículo la primera vez); null si ya existía o no se pudo derivar.
   */
  learnedWeightPerUnit: number | null;
}

const canonicalOf = (meta: NonNullable<ReturnType<typeof getUnitMeta>>) =>
  meta.category === "peso" ? "kg" : meta.category === "volumen" ? "l" : "ud";

/**
 * Deriva el peso/volumen por unidad a partir de un precio por unidad y un
 * precio por magnitud base: €/ud ÷ €/kg = kg/ud. Descartado si no es plausible.
 */
export function deriveWeightPerUnit(
  pricePerUnit: number | null,
  pricePerBase: number | null,
): number | null {
  if (
    pricePerUnit === null ||
    pricePerUnit <= 0 ||
    pricePerBase === null ||
    pricePerBase <= 0
  ) {
    return null;
  }
  const wpu = pricePerUnit / pricePerBase;
  return wpu >= MIN_WEIGHT_PER_UNIT && wpu <= MAX_WEIGHT_PER_UNIT ? wpu : null;
}

/**
 * ¿El albarán factura por formato (caja) en vez de por ud suelta? Sin columna
 * de unidad en el papel hay que deducirlo. Señal principal: la cantidad
 * pendiente del pedido (2 cajas pedidas, el papel dice "2" → cajas; dice
 * "48" → uds). El precio solo desempata cuando ambas lecturas quedan igual de
 * lejos: no basta como señal principal porque hay artículos cuyo precio de
 * compra está guardado por ud aunque se pidan por caja. Sin pistas se
 * mantiene la suposición histórica: uds.
 */
export function isBilledPerFormat(input: {
  receivedQuantity: number;
  pendingQuantity: number;
  receivedUnitPrice: number;
  expectedPrice: number | null;
  unitsPerFormat: number;
}): boolean {
  const {
    receivedQuantity,
    pendingQuantity,
    receivedUnitPrice,
    expectedPrice,
    unitsPerFormat,
  } = input;
  if (unitsPerFormat <= 1 || receivedQuantity <= 0) {
    return false;
  }
  // Distancia en proporción: 0,083 frente a 2 está tan lejos como 48 frente a 2.
  const distance = (value: number, target: number) =>
    Math.abs(Math.log(value / target));

  if (pendingQuantity > 0) {
    const asFormats = distance(receivedQuantity, pendingQuantity);
    const asUnits = distance(
      receivedQuantity / unitsPerFormat,
      pendingQuantity,
    );
    if (Math.abs(asFormats - asUnits) > 1e-9) {
      return asFormats < asUnits;
    }
  }
  if (expectedPrice === null || expectedPrice <= 0 || receivedUnitPrice <= 0) {
    return false;
  }
  return (
    distance(receivedUnitPrice, expectedPrice) <
    distance(receivedUnitPrice, expectedPrice / unitsPerFormat)
  );
}

/**
 * Convierte una línea de albarán a la unidad de la línea de pedido.
 * Devuelve null cuando no hay forma segura de convertir (unidades
 * desconocidas sin precio de referencia): el llamador debe aplicar entonces
 * el comportamiento histórico (cantidad cruda ÷ unitsPerFormat).
 */
export function convertReceivedToOrderUnit(
  input: ReceptionConversionInput,
): ReceptionConversionResult | null {
  const {
    orderUnit,
    receivedQuantity,
    receivedUnit,
    receivedUnitPrice,
    expectedPrice,
    unitsPerFormat,
    avgUnitWeight,
    unitSize,
  } = input;

  const orderMeta = getUnitMeta(orderUnit);
  const recvMeta = getUnitMeta(receivedUnit);

  // Unidad del albarán desconocida: hoy ya se trata como ud del formato.
  if (!recvMeta) {
    return null;
  }

  // Magnitud recibida normalizada a la base de su categoría: kg / l / ud.
  const receivedBase = receivedQuantity * recvMeta.toBase;
  const pricePerBaseRecv = receivedUnitPrice / recvMeta.toBase; // € por kg/l/ud
  const differs =
    !orderMeta || canonicalOf(recvMeta) !== canonicalOf(orderMeta);
  const source = differs
    ? { sourceQuantity: receivedQuantity, sourceUnit: receivedUnit || null }
    : { sourceQuantity: null, sourceUnit: null };

  // Misma magnitud: factor directo (kg↔g, L↔ml, ud↔ud).
  // 1 unidad de pedido = orderMeta.toBase bases = toBase/recv.toBase unidades de albarán.
  if (orderMeta && orderMeta.category === recvMeta.category) {
    return {
      quantity: receivedBase / orderMeta.toBase,
      price: receivedUnitPrice * (orderMeta.toBase / recvMeta.toBase),
      ...source,
      crossCategory: false,
      learnedWeightPerUnit: null,
    };
  }

  // Cruzado ud↔peso/volumen: se necesita el puente kg (o L) por unidad.
  const orderIsUnit = orderMeta?.category === "unidad";
  const recvIsUnit = recvMeta.category === "unidad";
  // Pedido en formato y albarán en uds: no hay magnitud que cruzar, y "ud"
  // puede ser el valor por defecto de un papel que factura por caja. Lo
  // decide el llamador con isBilledPerFormat.
  if (!orderMeta && recvIsUnit) {
    return null;
  }
  if (orderMeta && !orderIsUnit && !recvIsUnit) {
    return null; // peso↔volumen: no convertible
  }

  let learned: number | null = null;
  let wpu = avgUnitWeight ?? 0;
  // Artículo con varios kg/L por formato pedido en kg/L: el precio esperado
  // es el del formato (barril), no el de 1 kg/L, así que dividir precios no
  // da un peso sino el descuento.
  if (wpu <= 0 && recvIsUnit && (unitSize ?? 1) > 1) {
    return null;
  }
  if (wpu <= 0) {
    // €/ud y €/kg de ambos lados del cruce, según quién factura en uds.
    const pricePerUnit = orderIsUnit
      ? expectedPrice // pedido en uds: expectedPrice ya es €/ud
      : expectedPrice !== null && orderMeta === null
        ? expectedPrice / Math.max(unitsPerFormat, 1) // caja: €/formato → €/ud
        : receivedUnitPrice; // albarán en uds: €/ud directo
    const pricePerBase = orderIsUnit
      ? pricePerBaseRecv // albarán factura €/kg (o €/L)
      : expectedPrice !== null && orderMeta !== null
        ? expectedPrice / orderMeta.toBase // pedido en g: €/g → €/kg
        : null;
    learned = deriveWeightPerUnit(pricePerUnit, pricePerBase);
    wpu = learned ?? 0;
  }
  if (wpu <= 0) {
    return null; // sin puente fiable → comportamiento histórico
  }

  // Pedido en uds, albarán en kg/L: 7,4 kg ÷ 0,37 kg/ud = 20 ud.
  if (orderIsUnit) {
    return {
      quantity: receivedBase / wpu,
      price: pricePerBaseRecv * wpu, // €/kg × kg/ud = €/ud
      ...source,
      crossCategory: true,
      learnedWeightPerUnit: learned,
    };
  }

  // Pedido en formato (caja) y albarán a peso/volumen: kg → uds → formatos.
  if (!orderMeta) {
    const upf = Math.max(unitsPerFormat, 1);
    return {
      quantity: receivedBase / wpu / upf,
      price: pricePerBaseRecv * wpu * upf, // €/ud × ud/formato
      ...source,
      crossCategory: true,
      learnedWeightPerUnit: learned,
    };
  }

  // Pedido en kg/L, albarán en uds: 20 ud × 0,37 kg/ud = 7,4 kg.
  return {
    quantity: (receivedBase * wpu) / orderMeta.toBase,
    price: receivedUnitPrice / wpu / orderMeta.toBase, // €/ud ÷ kg/ud = €/kg
    ...source,
    crossCategory: true,
    learnedWeightPerUnit: learned,
  };
}
