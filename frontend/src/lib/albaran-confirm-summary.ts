import type { Albaran, AlbaranLine } from '@/lib/api-albaran';
import { linePriceChange } from '@/lib/albaran-line-price-change';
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
  /** La cantidad ya entró al recibir la mercancía: confirmar solo pone precios. */
  alreadyInStock: boolean;
  /** Líneas recibidas que esperan a tener artículo o a aclarar qué es «1 ud». */
  notInStock: number;
  /** Líneas confirmadas: son las que actualizan precios. */
  stockLines: number;
  /** Cuántas líneas entran en cada almacén, el que más primero. */
  destinations: { name: string; lines: number }[];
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
 * la columna «Variación» de las líneas (precio por formato frente al de la ficha).
 */
export function buildAlbaranConfirmSummary(albaran: Albaran, lines: AlbaranLine[]): AlbaranConfirmSummary {
  const confirmed = lines.filter((l) => l.lineStatus === 'CONFIRMADO');
  const priceChanges: PriceChange[] = [];
  const newProducts: string[] = [];
  const byWarehouse = new Map<string, number>();

  for (const line of confirmed) {
    if (line.destination) {
      const { warehouseName } = line.destination;
      byWarehouse.set(warehouseName, (byWarehouse.get(warehouseName) ?? 0) + 1);
    }
    if (!line.matchedProduct) {
      newProducts.push(line.description);
      continue;
    }
    // Regalo o abono: no cambia el precio. Sin precio previo no hay variación.
    const change = linePriceChange(albaran, line);
    if (!change || !change.previous || change.previous <= 0) continue;
    const { previous, next } = change;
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

  const alreadyInStock = !!albaran.receivedAt;
  return {
    alreadyInStock,
    notInStock: alreadyInStock
      ? lines.filter(
          (l) => l.lineStatus !== 'RECHAZADO' && (!l.matchedProduct || (l.pricePreview?.needsBasis && !l.unitBasis)),
        ).length
      : 0,
    stockLines: confirmed.length,
    destinations: [...byWarehouse].map(([name, count]) => ({ name, lines: count })).sort((a, b) => b.lines - a.lines),
    priceChanges,
    bigChanges,
    newProducts,
    needsReview: bigChanges.length > 0 || newProducts.length > 0,
  };
}
