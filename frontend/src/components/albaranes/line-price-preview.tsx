'use client';

import { formatEuro } from '@/lib/utils';
import { normalizeUnitSymbol } from '@/lib/unit-symbols';
import type { LinePricePreview } from '@/lib/api-albaran';

/** «l», «kg», «ud»: la unidad de referencia tal como se lee en una etiqueta de precio. */
export function referenceUnitLabel(unit: string | null): string {
  const symbol = normalizeUnitSymbol(unit ?? '');
  if (symbol === 'L') return 'l';
  if (symbol === 'und') return 'ud';
  return symbol ?? unit ?? '';
}

interface LinePricePreviewNoteProps {
  preview: LinePricePreview;
  /** Coste por unidad de la línea, tal como lo factura el proveedor. */
  lineUnitCost: number;
}

/**
 * Cuando el proveedor factura en otra unidad que el formato de la ficha
 * (litros de una caja 3 × 5 l, garrafas sueltas), dice qué precio quedará:
 * «= 34,50 € Caja 3x5 l · 2,30 €/l». Si la línea ya viene por formato no
 * pinta nada: el precio de la línea es el de la ficha.
 */
export function LinePricePreviewNote({ preview, lineUnitCost }: LinePricePreviewNoteProps) {
  const { formatPrice, unitSize, purchaseFormat, referenceUnit } = preview;
  if (formatPrice === null || formatPrice <= 0) return null;
  if (Math.abs(formatPrice - lineUnitCost) < 0.005) return null;
  const unit = referenceUnitLabel(referenceUnit);
  const formatLabel = purchaseFormat?.trim() || 'el formato';
  const perReference = unitSize > 0 ? formatPrice / unitSize : null;
  return (
    <span className="block text-[11px] leading-tight text-text-soft">
      = {formatEuro(formatPrice)} {formatLabel}
      {perReference !== null && unit ? ` · ${formatEuro(perReference)}/${unit}` : ''}
    </span>
  );
}
