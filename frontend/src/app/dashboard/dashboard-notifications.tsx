'use client';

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

/** Un aviso de "Notificaciones y Alertas": icono por tipo, título y mensaje; las leídas salen atenuadas. */
export function DashboardNotificationRow({
  notification: notif,
  onOpen,
}: {
  notification: NotificationEvent;
  onOpen: () => void;
}) {
  const style = notif.type === 'ERROR' || notif.type === 'WARNING' ? TYPE_STYLES[notif.type] : TYPE_STYLES.DEFAULT;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex w-full items-start gap-stack-sm p-2 rounded border text-left cursor-pointer hover:opacity-80 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${style.wrap} ${!notif.read ? '' : 'opacity-60'}`}
    >
      <style.glyph aria-hidden className={`mt-0.5 h-4 w-4 shrink-0 ${style.icon}`} />
      <span className="min-w-0">
        <span className="block text-sm text-primary font-medium">{notif.title}</span>
        <span className="block text-[13px] text-on-surface-variant leading-snug">{notif.entityType === 'CHECKLIST_RUN' ? humanizePeriodKeys(notif.message) : notif.message}</span>
      </span>
    </button>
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
  onMarkAllRead,
  title = 'Notificaciones y alertas',
}: {
  /** Lista de un solo tipo (lista de gerencia): su nombre como título. */
  title?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notifications: NotificationEvent[];
  onOpenNotification: (notification: NotificationEvent) => void;
  /** Marca como leídos los avisos sin leer de esta lista; sin él no hay botón. */
  onMarkAllRead?: (unreadIds: string[]) => void;
}) {
  const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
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
                    onOpenChange(false);
                    onOpenNotification(notif);
                  }}
                />
              ))}
            </section>
          ))}
        </div>
        {onMarkAllRead && unreadIds.length > 0 && (
          <DialogFooter>
            <Button
              onClick={() => {
                onMarkAllRead(unreadIds);
                onOpenChange(false);
              }}
              className="min-h-[44px]"
            >
              Marcar todos como leídos
            </Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
