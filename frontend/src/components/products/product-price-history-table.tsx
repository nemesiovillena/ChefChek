'use client';

import { useProductPriceHistory } from '@/hooks/use-product-price-history';
import { normalizePrice, referencePriceChanged, formatRefPrice } from '@/hooks/use-products';
import { Loader2, TrendingUp, TrendingDown, Minus, FileText } from 'lucide-react';
import { albaranLabel } from '@/lib/albaran-display-number';

interface ProductPriceHistoryTableProps {
  productId: string;
  supplierId?: string;
  discountPercentage?: number | null;
  /** Unidad de referencia del producto (kg/litro/ud) para etiquetar el precio ref. */
  referenceUnit?: string;
}

/**
 * Tabla de historial de precios de un producto.
 * Muestra cambios de precio con fecha, proveedor, variación y albarán asociado.
 */
export function ProductPriceHistoryTable({
  productId,
  supplierId,
  discountPercentage,
  referenceUnit,
}: ProductPriceHistoryTableProps) {
  const { data: history, isLoading, error } = useProductPriceHistory(productId, supplierId);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-6">
        <Loader2 className="h-5 w-5 animate-spin text-text-muted" />
      </div>
    );
  }

  if (error) {
    return <p className="text-sm text-error">Error al cargar historial</p>;
  }

  if (!history || history.length === 0) {
    return <p className="text-sm text-text-muted py-4">Sin historial de precios</p>;
  }

  const formatPrice = (price: number) =>
    new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(price);

  const formatDate = (date: string) =>
    new Date(date).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line-soft">
            <th className="text-left py-2 px-3 text-xs font-medium text-text-muted">Fecha</th>
            <th className="text-left py-2 px-3 text-xs font-medium text-text-muted">Proveedor</th>
            <th className="text-right py-2 px-3 text-xs font-medium text-text-muted">Anterior</th>
            <th className="text-right py-2 px-3 text-xs font-medium text-text-muted">Nuevo</th>
            <th className="text-right py-2 px-3 text-xs font-medium text-text-muted">Variación</th>
            <th className="text-left py-2 px-3 text-xs font-medium text-text-muted">Albarán</th>
          </tr>
        </thead>
        <tbody>
          {history.map((entry) => {
            // Normalizado a €/kg cuando hay snapshot de unitSize en ambos extremos
            // (entradas nuevas); fallback a precio crudo para filas legacy.
            const canNormalize =
              entry.previousUnitSize != null && entry.newUnitSize != null;
            const previousRef = canNormalize
              ? normalizePrice(entry.previousPrice, entry.previousUnitSize, discountPercentage)
              : entry.previousPrice;
            const newRef = canNormalize
              ? normalizePrice(entry.newPrice, entry.newUnitSize, discountPercentage)
              : entry.newPrice;
            const change = newRef - previousRef;
            const pctChange = previousRef > 0
              ? ((change / previousRef) * 100).toFixed(1)
              : '—';
            // Normalizado: tolerancia de redondeo (evita iconos +/- por ruido de
            // división); crudo (fila legacy): comportamiento exacto de siempre.
            const isRealChange = canNormalize
              ? referencePriceChanged(previousRef, newRef)
              : change !== 0;
            const isUp = isRealChange && change > 0;
            const isDown = isRealChange && change < 0;

            return (
              <tr key={entry.id} className="border-b border-line-soft hover:bg-surface-hover-faint">
                <td className="py-2 px-3 text-text-default">{formatDate(entry.recordedAt)}</td>
                <td className="py-2 px-3 text-text-default">
                  {entry.supplier?.name || '—'}
                </td>
                <td className="py-2 px-3 text-right text-text-muted">
                  {formatPrice(entry.previousPrice)}
                  {canNormalize && referenceUnit && (
                    <div className="text-xs text-text-muted">
                      {formatRefPrice(previousRef, referenceUnit)}
                    </div>
                  )}
                </td>
                <td className="py-2 px-3 text-right font-medium">
                  {formatPrice(entry.newPrice)}
                  {canNormalize && referenceUnit && (
                    <div className="text-xs font-normal text-text-muted">
                      {formatRefPrice(newRef, referenceUnit)}
                    </div>
                  )}
                </td>
                <td className="py-2 px-3 text-right">
                  {/* Mismo pill que el badge de tendencia del listado de artículos
                      (product-price-trend-badge.tsx) — consistencia visual entre
                      ambos puntos donde se muestra la variación de precio. */}
                  <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${
                    isUp ? 'bg-error/10 text-error' : isDown ? 'bg-success/10 text-success' : 'bg-surface-subtle text-text-muted'
                  }`}>
                    {isUp ? <TrendingUp className="h-3 w-3" /> : isDown ? <TrendingDown className="h-3 w-3" /> : <Minus className="h-3 w-3" />}
                    {isUp ? '+' : ''}{pctChange}%
                  </span>
                </td>
                <td className="py-2 px-3">
                  {entry.albaran ? (
                    <a
                      href={`/dashboard/albaranes/${entry.albaran.id}`}
                      className="inline-flex items-center gap-1 text-primary hover:underline text-xs"
                    >
                      <FileText className="h-3 w-3" />
                      {albaranLabel(entry.albaran)}
                    </a>
                  ) : (
                    <span className="text-text-muted">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
