'use client';

import { CircleAlert } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import {
  useUpdateOrderIncident,
  type IncidentResolution,
  type PurchaseOrder,
  type PurchaseOrderIncident,
} from '@/hooks/use-purchase-orders';
import { INCIDENT_KIND_LABELS, INCIDENT_RESOLUTION_LABELS } from './order-incident-labels';

const dateFormat = new Intl.DateTimeFormat('es-ES', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

type IncidentAction =
  | { label: string; primary?: boolean; close: true; resolutionNote?: string }
  | { label: string; primary?: boolean; close?: false; resolution: IncidentResolution };

/** Botones según la solución: lo que normalmente toca hacer después. */
function actionsFor(resolution: IncidentResolution | null): IncidentAction[] {
  switch (resolution) {
    case 'LO_TRAEN':
      return [
        { label: 'Ya ha llegado', primary: true, close: true, resolutionNote: 'Ha llegado' },
        { label: 'Cambiar a abono', resolution: 'ABONO' },
        { label: 'Cerrar sin más', close: true },
      ];
    case 'ABONO':
    case 'DEVUELTO':
      return [
        { label: 'Abono recibido', primary: true, close: true, resolutionNote: 'Abono recibido' },
        { label: 'Cerrar sin más', close: true },
      ];
    case null:
      return [
        { label: 'Lo traen más tarde', resolution: 'LO_TRAEN' },
        { label: 'Abono', resolution: 'ABONO' },
        { label: 'Cerrar', close: true },
      ];
    default:
      return [{ label: 'Cerrar', primary: true, close: true }];
  }
}

/**
 * Incidencias del pedido: las abiertas arriba con sus acciones, las cerradas
 * debajo con cómo se resolvieron. Solo se muestra si el pedido tiene alguna.
 */
export function OrderIncidentsCard({
  order,
  canManage,
}: {
  order: PurchaseOrder;
  canManage: boolean;
}) {
  const addNotification = useNotification();
  const updateMut = useUpdateOrderIncident();
  const incidents = order.incidents ?? [];
  if (incidents.length === 0) return null;
  const open = incidents.filter((i) => i.status === 'ABIERTA');
  const closed = incidents.filter((i) => i.status === 'RESUELTA');

  const run = async (incident: PurchaseOrderIncident, action: IncidentAction) => {
    try {
      await updateMut.mutateAsync({
        orderId: order.id,
        incidentId: incident.id,
        ...(action.close
          ? { close: true, resolutionNote: action.resolutionNote }
          : { resolution: action.resolution }),
      });
    } catch (e) {
      addNotification({
        type: 'error',
        title: 'No se pudo actualizar la incidencia',
        message: e instanceof Error ? e.message : 'Error desconocido',
      });
    }
  };

  const subject = (i: PurchaseOrderIncident) => i.product?.name ?? 'Pedido';

  return (
    <section
      className={`space-y-3 rounded-2xl border p-4 ${
        open.length > 0 ? 'border-[var(--warning)]' : 'border-[var(--outline-variant)]'
      } bg-[var(--surface-container-low)]`}
    >
      <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--on-surface)]">
        <CircleAlert className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
        Incidencias
        {open.length > 0 && (
          <span className="rounded-full bg-[var(--warning)] px-2 py-0.5 text-xs font-semibold text-[var(--on-primary)]">
            {open.length} pendiente{open.length === 1 ? '' : 's'}
          </span>
        )}
      </h2>
      {open.map((incident) => (
        <article
          key={incident.id}
          className="space-y-2 rounded-xl bg-[var(--surface-container)] p-3"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-medium text-[var(--on-surface)]">
              {subject(incident)} · {INCIDENT_KIND_LABELS[incident.kind].toLowerCase()}
            </p>
            <p className="text-sm font-medium text-[var(--warning)]">
              Pendiente ·{' '}
              {incident.resolution
                ? INCIDENT_RESOLUTION_LABELS[incident.resolution]
                : 'sin solución decidida'}
            </p>
          </div>
          <p className="text-sm text-[var(--on-surface-variant)]">
            {dateFormat.format(new Date(incident.createdAt))}
            {incident.note && <> · «{incident.note}»</>}
            {incident.photoUrl && (
              <>
                {' · '}
                <a href={incident.photoUrl} target="_blank" rel="noreferrer" className="underline">
                  Ver foto
                </a>
              </>
            )}
          </p>
          {canManage && (
            <div className="flex flex-wrap gap-2 pt-1">
              {actionsFor(incident.resolution).map((action) => (
                <button
                  key={action.label}
                  type="button"
                  disabled={updateMut.isPending}
                  onClick={() => run(incident, action)}
                  className={
                    action.primary
                      ? 'min-h-11 rounded-xl bg-[var(--primary)] px-4 text-sm font-medium text-primary-foreground disabled:opacity-50'
                      : 'min-h-11 rounded-xl border border-[var(--outline-variant)] px-4 text-sm font-medium text-[var(--on-surface)] hover:bg-[var(--surface-container-high)] disabled:opacity-50'
                  }
                >
                  {action.label}
                </button>
              ))}
            </div>
          )}
        </article>
      ))}
      {closed.length > 0 && (
        <ul className="space-y-1 text-sm text-[var(--on-surface-variant)]">
          {closed.map((incident) => (
            <li key={incident.id} className="flex flex-wrap justify-between gap-2">
              <span>
                {subject(incident)} · {INCIDENT_KIND_LABELS[incident.kind].toLowerCase()}
                {incident.resolution && <> · {INCIDENT_RESOLUTION_LABELS[incident.resolution]}</>}
              </span>
              <span>
                Resuelta
                {incident.resolvedAt && <> {dateFormat.format(new Date(incident.resolvedAt))}</>}
                {incident.resolutionNote && <> · {incident.resolutionNote.toLowerCase()}</>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
