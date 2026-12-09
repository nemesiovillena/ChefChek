import { useEffect, useCallback, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/auth.context';
import { useAlerts } from './use-alerts';
import { useSectionAccess } from '@/features/modules/hooks/use-section-access';

/** Prefixes of price/cost alert titles hidden from roles without `recipes.cost`. */
const COST_ALERT_TITLE_PREFIXES = ['Cambio de precio', 'Desviación de precio'];
import {
  getWebSocketClient,
  type NotificationEvent,
  type OrderEvent,
  type ProductionTaskEvent,
  type ProductionAlertEvent,
  type StockAlertEvent,
  type StockEvent,
  type MenuEvent,
  type QRScanEvent,
} from '@/lib/websocket-client';

/**
 * Widen a typed event handler to the loose signature expected by
 * `WebSocketClient.off`. The client's `off` callback is typed as
 * `(...args: unknown[]) => void`, which is incompatible with specific
 * handlers like `(order: OrderEvent) => void` due to parameter contravariance.
 * This helper performs a safe reference-only widening so the same handler
 * instance passed to `on*` can be removed by reference from `off`.
 */
type OffHandler = (...args: unknown[]) => void;
function asOffHandler<T extends unknown[]>(handler: (...args: T) => void): OffHandler {
  return handler as OffHandler;
}

/**
 * Production alert as surfaced to consumers. The backend `ProductionAlertEvent`
 * carries `message`/`severity`/`type`; some consumers also read a `title`
 * field (falling back when absent), so it is modeled as optional here.
 */
interface ProductionAlertItem extends ProductionAlertEvent {
  title?: string;
}

/**
 * Stock alert as surfaced to consumers. The backend `StockAlertEvent` carries
 * `currentQuantity`/`minimumStock`; some consumers read legacy `quantity`/
 * `minimum` fields (falling back when absent), so they are modeled as optional.
 */
interface StockAlertItem extends StockAlertEvent {
  quantity?: number;
  minimum?: number;
}

/** Agrupa las ráfagas de avisos (p. ej. un albarán con muchos precios) en una recarga. */
const ALERTS_REFRESH_DELAY_MS = 500;

// Hook for managing WebSocket notifications
export function useWebSocketNotifications() {
  const auth = useAuth();
  const { isAuthenticated, sessionId } = auth;
  const { alerts, markAsRead: persistMarkAsRead, markManyAsRead: persistMarkManyAsRead } = useAlerts(50);
  const { canSee } = useSectionAccess();
  const canViewCostAlerts = canSee('recipes.cost');
  const queryClient = useQueryClient();
  // Overlay optimista de "leído": solo lo puebla el usuario al hacer click
  // (nunca un efecto), hasta que lo refleje el próximo GET /alerts.
  const [locallyReadIds, setLocallyReadIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isAuthenticated || !sessionId) {
      return;
    }

    // El aviso en vivo solo indica que hay que recargar GET /alerts, que es
    // quien decide qué ve cada usuario. Con `subscribe`, porque este efecto se ejecuta antes de
    // que AuthProvider abra el socket y `onNotification` no se engancharía.
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = getWebSocketClient(auth).subscribe('notification', () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        queryClient.invalidateQueries({ queryKey: ['alerts'] });
      }, ALERTS_REFRESH_DELAY_MS);
    });

    return () => {
      clearTimeout(refreshTimer);
      unsubscribe();
      setLocallyReadIds(new Set());
    };
  }, [auth, isAuthenticated, sessionId, queryClient]);

  // Alertas del servidor con el overlay optimista de lectura. Puramente
  // derivado del render — nada de esto vive en un efecto.
  const notifications = useMemo(
    () =>
      alerts
        .map(
          (a): NotificationEvent => ({
            id: a.id,
            type: a.type,
            title: a.title,
            message: a.message,
            createdAt: new Date(a.createdAt),
            tenantId: a.tenantId,
            read: a.read || locallyReadIds.has(a.id),
            timestamp: new Date(a.createdAt),
            entityType: a.entityType,
            entityId: a.entityId,
          }),
        )
        .filter(
          (n) =>
            canViewCostAlerts ||
            !COST_ALERT_TITLE_PREFIXES.some((p) => (n.title ?? '').startsWith(p)),
        )
        .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime()),
    [alerts, locallyReadIds, canViewCostAlerts],
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );

  const markAsRead = useCallback((notificationId: string) => {
    setLocallyReadIds((prev) => (prev.has(notificationId) ? prev : new Set(prev).add(notificationId)));
    persistMarkAsRead(notificationId).catch(() => {
      // Best-effort: si falla la persistencia, la campana sigue mostrando
      // "leído" localmente hasta el próximo refresh (no bloquea la UI).
    });
  }, [persistMarkAsRead]);

  /** Varios avisos de una vez (pueden no estar entre los 50 de la campana). */
  const markManyAsRead = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setLocallyReadIds((prev) => new Set([...prev, ...ids]));
    persistMarkManyAsRead(ids).catch(() => {});
  }, [persistMarkManyAsRead]);

  const markAllAsRead = useCallback(() => {
    markManyAsRead(notifications.filter((n) => !n.read).map((n) => n.id));
  }, [notifications, markManyAsRead]);

  return {
    notifications,
    unreadCount,
    markAsRead,
    markManyAsRead,
    markAllAsRead,
  };
}

// Hook for real-time orders
export function useRealTimeOrders() {
  const auth = useAuth();
  const { isAuthenticated, sessionId } = auth;
  const [lastOrder, setLastOrder] = useState<OrderEvent | null>(null);
  const [orderUpdates, setOrderUpdates] = useState<Array<{ type: 'created' | 'approved' | 'rejected'; order: OrderEvent; timestamp: Date }>>([]);

  useEffect(() => {
    if (!isAuthenticated || !sessionId) {
      return;
    }

    const wsClient = getWebSocketClient(auth);

    const orderCreatedHandler = (order: OrderEvent) => {
      setLastOrder(order);
      setOrderUpdates((prev) => [{ type: 'created' as const, order, timestamp: new Date() }, ...prev].slice(0, 50));
    };

    const orderApprovedHandler = (order: OrderEvent) => {
      setOrderUpdates((prev) => [{ type: 'approved' as const, order, timestamp: new Date() }, ...prev].slice(0, 50));
    };

    const orderRejectedHandler = (order: OrderEvent) => {
      setOrderUpdates((prev) => [{ type: 'rejected' as const, order, timestamp: new Date() }, ...prev].slice(0, 50));
    };

    wsClient.onOrderCreated(orderCreatedHandler);
    wsClient.onOrderApproved(orderApprovedHandler);
    wsClient.onOrderRejected(orderRejectedHandler);

    return () => {
      wsClient.off('orderCreated', asOffHandler(orderCreatedHandler));
      wsClient.off('orderApproved', asOffHandler(orderApprovedHandler));
      wsClient.off('orderRejected', asOffHandler(orderRejectedHandler));
    };
  }, [auth, isAuthenticated, sessionId]);

  return {
    lastOrder,
    orderUpdates,
    clearUpdates: () => setOrderUpdates([]),
  };
}

// Hook for real-time production updates
export function useRealTimeProduction() {
  const auth = useAuth();
  const { isAuthenticated, sessionId } = auth;
  const [productionUpdates, setProductionUpdates] = useState<Array<{ type: 'task_completed' | 'alert'; task?: ProductionTaskEvent; alert?: ProductionAlertItem; timestamp: Date }>>([]);
  const [alerts, setAlerts] = useState<ProductionAlertItem[]>([]);

  useEffect(() => {
    if (!isAuthenticated || !sessionId) {
      return;
    }

    const wsClient = getWebSocketClient(auth);

    const taskCompletedHandler = (task: ProductionTaskEvent) => {
      setProductionUpdates((prev) => [{ type: 'task_completed' as const, task, timestamp: new Date() }, ...prev].slice(0, 50));
    };

    const alertHandler = (alert: ProductionAlertEvent) => {
      if (alert.severity === 'CRITICAL') {
        setAlerts((prev) => [alert, ...prev].slice(0, 50));
      }
      setProductionUpdates((prev) => [{ type: 'alert' as const, alert, timestamp: new Date() }, ...prev].slice(0, 50));
    };

    wsClient.onProductionTaskCompleted(taskCompletedHandler);
    wsClient.onProductionAlert(alertHandler);

    return () => {
      wsClient.off('productionTaskCompleted', asOffHandler(taskCompletedHandler));
      wsClient.off('productionAlert', asOffHandler(alertHandler));
      setAlerts([]);
      setProductionUpdates([]);
    };
  }, [auth, isAuthenticated, sessionId]);

  return {
    productionUpdates,
    alerts,
    clearUpdates: () => {
      setProductionUpdates([]);
      setAlerts([]);
    },
  };
}

// Hook for real-time stock updates
export function useRealTimeStock() {
  const auth = useAuth();
  const { isAuthenticated, sessionId } = auth;
  const [stockAlerts, setStockAlerts] = useState<StockAlertItem[]>([]);
  const [stockUpdates, setStockUpdates] = useState<Array<{ type: 'critical' | 'updated'; alert?: StockAlertItem; stock?: StockEvent; timestamp: Date }>>([]);

  useEffect(() => {
    if (!isAuthenticated || !sessionId) {
      return;
    }

    const wsClient = getWebSocketClient(auth);

    const stockLowHandler = (alert: StockAlertEvent) => {
      setStockAlerts((prev) => [alert, ...prev].slice(0, 50));
    };

    const stockCriticalHandler = (alert: StockAlertEvent) => {
      setStockAlerts((prev) => [alert, ...prev].slice(0, 50));
      setStockUpdates((prev) => [{ type: 'critical' as const, alert, timestamp: new Date() }, ...prev].slice(0, 50));
    };

    const stockUpdatedHandler = (stock: StockEvent) => {
      setStockUpdates((prev) => [{ type: 'updated' as const, stock, timestamp: new Date() }, ...prev].slice(0, 50));
    };

    wsClient.onStockLow(stockLowHandler);
    wsClient.onStockCritical(stockCriticalHandler);
    wsClient.onStockUpdated(stockUpdatedHandler);

    return () => {
      wsClient.off('stockLow', asOffHandler(stockLowHandler));
      wsClient.off('stockCritical', asOffHandler(stockCriticalHandler));
      wsClient.off('stockUpdated', asOffHandler(stockUpdatedHandler));
      setStockAlerts([]);
      setStockUpdates([]);
    };
  }, [auth, isAuthenticated, sessionId]);

  return {
    stockAlerts,
    stockUpdates,
    clearUpdates: () => {
      setStockAlerts([]);
      setStockUpdates([]);
    },
  };
}

// Hook for real-time digital menu updates
export function useRealTimeDigitalMenu() {
  const auth = useAuth();
  const { isAuthenticated, sessionId } = auth;
  const [menuUpdates, setMenuUpdates] = useState<Array<{ type: 'published' | 'updated'; menu: MenuEvent; timestamp: Date }>>([]);
  const [qrScans, setQrScans] = useState<QRScanEvent[]>([]);

  useEffect(() => {
    if (!isAuthenticated || !sessionId) {
      return;
    }

    const wsClient = getWebSocketClient(auth);

    const menuPublishedHandler = (menu: MenuEvent) => {
      setMenuUpdates((prev) => [{ type: 'published' as const, menu, timestamp: new Date() }, ...prev].slice(0, 50));
    };

    const menuUpdatedHandler = (menu: MenuEvent) => {
      setMenuUpdates((prev) => [{ type: 'updated' as const, menu, timestamp: new Date() }, ...prev].slice(0, 50));
    };

    const qrScanHandler = (scan: QRScanEvent) => {
      setQrScans((prev) => [scan, ...prev].slice(0, 50));
    };

    wsClient.onMenuPublished(menuPublishedHandler);
    wsClient.onMenuUpdated(menuUpdatedHandler);
    wsClient.onQRScan(qrScanHandler);

    return () => {
      wsClient.off('menuPublished', asOffHandler(menuPublishedHandler));
      wsClient.off('menuUpdated', asOffHandler(menuUpdatedHandler));
      wsClient.off('qrScan', asOffHandler(qrScanHandler));
      setMenuUpdates([]);
      setQrScans([]);
    };
  }, [auth, isAuthenticated, sessionId]);

  return {
    menuUpdates,
    qrScans,
    clearUpdates: () => {
      setMenuUpdates([]);
      setQrScans([]);
    },
  };
}

// Hook to control WebSocket rooms
export function useWebSocketRooms() {
  const auth = useAuth();
  const { isAuthenticated, sessionId } = auth;

  const joinKitchen = useCallback(() => {
    if (isAuthenticated && sessionId) {
      const wsClient = getWebSocketClient(auth);
      wsClient.joinKitchen();
    }
  }, [auth, isAuthenticated, sessionId]);

  const joinDashboard = useCallback(() => {
    if (isAuthenticated && sessionId) {
      const wsClient = getWebSocketClient(auth);
      wsClient.joinDashboard();
    }
  }, [auth, isAuthenticated, sessionId]);

  const leaveRoom = useCallback(
    (room: string) => {
      if (isAuthenticated && sessionId) {
        const wsClient = getWebSocketClient(auth);
        wsClient.leaveRoom(room);
      }
    },
    [auth, isAuthenticated, sessionId]
  );

  return {
    joinKitchen,
    joinDashboard,
    leaveRoom,
  };
}
