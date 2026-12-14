'use client';

import { TrendingUp, TrendingDown } from 'lucide-react';
import { cn, formatEuro, formatPercent } from '@/lib/utils';
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { ProductPriceHistoryChart } from './product-price-history-chart';
import { ProductPriceHistoryTable } from './product-price-history-table';
import { normalizePrice, referencePriceChanged } from '@/hooks/use-products';

export interface LatestPriceChange {
  previousPrice: number;
  newPrice: number;
  recordedAt: string;
  previousUnitSize?: number | null;
  newUnitSize?: number | null;
}

interface ProductPriceTrendBadgeProps {
  /** Precio de compra actual (el que se muestra en la celda junto al badge). */
  current: number;
  /** unitSize vigente del producto (para normalizar `current` a €/kg). */
  currentUnitSize?: number | null;
  /** Descuento fijo del proveedor (0-100), igual que en el listado/coste. */
  discountPercentage?: number | null;
  /** Delta del último cambio con traza, sourceado de ProductPriceHistory. */
  latestPriceChange: LatestPriceChange | null;
  productId: string;
  productName: string;
  supplierId?: string;
  /** Unidad de referencia del producto (kg/litro/ud) para el histórico. */
  referenceUnit?: string;
}

/**
 * Insignia de tendencia del último cambio de precio de compra de un artículo.
 * Se sourcea desde el historial (latestPriceChange), NO desde la columna plana
 * previousPurchasePrice (que deriva respecto al historial). Convención de color
 * del proyecto: rojo = subida, verde = bajada. Al hacer click abre un modal con
 * la evolución (gráfico) y la tabla del historial completo.
 *
 * Devuelve null (sin render, sin click) cuando no hay cambio que mostrar: sin
 * historial, sin precio previo válido o sin variación.
 */
export function ProductPriceTrendBadge({
  current,
  currentUnitSize,
  discountPercentage,
  latestPriceChange,
  productId,
  productName,
  supplierId,
  referenceUnit,
}: ProductPriceTrendBadgeProps) {
  if (!latestPriceChange) return null;

  // Normalizado a €/kg cuando hay snapshot de unitSize en ambos extremos
  // (entradas nuevas); fallback a precio crudo idéntico al de antes para
  // filas legacy sin unitSize histórico. Descuento fijo aplicado a ambos
  // lados por igual (no cambia el % mostrado, pero deja el € de referencia
  // consistente con el listado de artículos).
  const canNormalize =
    latestPriceChange.previousUnitSize != null && currentUnitSize != null;
  const previous = canNormalize
    ? normalizePrice(
        latestPriceChange.previousPrice,
        latestPriceChange.previousUnitSize,
        discountPercentage,
      )
    : latestPriceChange.previousPrice;
  const currentValue = canNormalize
    ? normalizePrice(current, currentUnitSize, discountPercentage)
    : current;
  if (!previous || previous <= 0) return null;

  const change = currentValue - previous;
  // Normalizado: tolerancia de redondeo (evita badges "+0.0%" por ruido de
  // división); crudo (fila legacy): comportamiento exacto de siempre.
  const isNoChange = canNormalize
    ? !referencePriceChanged(previous, currentValue)
    : change === 0;
  if (isNoChange) return null;

  const pct = (change / previous) * 100;
  const isUp = change > 0;
  const dateLabel = new Date(latestPriceChange.recordedAt).toLocaleDateString(
    'es-ES',
    { day: '2-digit', month: 'short', year: 'numeric' },
  );

  return (
    <Dialog>
      <DialogTrigger
        type="button"
        title={`${canNormalize ? 'Precio ref. anterior' : 'Precio anterior'}: ${formatEuro(previous)} (${dateLabel}). Clic para ver el historial`}
        className={cn(
          'inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap cursor-pointer transition-opacity hover:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          isUp ? 'bg-error/10 text-error' : 'bg-success/10 text-success',
        )}
      >
        {isUp ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
        {formatPercent(pct, 1, true)}
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Historial de precios de {productName}</DialogTitle>
          <DialogDescription>
            Evolución del precio de compra y cambios registrados.
          </DialogDescription>
        </DialogHeader>
        <ProductPriceHistoryChart
          productId={productId}
          supplierId={supplierId}
          discountPercentage={discountPercentage}
          referenceUnit={referenceUnit}
        />
        <ProductPriceHistoryTable
          productId={productId}
          supplierId={supplierId}
          discountPercentage={discountPercentage}
          referenceUnit={referenceUnit}
        />
      </DialogContent>
    </Dialog>
  );
}
