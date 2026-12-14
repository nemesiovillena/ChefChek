import type { Albaran, AlbaranLine } from '@/lib/api-albaran';
import { resolveAlbaranLineCost } from '@/lib/albaran-line-cost';
import { referencePriceChanged } from '@/hooks/use-products';

/**
 * Cambio de precio (subida o bajada) a partir del cual confirmar pide una
 * segunda mirada: un salto así suele ser una lectura mala de la foto o un
 * cambio de formato.
 */
export const BIG_PRICE_CHANGE_PERCENT = 20;

export interface PriceChange {
  name: string;
  previous: number;
  next: number;
  /** Variación en %, con signo. */
  percent: number;
}

export interface AlbaranConfirmSummary {
  /** Líneas confirmadas: son las que entran en stock y actualizan precios. */
  stockLines: number;
  priceChanges: PriceChange[];
  /** Cambios, en cualquier sentido, por encima de BIG_PRICE_CHANGE_PERCENT. */
  bigChanges: PriceChange[];
  /** Líneas sin artículo: al confirmar se crea uno nuevo por cada una. */
  newProducts: string[];
  /** Hay algo que merece la ventana de confirmación. */
  needsReview: boolean;
}

/**
 * Lo que va a pasar al confirmar el albarán, con la misma cuenta de precio que
 * la columna «Variación» de las líneas (precio efectivo frente al de la ficha).
 */
export function buildAlbaranConfirmSummary(albaran: Albaran, lines: AlbaranLine[]): AlbaranConfirmSummary {
  const confirmed = lines.filter((l) => l.lineStatus === 'CONFIRMADO');
  const priceChanges: PriceChange[] = [];
  const newProducts: string[] = [];

  for (const line of confirmed) {
    if (!line.matchedProduct) {
      newProducts.push(line.description);
      continue;
    }
    const previous = line.matchedProduct.purchasePrice;
    const next = resolveAlbaranLineCost({
      applyDiscountToCost: !!albaran.applyDiscountToCost,
      quantity: Number(line.quantity),
      unitPrice: line.unitPrice,
      totalPrice: line.totalPrice,
      discountPercentage: line.matchedProduct.discountPercentage,
    });
    // Regalo o abono: no cambia el precio. Sin precio previo no hay variación.
    if (next <= 0 || !previous || previous <= 0) continue;
    if (!referencePriceChanged(previous, next)) continue;
    priceChanges.push({
      name: line.matchedProduct.name,
      previous,
      next,
      percent: ((next - previous) / previous) * 100,
    });
  }

  // Las subidas más grandes primero: son las que hay que ver.
  priceChanges.sort((a, b) => b.percent - a.percent);
  const bigChanges = priceChanges.filter((c) => Math.abs(c.percent) > BIG_PRICE_CHANGE_PERCENT);

  return {
    stockLines: confirmed.length,
    priceChanges,
    bigChanges,
    newProducts,
    needsReview: bigChanges.length > 0 || newProducts.length > 0,
  };
}
