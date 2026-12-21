import type { Albaran, AlbaranLine } from '@/lib/api-albaran';
import { resolveAlbaranLineCost } from '@/lib/albaran-line-cost';

/**
 * Precio que dejaría la línea en la ficha frente al de ahora, los dos en €
 * por formato. Con la vista previa del backend la línea ya va convertida
 * (2,30 €/l en una caja de 15 l son 34,50 €): comparar el precio crudo de la
 * línea con el de la caja daba bajadas falsas del 93 %. Sin vista previa
 * (otras pantallas) se compara como antes.
 * null si no hay artículo, o si es regalo o abono (no cambia el precio).
 */
export function linePriceChange(
  albaran: Pick<Albaran, 'applyDiscountToCost'>,
  line: AlbaranLine,
): { previous: number | null; next: number } | null {
  if (!line.matchedProduct) return null;
  const preview = line.pricePreview;
  if (preview) {
    if (preview.formatPrice === null || preview.formatPrice <= 0) return null;
    return { previous: preview.currentPrice, next: preview.formatPrice };
  }
  const next = resolveAlbaranLineCost({
    applyDiscountToCost: !!albaran.applyDiscountToCost,
    quantity: Number(line.quantity),
    unitPrice: line.unitPrice,
    totalPrice: line.totalPrice,
    discountPercentage: line.matchedProduct.discountPercentage,
  });
  if (next <= 0) return null;
  return { previous: line.matchedProduct.purchasePrice, next };
}
