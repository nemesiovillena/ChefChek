'use client';

import Link from 'next/link';
import { TrendingUp, TrendingDown, Minus, FileText, TriangleAlert } from 'lucide-react';
import type { PriceHistoryEntry } from '@/hooks/use-price-history';
import { formatEuro, formatPercent, formatShortDate } from '@/lib/utils';
import { albaranLabel } from '@/lib/albaran-display-number';

interface PriceHistoryTableProps {
  entries: PriceHistoryEntry[];
}

// A partir de aquí un cambio casi siempre es un error de unidad o de formato
// (caja leída como kilo, 1512 en vez de 15,12), no una subida real.
const SUSPICIOUS_CHANGE_PERCENT = 300;

/** Tabla de historial de precios de todo el tenant (no filtrada por artículo). */
export function PriceHistoryTable({ entries }: PriceHistoryTableProps) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border">
            <th className="text-left py-2 px-3 font-label-sm text-label-sm text-on-surface-variant uppercase">Fecha</th>
            <th className="text-left py-2 px-3 font-label-sm text-label-sm text-on-surface-variant uppercase">Producto</th>
            <th className="text-left py-2 px-3 font-label-sm text-label-sm text-on-surface-variant uppercase">Proveedor</th>
            <th className="text-right py-2 px-3 font-label-sm text-label-sm text-on-surface-variant uppercase">Anterior</th>
            <th className="text-right py-2 px-3 font-label-sm text-label-sm text-on-surface-variant uppercase">Nuevo</th>
            <th className="text-right py-2 px-3 font-label-sm text-label-sm text-on-surface-variant uppercase">Variación</th>
            <th className="text-left py-2 px-3 font-label-sm text-label-sm text-on-surface-variant uppercase">Albarán</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => {
            const change = entry.newPrice - entry.previousPrice;
            const isFirstPrice = entry.previousPrice <= 0;
            const pctChange = isFirstPrice ? 0 : (change / entry.previousPrice) * 100;
            const isSuspicious = !isFirstPrice && Math.abs(pctChange) > SUSPICIOUS_CHANGE_PERCENT;
            const isUp = change > 0;
            const isDown = change < 0;

            return (
              <tr key={entry.id} className="border-b border-border/60 hover:bg-surface-variant/50">
                <td className="py-2 px-3 text-on-surface-variant">{formatShortDate(entry.recordedAt)}</td>
                <td className="py-2 px-3 text-primary font-medium">{entry.product.name}</td>
                <td className="py-2 px-3 text-on-surface-variant">{entry.supplier?.name || '—'}</td>
                <td className="py-2 px-3 text-right text-on-surface-variant">{isFirstPrice ? '—' : formatEuro(entry.previousPrice)}</td>
                <td className="py-2 px-3 text-right text-primary font-medium">{formatEuro(entry.newPrice)}</td>
                <td className="py-2 px-3 text-right">
                  {isFirstPrice ? (
                    <span className="text-xs text-on-surface-variant whitespace-nowrap">Primer precio</span>
                  ) : isSuspicious ? (
                    <span
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap bg-warning/15 text-warning"
                      title={`Cambio de ${formatPercent(pctChange, 0, true)}: revisa la unidad o el precio en el albarán`}
                    >
                      <TriangleAlert className="h-3 w-3" />
                      ¿Error de unidad?
                    </span>
                  ) : (
                    <span
                      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${
                        isUp ? 'bg-error/10 text-error' : isDown ? 'bg-secondary-container/40 text-secondary' : 'bg-surface-variant text-on-surface-variant'
                      }`}
                    >
                      {isUp ? <TrendingUp className="h-3 w-3" /> : isDown ? <TrendingDown className="h-3 w-3" /> : <Minus className="h-3 w-3" />}
                      {formatPercent(pctChange, 1, true)}
                    </span>
                  )}
                </td>
                <td className="py-2 px-3">
                  {entry.albaran ? (
                    <Link
                      href={`/dashboard/albaranes/${entry.albaran.id}`}
                      className="inline-flex min-h-6 items-center gap-1 text-secondary hover:underline text-xs"
                    >
                      <FileText className="h-3 w-3" />
                      {albaranLabel(entry.albaran)}
                    </Link>
                  ) : (
                    <span className="text-on-surface-variant">—</span>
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
