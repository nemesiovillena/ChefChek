'use client';

import Link from 'next/link';
import { useCallback, useRef, useState } from 'react';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { useMountEffect } from '@/hooks/use-mount-effect';

type NotificationType = 'success' | 'error' | 'warning' | 'info';

export interface NotificationInput {
  type: NotificationType;
  title: string;
  message: string;
  /** Se queda hasta que se cierra. Los errores lo son siempre. */
  persistent?: boolean;
  /** Enlace para seguir desde el aviso (p. ej. volver a ver lo que se guardó). */
  action?: { label: string; href: string };
}

interface Notification extends NotificationInput {
  id: string;
}

interface WindowWithNotification extends Window {
  addNotification?: (notification: NotificationInput) => void;
}

/** Lo que tarda en irse un aviso que no es de error ni fijo. */
const AUTO_CLOSE_MS = 5000;
/** Con más avisos abiertos se cierra el más antiguo: no deben tapar la pantalla. */
const MAX_VISIBLE = 4;

const TYPE_STYLES: Record<NotificationType, { icon: LucideIcon; iconClass: string; border: string }> = {
  success: { icon: CircleCheck, iconClass: 'text-success', border: 'border-outline-variant' },
  info: { icon: Info, iconClass: 'text-on-surface-variant', border: 'border-outline-variant' },
  warning: { icon: TriangleAlert, iconClass: 'text-warning', border: 'border-warning/60' },
  error: { icon: CircleAlert, iconClass: 'text-error', border: 'border-error/60' },
};

// Un error se queda hasta que se lee y se cierra; el resto se va solo salvo
// que la pantalla pida dejarlo fijo.
const staysOpen = (n: NotificationInput) => n.persistent || n.type === 'error';

// Contador de módulo para ids estables sin llamar a Date.now durante el render.
let notificationCounter = 0;

function NotificationItem({ notification, onClose }: { notification: Notification; onClose: (id: string) => void }) {
  const { icon: Icon, iconClass, border } = TYPE_STYLES[notification.type];
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoClose = !staysOpen(notification);

  // El temporizador se para mientras el ratón o el foco están en el aviso,
  // para que dé tiempo a leerlo o a pulsar su enlace.
  const stop = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const start = useCallback(() => {
    if (!autoClose) return;
    stop();
    timer.current = setTimeout(() => onClose(notification.id), AUTO_CLOSE_MS);
  }, [autoClose, notification.id, onClose, stop]);

  useMountEffect(() => {
    start();
    return stop;
  });

  return (
    <div
      role={notification.type === 'error' ? 'alert' : 'status'}
      onMouseEnter={stop}
      onMouseLeave={start}
      onFocus={stop}
      onBlur={start}
      className={`pointer-events-auto flex items-start gap-3 rounded-lg border ${border} bg-surface-container-high py-2 pl-4 pr-1 text-on-surface shadow-lg`}
    >
      <Icon className={`mt-2.5 h-5 w-5 shrink-0 ${iconClass}`} strokeWidth={1.5} aria-hidden="true" />
      <div className="min-w-0 flex-1 py-2">
        <p className="text-sm font-semibold">{notification.title}</p>
        {notification.message && (
          <p className="mt-0.5 text-sm text-on-surface-variant">{notification.message}</p>
        )}
        {notification.action && (
          <Link
            href={notification.action.href}
            onClick={() => onClose(notification.id)}
            className="mt-1 inline-flex min-h-[44px] items-center text-sm font-medium underline underline-offset-4"
          >
            {notification.action.label}
          </Link>
        )}
      </div>
      <button
        type="button"
        onClick={() => onClose(notification.id)}
        aria-label="Cerrar aviso"
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-on-surface-variant hover:bg-on-surface/10 hover:text-on-surface active:bg-on-surface/15"
      >
        <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
      </button>
    </div>
  );
}

export function NotificationSystem() {
  const [notifications, setNotifications] = useState<Notification[]>([]);

  const removeNotification = useCallback((id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const addNotification = useCallback((notification: NotificationInput) => {
    notificationCounter += 1;
    const next: Notification = { ...notification, id: `notification-${notificationCounter}` };
    setNotifications((prev) => {
      // El mismo aviso repetido no se apila: sustituye al anterior.
      const others = prev.filter(
        (n) => n.type !== next.type || n.title !== next.title || n.message !== next.message,
      );
      return [next, ...others].slice(0, MAX_VISIBLE);
    });
  }, []);

  // Se expone en window para que cualquier pantalla pueda avisar (useNotification).
  useMountEffect(() => {
    (window as WindowWithNotification).addNotification = addNotification;
  });

  return (
    // En el móvil, abajo y por encima del menú inferior (al alcance del pulgar);
    // desde md, arriba a la derecha y bajo la cabecera, sin taparla.
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[60] flex flex-col-reverse gap-2 md:inset-x-auto md:bottom-auto md:right-4 md:top-[76px] md:w-96 md:flex-col"
    >
      {notifications.map((notification) => (
        <NotificationItem key={notification.id} notification={notification} onClose={removeNotification} />
      ))}
    </div>
  );
}

// Hook para avisar desde los componentes. En el servidor (prerender) no hay
// window: devuelve una función vacía. El aviso real existe en el cliente desde
// que NotificationSystem se monta y asigna window.addNotification.
export function useNotification() {
  if (typeof window === 'undefined') return () => {};
  return (window as WindowWithNotification).addNotification || (() => {});
}
