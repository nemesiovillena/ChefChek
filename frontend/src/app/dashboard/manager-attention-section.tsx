'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { groupDetail, type AlertGroup } from './manager-alert-groups';

interface ManagerAttentionSectionProps {
  /** null: sin acceso a Compras. */
  pendingOrders: number | null;
  /** null: sin acceso a los avisos. */
  alerts: {
    groups: AlertGroup[];
    unread: number;
    isLoading: boolean;
    onOpenGroup: (group: AlertGroup) => void;
    onSeeAll: () => void;
    onMarkAll: () => void;
  } | null;
  className?: string;
}

const ROW =
  'flex w-full min-h-[64px] items-center gap-4 rounded-xl bg-surface-container-low px-4 py-2.5 text-left border border-transparent hover:border-secondary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

function Count({ value, urgent }: { value: number; urgent: boolean }) {
  return (
    <span className={`w-12 2xl:w-14 shrink-0 text-[24px] 2xl:text-[26px] font-semibold tabular-nums leading-none ${urgent ? 'text-error' : 'text-primary'}`}>
      {value}
    </span>
  );
}

/**
 * «Pide tu atención» de la lista de gerencia: los avisos sin leer agrupados
 * por tipo (una fila por tipo, con cuántos y los primeros nombres) en vez de
 * uno a uno. Cada grupo abre su lista; los pedidos sin recibir, Compras.
 */
export function ManagerAttentionSection({ pendingOrders, alerts, className = '' }: ManagerAttentionSectionProps) {
  return (
    <section aria-labelledby="manager-attention-title" className={`flex flex-col gap-3 ${className}`}>
      <h2 id="manager-attention-title" className="sticky top-0 z-10 bg-background pb-1 flex items-baseline gap-2.5 text-xl font-semibold text-primary">
        Pide tu atención
        {alerts && !alerts.isLoading && (
          <span className="text-[15px] font-normal text-on-surface-variant">
            {alerts.unread === 0 ? 'ningún aviso sin leer' : `${alerts.unread} ${alerts.unread === 1 ? 'aviso sin leer' : 'avisos sin leer'}`}
          </span>
        )}
      </h2>

      <ul className="flex flex-col gap-2.5">
        {pendingOrders !== null && pendingOrders > 0 && (
          <li>
            <Link href="/dashboard/compras" className={ROW}>
              <Count value={pendingOrders} urgent={false} />
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-medium text-primary">Pedidos pendientes de recibir</span>
                <span className="block truncate text-sm text-on-surface-variant">Enviados al proveedor, falta recibirlos</span>
              </span>
              <span className="flex shrink-0 items-center text-sm text-on-surface-variant">
                <span className="hidden 2xl:inline">Compras</span> <ChevronRight aria-hidden className="h-4 w-4" />
              </span>
            </Link>
          </li>
        )}
        {alerts?.isLoading && <li aria-hidden className="h-16 animate-pulse rounded-xl bg-surface-container" />}
        {alerts?.groups.map((group) => (
          <li key={group.key}>
            <button type="button" onClick={() => alerts.onOpenGroup(group)} className={ROW}>
              <Count value={group.items.length} urgent={group.urgent} />
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] font-medium text-primary">{group.label}</span>
                <span className="block truncate text-sm text-on-surface-variant">{groupDetail(group)}</span>
              </span>
              {/* El texto solo en pantallas anchas: en un portátil parte el título en dos líneas. */}
              <span className="flex shrink-0 items-center text-sm text-on-surface-variant">
                <span className="hidden 2xl:inline">Revisar</span> <ChevronRight aria-hidden className="h-4 w-4" />
              </span>
            </button>
          </li>
        ))}
      </ul>

      {alerts && !alerts.isLoading && alerts.unread === 0 && (pendingOrders ?? 0) === 0 && (
        <p className="text-base text-on-surface-variant">Todo revisado. No hay avisos ni pedidos por recibir.</p>
      )}

      {alerts && alerts.unread > 0 && (
        <div className="flex flex-wrap gap-x-5 px-1">
          <button type="button" onClick={alerts.onSeeAll} className="min-h-[44px] text-sm font-medium text-secondary hover:text-primary cursor-pointer">
            Ver todos
          </button>
          <button type="button" onClick={alerts.onMarkAll} className="min-h-[44px] text-sm font-medium text-secondary hover:text-primary cursor-pointer">
            Marcar todos como leídos
          </button>
        </div>
      )}
    </section>
  );
}
