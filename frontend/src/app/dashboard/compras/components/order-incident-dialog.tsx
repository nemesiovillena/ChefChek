'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useNotification } from '@/components/notification-system';
import {
  useReportOrderIncident,
  type IncidentKind,
  type IncidentResolution,
  type PurchaseOrder,
} from '@/hooks/use-purchase-orders';
import { INCIDENT_KIND_LABELS, INCIDENT_RESOLUTION_LABELS } from './order-incident-labels';

const fieldClass =
  'min-h-11 w-full rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 text-base text-[var(--on-surface)] sm:text-sm';

/**
 * «Pedido erróneo»: qué productos fallaron, qué pasó y qué solución se ha
 * acordado. Cada producto queda como incidencia abierta en el pedido hasta
 * que alguien la cierra. Sin producto, la nota explica el error general.
 */
export function OrderIncidentDialog({
  order,
  open,
  onOpenChange,
}: {
  order: PurchaseOrder;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const addNotification = useNotification();
  const reportMut = useReportOrderIncident();
  const [productIds, setProductIds] = useState<string[]>([]);
  const [kind, setKind] = useState<IncidentKind>('NO_LLEGADO');
  const [resolution, setResolution] = useState<IncidentResolution | ''>('');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);

  const reset = () => {
    setProductIds([]);
    setKind('NO_LLEGADO');
    setResolution('');
    setNote('');
    setFile(null);
  };

  const close = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const toggle = (id: string) =>
    setProductIds((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));

  const noteTooShort = productIds.length === 0 && note.trim().length < 10;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (noteTooShort) return;
    const formData = new FormData();
    productIds.forEach((id) => formData.append('productIds', id));
    formData.append('kind', kind);
    if (resolution) formData.append('resolution', resolution);
    if (note.trim()) formData.append('description', note.trim());
    if (file) formData.append('file', file);
    try {
      await reportMut.mutateAsync({ id: order.id, formData });
      addNotification({
        type: 'success',
        title: 'Incidencia guardada',
        message: 'Queda pendiente en el pedido hasta que la cierres.',
      });
      close(false);
    } catch (e) {
      addNotification({
        type: 'error',
        title: 'No se pudo guardar la incidencia',
        message: e instanceof Error ? e.message : 'Error desconocido',
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Pedido erróneo: {order.orderNumber}</DialogTitle>
          <DialogDescription>
            Queda pendiente en el pedido hasta que la cierres. El estado del pedido no cambia.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-sm text-[var(--on-surface-variant)]">¿Qué producto?</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
              {(order.lines ?? []).map((line) => {
                const checked = productIds.includes(line.productId);
                return (
                  <label
                    key={line.id}
                    className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm text-[var(--on-surface)] ${
                      checked
                        ? 'border-[var(--on-surface)] bg-[var(--surface-container-high)]'
                        : 'border-[var(--outline-variant)]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(line.productId)}
                      className="h-4 w-4"
                    />
                    <span className="min-w-0 break-words">{line.product?.name ?? line.productId}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm text-[var(--on-surface-variant)]">
              <span>Qué ha pasado</span>
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as IncidentKind)}
                className={fieldClass}
              >
                {Object.entries(INCIDENT_KIND_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-sm text-[var(--on-surface-variant)]">
              <span>Solución</span>
              <select
                value={resolution}
                onChange={(e) => setResolution(e.target.value as IncidentResolution | '')}
                className={fieldClass}
              >
                <option value="">Sin decidir aún</option>
                {Object.entries(INCIDENT_RESOLUTION_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block space-y-1 text-sm text-[var(--on-surface-variant)]">
            <span>
              {productIds.length === 0 ? 'Qué ha ido mal (mínimo 10 caracteres)' : 'Nota (opcional)'}
            </span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              placeholder="Ej.: Llamado a Candela, lo traen el jueves"
              className={`${fieldClass} py-2`}
            />
          </label>
          <label className="block space-y-1 text-sm text-[var(--on-surface-variant)]">
            <span>Foto (opcional)</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="w-full text-sm"
            />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => close(false)}
              className="min-h-11 rounded-xl border border-[var(--outline-variant)] px-4 text-sm font-medium text-[var(--on-surface)] hover:bg-[var(--surface-container-low)]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={noteTooShort || reportMut.isPending}
              title={noteTooShort ? 'Elige un producto o describe el error' : undefined}
              className="flex min-h-11 items-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {reportMut.isPending && <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />}
              Guardar incidencia
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
