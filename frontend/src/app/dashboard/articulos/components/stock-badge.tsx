'use client';

import type { ProductStockStatus } from '@/lib/product-stock';
import { formatQuantity } from '@/lib/utils';

interface StockBadgeProps {
  current: number;
  minimum?: number;
  /** Estado ya calculado (varios almacenes); si viene, manda sobre `minimum`. */
  status?: ProductStockStatus;
  unit?: string;
}

/** Traffic-light stock badge: green > min, yellow between 0 and min, red = 0 */
export default function StockBadge({ current, minimum, status, unit = '' }: StockBadgeProps) {
  const min = minimum ?? 0;
  const isOk = status ? status === 'ok' : current > min;
  const isLow = status ? status === 'low' : current > 0 && current <= min;

  const colorClass = isOk
    ? 'bg-success/10 text-success border-success/30'
    : isLow
    ? 'bg-warning/10 text-warning border-warning/30'
    : 'bg-error/10 text-error border-error/30';

  const dotColor = isOk
    ? 'bg-success'
    : isLow
    ? 'bg-warning'
    : 'bg-error';

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-xs font-medium ${colorClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
      {formatQuantity(current)}
      {unit && <span className="text-[11px] opacity-70">{unit}</span>}
    </span>
  );
}