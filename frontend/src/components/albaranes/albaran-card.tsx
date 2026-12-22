'use client';

import Link from 'next/link';
import { AlbaranStatusBadge } from './albaran-status-badge';
import { AlbaranRowActions } from './albaran-row-actions';
import type { Albaran } from '@/lib/api-albaran';
import { supplierAlbaranNumber } from '@/lib/albaran-display-number';
import { formatAlbaranDate, formatEuros } from '@/lib/albaran-list-format';

interface AlbaranCardProps {
  albaran: Albaran;
  /** A dónde lleva la tarjeta: incluye la página del listado para poder volver. */
  href: string;
  onDelete?: (id: string) => void;
}

/**
 * Tarjeta del listado en móvil y tablet. Toda la tarjeta abre el albarán (el
 * enlace se estira con after:inset-0) y el menú «⋯» queda por encima, fuera
 * del enlace.
 */
export function AlbaranCard({ albaran, href, onDelete }: AlbaranCardProps) {
  const number = supplierAlbaranNumber(albaran.albaranNumber) || 'Sin número';
  return (
    <div className="relative flex flex-col gap-2 rounded-xl border border-line-soft bg-surface-raised py-3 pl-4 pr-2 transition-colors hover:border-line has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring">
      {/* min-w-0 + truncate: un número largo no empuja el estado ni el menú fuera */}
      <div className="flex items-center gap-2">
        <Link
          href={href}
          className="min-w-0 flex-1 truncate font-semibold text-text-strong outline-none after:absolute after:inset-0 after:rounded-xl"
        >
          {number}
        </Link>
        <AlbaranStatusBadge status={albaran.status} />
        <AlbaranRowActions albaran={albaran} onDeleted={onDelete} />
      </div>
      <p className={`pr-2 text-sm ${albaran.supplier ? 'text-text-soft' : 'text-warning'}`}>
        {albaran.supplier?.name || 'Falta el proveedor: ábrelo para elegirlo'}
      </p>
      <div className="flex items-center justify-between border-t border-line-soft pr-2 pt-2 text-sm text-text-soft">
        <span>
          {formatAlbaranDate(albaran.date)} · {albaran._count?.lines ?? 0} líneas
        </span>
        <span className="font-semibold tabular-nums text-text-strong">{formatEuros(albaran.total)}</span>
      </div>
    </div>
  );
}
