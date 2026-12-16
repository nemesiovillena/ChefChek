'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bell } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useConfirm } from '@/contexts/confirm.context';
import { humanizePeriodKeys } from '@/lib/sicted-types';
import { resolveNotificationRoute } from '@/lib/notification-routes';
import { relativeTimeWithDate } from '@/lib/relative-time';
import type { useWebSocketNotifications } from '@/hooks/use-websocket';

type HeaderNotification = ReturnType<typeof useWebSocketNotifications>['notifications'][number];

interface HeaderNotificationsProps {
  notifications: HeaderNotification[];
  unreadCount: number;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
}

const LINK_BUTTON = 'min-h-[44px] px-2 text-sm text-secondary underline-offset-4 hover:underline';

/** Campana de notificaciones de la cabecera, en todos los anchos. */
export function HeaderNotifications({ notifications, unreadCount, markAsRead, markAllAsRead }: HeaderNotificationsProps) {
  const router = useRouter();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [showRead, setShowRead] = useState(false);

  const visible = (showRead ? notifications : notifications.filter((n) => !n.read)).slice(0, showRead ? 20 : 8);

  const openNotification = (notif: HeaderNotification) => {
    markAsRead(notif.id);
    const route = resolveNotificationRoute(notif.entityType, notif.entityId);
    if (route) {
      setOpen(false);
      router.push(route);
    }
  };

  // Misma política que la tarjeta de avisos del inicio: se pregunta antes de
  // marcar todo, porque los avisos leídos dejan de salir.
  const confirmMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.read).length;
    if (unread === 0) return;
    const accepted = await confirm({
      title: `¿Marcar ${unread === 1 ? 'el aviso' : `los ${unread} avisos`} como ${unread === 1 ? 'leído' : 'leídos'}?`,
      description: 'Dejarán de salir en el inicio. Se pueden volver a ver con «Incluir leídas».',
      confirmText: 'Marcar como leídos',
    });
    if (accepted) markAllAsRead();
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={unreadCount > 0 ? `Notificaciones, ${unreadCount} sin leer` : 'Notificaciones'}
            className="relative flex h-11 w-11 items-center justify-center rounded-md text-on-surface-variant hover:bg-on-surface/10 hover:text-on-surface"
          />
        }
      >
        <Bell aria-hidden className="h-[22px] w-[22px]" />
        {unreadCount > 0 && (
          <span
            aria-hidden
            className="absolute right-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-error px-1 text-[11px] font-bold text-on-error"
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-1rem))] p-0">
        <div className="flex items-center justify-between gap-2 border-b border-border py-1 pl-4 pr-2">
          <h2 className="text-sm font-semibold text-on-surface">Notificaciones</h2>
          <div className="flex items-center">
            <button type="button" onClick={confirmMarkAllRead} className={LINK_BUTTON}>
              Marcar todas
            </button>
            <button type="button" onClick={() => setShowRead((prev) => !prev)} className={LINK_BUTTON}>
              {showRead ? 'Solo no leídas' : 'Incluir leídas'}
            </button>
          </div>
        </div>
        {visible.length === 0 ? (
          <p className="p-4 text-center text-sm text-on-surface-variant">
            {showRead ? 'No hay notificaciones.' : 'No hay notificaciones sin leer.'}
          </p>
        ) : (
          <ul className="max-h-[min(24rem,60vh)] overflow-y-auto">
            {visible.map((notif) => (
              <li key={notif.id} className="border-b border-border last:border-b-0">
                <button
                  type="button"
                  onClick={() => openNotification(notif)}
                  className={`block w-full px-4 py-3 text-left hover:bg-on-surface/5 ${notif.read ? '' : 'bg-surface-container-low'}`}
                >
                  <span className="flex items-start gap-2">
                    {!notif.read && <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-secondary" />}
                    <span className="min-w-0">
                      {!notif.read && <span className="sr-only">Sin leer: </span>}
                      <span className="block text-sm font-medium text-on-surface">{notif.title}</span>
                      <span className="mt-0.5 block text-sm leading-snug text-on-surface-variant">
                        {notif.entityType === 'CHECKLIST_RUN' ? humanizePeriodKeys(notif.message) : notif.message}
                      </span>
                      <span className="mt-1 block text-xs text-on-surface-variant">
                        {relativeTimeWithDate(notif.createdAt)}
                      </span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
