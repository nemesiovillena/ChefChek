'use client';

import { useState } from 'react';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { humanizePeriodKeys } from '@/lib/sicted-types';
import type { NotificationEvent } from '@/lib/websocket-client';
import { CircleAlert, Info, TriangleAlert } from 'lucide-react';

const TYPE_STYLES = {
  ERROR: { wrap: 'bg-error/10 border-error/20', icon: 'text-error', glyph: CircleAlert },
  WARNING: { wrap: 'bg-warning/10 border-warning/20', icon: 'text-warning', glyph: TriangleAlert },
  DEFAULT: { wrap: 'bg-secondary-container/10 border-transparent', icon: 'text-secondary', glyph: Info },
} as const;

/**
 * Un aviso de "Notificaciones y Alertas": icono por tipo, título y mensaje; las leídas salen atenuadas.
 * `onMarkRead` añade «Descartar» (marca como leído sin abrirlo) y `selection` una casilla para marcar varios.
 */
export function DashboardNotificationRow({
  notification: notif,
  onOpen,
  onMarkRead,
  selection,
}: {
  notification: NotificationEvent;
  onOpen: () => void;
  onMarkRead?: () => void;
  selection?: { checked: boolean; onChange: (checked: boolean) => void };
}) {
  const style = notif.type === 'ERROR' || notif.type === 'WARNING' ? TYPE_STYLES[notif.type] : TYPE_STYLES.DEFAULT;
  return (
    <div className={`flex items-stretch gap-stack-sm rounded border ${style.wrap} ${!notif.read ? '' : 'opacity-60'}`}>
      {selection && (
        <label className="flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center">
          <input
            type="checkbox"
            aria-label={`Seleccionar: ${notif.title}`}
            className="h-4 w-4 cursor-pointer accent-[var(--primary)]"
            checked={selection.checked}
            onChange={(e) => selection.onChange(e.target.checked)}
          />
        </label>
      )}
      <button
        type="button"
        onClick={onOpen}
        className="flex min-w-0 flex-1 cursor-pointer items-start gap-stack-sm rounded p-2 text-left transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <style.glyph aria-hidden className={`mt-0.5 h-4 w-4 shrink-0 ${style.icon}`} />
        <span className="min-w-0">
          <span className="block text-sm text-primary font-medium">{notif.title}</span>
          <span className="block text-[13px] text-on-surface-variant leading-snug">{notif.entityType === 'CHECKLIST_RUN' ? humanizePeriodKeys(notif.message) : notif.message}</span>
        </span>
      </button>
      {onMarkRead && !notif.read && (
        <button
          type="button"
          onClick={onMarkRead}
          aria-label={`Descartar: ${notif.title}`}
          className="min-h-[44px] shrink-0 cursor-pointer self-center rounded px-2 text-sm text-on-surface-variant hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          Descartar
        </button>
      )}
    </div>
  );
}

/** Área de cada aviso según su origen: lo legal (SICTED, APPCC) va primero. */
const NOTIFICATION_GROUPS: { label: string; entityTypes: string[] }[] = [
  { label: 'Calidad y seguridad alimentaria', entityTypes: ['CHECKLIST_RUN', 'CHECKLIST_MAINTENANCE_PLAN', 'SICTED_COMPLIANCE_DOC', 'SICTED_CLOSED_DAY'] },
  { label: 'Sala y producción', entityTypes: ['SALA', 'PRODUCTION_ORDER'] },
  { label: 'Compras y precios', entityTypes: ['PRODUCT', 'PRODUCT_OFFERS', 'PURCHASE_ORDER'] },
];

function groupNotifications(notifications: NotificationEvent[]) {
  const groups = NOTIFICATION_GROUPS.map((g) => ({ label: g.label, items: [] as NotificationEvent[] }));
  const other = { label: 'Otros avisos', items: [] as NotificationEvent[] };
  for (const notif of notifications) {
    const index = NOTIFICATION_GROUPS.findIndex((g) => g.entityTypes.includes(notif.entityType ?? ''));
    (index === -1 ? other : groups[index]).items.push(notif);
  }
  return [...groups, other].filter((g) => g.items.length > 0);
}

/** "Mostrar todas" de la card de avisos: no hay página propia de notificaciones, se listan en un diálogo con scroll. */
export function AllNotificationsDialog({
  open,
  onOpenChange,
  notifications,
  onOpenNotification,
  onMarkRead,
  title = 'Notificaciones y alertas',
}: {
  /** Lista de un solo tipo (lista de gerencia): su nombre como título. */
  title?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notifications: NotificationEvent[];
  onOpenNotification: (notification: NotificationEvent) => void;
  /** Marca como leídos los avisos indicados (uno al descartar, varios en lote); sin él no hay controles de descarte. */
  onMarkRead?: (ids: string[]) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
  // Solo cuentan los seleccionados que siguen sin leer: lo descartado sale de la selección.
  const selected = selectedIds.filter((id) => unreadIds.includes(id));

  function handleOpenChange(next: boolean) {
    if (!next) setSelectedIds([]);
    onOpenChange(next);
  }

  function setChecked(id: string, checked: boolean) {
    setSelectedIds((prev) => (checked ? [...prev.filter((x) => x !== id), id] : prev.filter((x) => x !== id)));
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{title} ({notifications.length})</DialogTitle>
        </DialogHeader>
        <div className="max-h-[70vh] space-y-stack-md overflow-y-auto pr-1">
          {groupNotifications(notifications).map((group) => (
            <section key={group.label} className="space-y-stack-sm">
              <h3 className="text-sm font-semibold text-on-surface-variant">
                {group.label} ({group.items.length})
              </h3>
              {group.items.map((notif) => (
                <DashboardNotificationRow
                  key={notif.id}
                  notification={notif}
                  onOpen={() => {
                    handleOpenChange(false);
                    onOpenNotification(notif);
                  }}
                  onMarkRead={onMarkRead ? () => onMarkRead([notif.id]) : undefined}
                  selection={
                    onMarkRead && !notif.read
                      ? { checked: selected.includes(notif.id), onChange: (checked) => setChecked(notif.id, checked) }
                      : undefined
                  }
                />
              ))}
            </section>
          ))}
        </div>
        {onMarkRead && unreadIds.length > 0 && (
          // Botones apilados a todo el ancho: en fila, su ancho mínimo ensancha el diálogo.
          <DialogFooter className="flex-col gap-stack-sm sm:flex-col">
            {selected.length > 0 && (
              <Button
                variant="outline"
                onClick={() => {
                  onMarkRead(selected);
                  setSelectedIds([]);
                }}
                className="min-h-[44px] w-full"
              >
                Marcar seleccionados como leídos ({selected.length})
              </Button>
            )}
            <Button
              onClick={() => {
                onMarkRead(unreadIds);
                handleOpenChange(false);
              }}
              className="min-h-[44px] w-full"
            >
              Marcar todos como leídos
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
