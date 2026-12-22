'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { AlbaranStatusBadge } from './albaran-status-badge';
import { AlbaranRowActions } from './albaran-row-actions';
import type { Albaran, AlbaranSortField } from '@/lib/api-albaran';
import { supplierAlbaranNumber } from '@/lib/albaran-display-number';
import { formatAlbaranDate, formatEuros } from '@/lib/albaran-list-format';
import {
  tableCardClass,
  tableScrollClass,
  tableClass,
  theadClass,
  thBaseClass,
  tbodyClass,
  trHoverClass,
  tdBaseClass,
} from '@/components/shared/data-table-classes';

export interface AlbaranSort {
  by: AlbaranSortField;
  dir: 'asc' | 'desc';
}

const COLUMNS: { id: AlbaranSortField; label: string; numeric?: boolean }[] = [
  { id: 'albaranNumber', label: 'Nº albarán' },
  { id: 'supplier', label: 'Proveedor' },
  { id: 'date', label: 'Fecha' },
  { id: 'status', label: 'Estado' },
  { id: 'lines', label: 'Líneas', numeric: true },
  { id: 'total', label: 'Total', numeric: true },
];

/** Primer clic: fecha, líneas y total de mayor a menor; texto de la A a la Z. */
const FIRST_DIR: Record<AlbaranSortField, 'asc' | 'desc'> = {
  albaranNumber: 'asc',
  supplier: 'asc',
  date: 'desc',
  status: 'asc',
  lines: 'desc',
  total: 'desc',
};

/**
 * Listado de albaranes en escritorio (desde 1024 px). Ordena en el servidor
 * para que el orden valga para todas las páginas. Toda la fila abre el
 * albarán con el ratón; con teclado se entra por el número.
 */
export function AlbaranesTable({
  albaranes,
  sort,
  onSortChange,
  onDeleted,
  detailHref,
}: {
  albaranes: Albaran[];
  sort: AlbaranSort | null;
  onSortChange: (sort: AlbaranSort) => void;
  onDeleted: (id: string) => void;
  /** A dónde lleva cada fila: incluye la página del listado para poder volver. */
  detailHref: (id: string) => string;
}) {
  const router = useRouter();

  const toggle = (by: AlbaranSortField) =>
    onSortChange(
      sort?.by === by ? { by, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { by, dir: FIRST_DIR[by] },
    );

  return (
    <div className={tableCardClass}>
      <div className={tableScrollClass}>
        <table className={tableClass}>
          <caption className="sr-only">
            Albaranes. Pulsa una cabecera para ordenar por esa columna.
          </caption>
          <thead className={theadClass}>
            <tr>
              {COLUMNS.map((col) => {
                const active = sort?.by === col.id;
                const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
                return (
                  <th
                    key={col.id}
                    scope="col"
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    className={`${thBaseClass} p-0 ${col.numeric ? 'text-right' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => toggle(col.id)}
                      className={`flex min-h-11 w-full cursor-pointer items-center gap-1.5 px-3 uppercase tracking-wider transition-colors hover:bg-surface-container-high hover:text-on-surface ${
                        col.numeric ? 'justify-end' : ''
                      } ${active ? 'text-on-surface' : ''}`}
                    >
                      {col.label}
                      <Icon
                        className={`h-3.5 w-3.5 ${active ? '' : 'opacity-50'}`}
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                    </button>
                  </th>
                );
              })}
              <th scope="col" className={`${thBaseClass} w-14`}>
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody className={tbodyClass}>
            {albaranes.map((a) => {
              const href = detailHref(a.id);
              return (
                <tr
                  key={a.id}
                  className={`${trHoverClass} cursor-pointer`}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('a,button,[role="menu"]')) return;
                    router.push(href);
                  }}
                >
                  <td className={`${tdBaseClass} font-semibold text-on-surface`}>
                    <Link href={href} className="rounded-sm hover:underline">
                      {supplierAlbaranNumber(a.albaranNumber) || 'Sin número'}
                    </Link>
                  </td>
                  <td className={`${tdBaseClass} max-w-[16rem] truncate ${a.supplier ? '' : 'text-warning'}`}>
                    {a.supplier?.name || 'Falta el proveedor'}
                  </td>
                  <td className={tdBaseClass}>{formatAlbaranDate(a.date)}</td>
                  <td className={tdBaseClass}>
                    <AlbaranStatusBadge status={a.status} />
                  </td>
                  <td className={`${tdBaseClass} text-right tabular-nums`}>{a._count?.lines ?? 0}</td>
                  <td className={`${tdBaseClass} text-right font-semibold tabular-nums text-on-surface`}>
                    {formatEuros(a.total)}
                  </td>
                  <td className="px-1 py-0.5 text-right">
                    <AlbaranRowActions albaran={a} onDeleted={onDeleted} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
