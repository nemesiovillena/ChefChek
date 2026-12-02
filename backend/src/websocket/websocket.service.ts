import { Injectable, Logger } from "@nestjs/common";
import { WebSocketGateway } from "./websocket.gateway";
import {
  OrderEvent,
  ProductionEvent,
  ProductionTaskEvent,
  ProductionAlertEvent,
  StockAlertEvent,
  StockEvent,
  QRScanEvent,
  MenuEvent,
  NotificationEvent,
  NotificationSignal,
  OrderSignal,
} from "./types/events";

/**
 * Lo que sale por el socket. Las salas reúnen a todo el tenant (o a quien pida
 * unirse), así que nunca llevan textos, precios ni datos de pedidos: el
 * cliente recarga por la API, que aplica los permisos de cada rol.
 */
function toNotificationSignal(event: NotificationEvent): NotificationSignal {
  return { id: event.id, createdAt: event.createdAt };
}

function toOrderSignal(order: OrderEvent): OrderSignal {
  return { id: order.id, status: order.status, createdAt: order.createdAt };
}

@Injectable()
export class WebSocketService {
  private readonly logger = new Logger(WebSocketService.name);

  constructor(private readonly gateway: WebSocketGateway) {}

  /**
   * Avisa de que la presencia ha cambiado (un fichaje o una corrección).
   * Sin datos de la persona: quien gestiona vuelve a pedir la lista por la
   * API, que sí comprueba permisos. Un fallo aquí nunca rompe el fichaje.
   */
  notifyCheckInPresenceChanged(tenantId: string) {
    try {
      this.gateway.broadcastToTenant(tenantId, "checkInPresenceChanged", {
        at: new Date().toISOString(),
      });
    } catch (error) {
      this.logger.warn(
        `No se pudo avisar del cambio de presencia: ${error instanceof Error ? error.message : error}`,
      );
    }
  }

  // Order Events
  broadcastOrderCreated(order: OrderEvent) {
    this.gateway.broadcastToKitchen(
      order.tenantId,
      "orderCreated",
      toOrderSignal(order),
    );
    this.broadcastNotification({
      id: `notification-${order.id}-${Date.now()}`,
      type: "INFO",
      title: "Nueva orden creada",
      message: `Orden #${order.orderNumber} de ${order.supplierName}`,
      data: { orderId: order.id, orderNumber: order.orderNumber },
      actionUrl: `/orders/${order.id}`,
      createdAt: new Date(),
      tenantId: order.tenantId,
    } as NotificationEvent);
  }

  broadcastOrderUpdated(order: OrderEvent) {
    this.gateway.broadcastToKitchen(
      order.tenantId,
      "orderUpdated",
      toOrderSignal(order),
    );
    this.gateway.broadcastToDashboard(
      order.tenantId,
      "orderUpdated",
      toOrderSignal(order),
    );
  }

  broadcastOrderApproved(order: OrderEvent) {
    this.gateway.broadcastToKitchen(
      order.tenantId,
      "orderApproved",
      toOrderSignal(order),
    );
    this.broadcastNotification({
      id: `notification-${order.id}-${Date.now()}`,
      type: "SUCCESS",
      title: "Orden aprobada",
      message: `Orden #${order.orderNumber} aprobada`,
      data: { orderId: order.id, orderNumber: order.orderNumber },
      actionUrl: `/orders/${order.id}`,
      createdAt: new Date(),
      tenantId: order.tenantId,
    } as NotificationEvent);
  }

  broadcastOrderRejected(order: OrderEvent) {
    this.gateway.broadcastToKitchen(
      order.tenantId,
      "orderRejected",
      toOrderSignal(order),
    );
    this.broadcastNotification({
      id: `notification-${order.id}-${Date.now()}`,
      type: "WARNING",
      title: "Orden rechazada",
      message: `Orden #${order.orderNumber} rechazada`,
      data: { orderId: order.id, orderNumber: order.orderNumber },
      actionUrl: `/orders/${order.id}`,
      createdAt: new Date(),
      tenantId: order.tenantId,
    } as NotificationEvent);
  }

  // Production Events
  broadcastProductionOrderCreated(productionOrder: ProductionEvent) {
    this.gateway.broadcastToKitchen(
      productionOrder.tenantId,
      "productionOrderCreated",
      productionOrder,
    );
    this.gateway.broadcastToDashboard(
      productionOrder.tenantId,
      "productionOrderCreated",
      productionOrder,
    );
  }

  broadcastProductionOrderUpdated(productionOrder: ProductionEvent) {
    this.gateway.broadcastToKitchen(
      productionOrder.tenantId,
      "productionOrderUpdated",
      productionOrder,
    );
    this.gateway.broadcastToDashboard(
      productionOrder.tenantId,
      "productionOrderUpdated",
      productionOrder,
    );
  }

  broadcastProductionTaskCompleted(task: ProductionTaskEvent) {
    this.gateway.broadcastToKitchen(
      task.tenantId,
      "productionTaskCompleted",
      task,
    );
    this.gateway.broadcastToDashboard(
      task.tenantId,
      "productionTaskCompleted",
      task,
    );
  }

  broadcastProductionAlert(alert: ProductionAlertEvent) {
    this.gateway.broadcastToKitchen(alert.tenantId, "productionAlert", alert);
    this.gateway.broadcastToDashboard(alert.tenantId, "productionAlert", alert);

    if (alert.severity === "CRITICAL") {
      this.broadcastNotification({
        id: `notification-${alert.id}-${Date.now()}`,
        type: "ERROR",
        title: "Alerta de producción crítica",
        message: alert.message,
        data: {
          alertId: alert.id,
          taskId: alert.taskId,
          recipeName: alert.recipeName,
        },
        actionUrl: `/production`,
        createdAt: new Date(),
        tenantId: alert.tenantId,
      } as NotificationEvent);
    }
  }

  // Stock Events
  broadcastStockLow(alert: StockAlertEvent) {
    this.gateway.broadcastToDashboard(alert.tenantId, "stockLow", alert);
    this.broadcastNotification({
      id: `notification-${alert.id}-${Date.now()}`,
      type: "WARNING",
      title: "Stock bajo",
      message: `${alert.productName} tiene stock bajo (${alert.currentQuantity} / ${alert.minimumStock})`,
      data: { productId: alert.productId, productName: alert.productName },
      actionUrl: `/products/${alert.productId}`,
      createdAt: new Date(),
      tenantId: alert.tenantId,
    } as NotificationEvent);
  }

  broadcastStockCritical(alert: StockAlertEvent) {
    this.gateway.broadcastToKitchen(alert.tenantId, "stockCritical", alert);
    this.gateway.broadcastToDashboard(alert.tenantId, "stockCritical", alert);
    this.broadcastNotification({
      id: `notification-${alert.id}-${Date.now()}`,
      type: "ERROR",
      title: "Stock crítico",
      message: `${alert.productName} está sin stock (${alert.currentQuantity})`,
      data: { productId: alert.productId, productName: alert.productName },
      actionUrl: `/products/${alert.productId}`,
      createdAt: new Date(),
      tenantId: alert.tenantId,
    } as NotificationEvent);
  }

  broadcastStockUpdated(stock: StockEvent) {
    this.gateway.broadcastToDashboard(stock.tenantId, "stockUpdated", stock);
  }

  // Digital Menu Events
  broadcastQRScan(scan: QRScanEvent) {
    this.gateway.broadcastToDashboard(scan.tenantId, "qrScan", scan);
  }

  broadcastMenuUpdated(menu: MenuEvent) {
    this.gateway.broadcastToTenant(menu.tenantId, "menuUpdated", menu);
  }

  broadcastMenuPublished(menu: MenuEvent) {
    this.gateway.broadcastToTenant(menu.tenantId, "menuPublished", menu);
    this.broadcastNotification({
      id: `notification-${menu.id}-${Date.now()}`,
      type: "SUCCESS",
      title: "Menú publicado",
      message: `Menú "${menu.name}" está ahora disponible`,
      data: { menuId: menu.id, menuName: menu.name },
      actionUrl: `/menus/${menu.id}`,
      createdAt: new Date(),
      tenantId: menu.tenantId,
    } as NotificationEvent);
  }

  // General Notifications
  broadcastNotification(notification: NotificationEvent) {
    this.gateway.broadcastToTenant(
      notification.tenantId,
      "notification",
      toNotificationSignal(notification),
    );
  }

  sendNotificationToUser(userId: string, notification: NotificationEvent) {
    this.gateway.sendToUser(
      userId,
      "notification",
      toNotificationSignal(notification),
    );
  }

  broadcastError(tenantId: string, error: { message: string; code?: string }) {
    this.gateway.broadcastToTenant(tenantId, "error", error);
  }
}
