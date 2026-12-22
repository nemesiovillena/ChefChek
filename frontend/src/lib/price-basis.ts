/**
 * A qué corresponde el precio que se escribe: 1 kilo/litro ('unit'), una pieza
 * de las que lleva el formato, como 1 bote de la caja de 6 ('piece'), o el
 * formato entero ('format'). Siempre se guarda el del formato entero.
 */
export type PriceBasis = 'unit' | 'piece' | 'format';

export function toFormatPrice(
  price: number,
  basis: PriceBasis,
  unitsPerFormat: number,
  referenceUnitSize: number,
): number {
  if (basis === 'format') return price;
  const factor = basis === 'piece' ? unitsPerFormat : unitsPerFormat * referenceUnitSize;
  // Quita el ruido de coma flotante (5,57 × 4 = 22,280000000000001).
  return Math.round(price * factor * 10000) / 10000;
}
