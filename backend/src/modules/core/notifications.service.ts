import { Injectable, Logger } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { PrismaService } from "../../common/services/prisma.service";
import { WebSocketService } from "../../websocket/websocket.service";
import { NotificationEvent } from "../../websocket/types/events";

/** Proveedores de un artículo con precios tan distintos que algún formato estará mal. */
export const DOUBTFUL_OFFER_FORMAT_ALERT_TYPE = "DOUBTFUL_OFFER_FORMAT";

/**
 * Alert `type` values that carry monetary figures (€) in their message and must
 * be hidden from roles without the `recipes.cost` section.
 */
export const COST_ALERT_TYPES: ReadonlySet<string> = new Set([
  "PRICE_CHANGE",
  "PRICE_AGREEMENT_DEVIATION",
  DOUBTFUL_OFFER_FORMAT_ALERT_TYPE,
]);

export const SERVER_BACKUP_ALERT_TYPE = "SERVER_BACKUP";
/** Copias en la cuenta del restaurante: fallos y cambios de configuración. */
export const BACKUP_DESTINATION_ALERT_TYPE = "BACKUP_DESTINATION";
/** Alguien ficha la entrada un día que figura de cierre (SICTED sin hojas). */
export const SICTED_CLOSED_DAY_PUNCH_ALERT_TYPE = "SICTED_CLOSED_DAY_PUNCH";

/**
 * Tipos de `Alert` reservados a OWNER/ADMIN. `Alert` es común a todo el
 * restaurante, así que todo lector de la tabla debe excluirlos para los demás.
 */
export const MANAGER_ONLY_ALERT_TYPES: readonly string[] = [
  SERVER_BACKUP_ALERT_TYPE,
  BACKUP_DESTINATION_ALERT_TYPE,
  SICTED_CLOSED_DAY_PUNCH_ALERT_TYPE,
  DOUBTFUL_OFFER_FORMAT_ALERT_TYPE,
];

const MANAGER_ROLES: UserRole[] = [UserRole.OWNER, UserRole.ADMIN];

export function canSeeManagerAlerts(role: string | undefined): boolean {
  return MANAGER_ROLES.some((managerRole) => managerRole === role);
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly websocketService: WebSocketService,
  ) {}

  async createNotification(
    tenantId: string,
    data: {
      title: string;
      message: string;
      type: string;
      severity?: string;
      userId?: string;
      entityType?: string;
      entityId?: string;
    },
  ) {
    // Alert es tenant-wide: no tiene columna userId, así que data.userId solo
    // se usa para createdBy (auditoría de quién generó la alerta), nunca como
    // destinatario. Bug preexistente detectado 2026-07-15: mapeo correcto,
    // mismo patrón que appcc.service.ts.
    const notification = await this.prisma.alert.create({
      data: {
        tenantId,
        type: data.type,
        alertType: data.type,
        title: data.title,
        severity: data.severity || "INFO",
        message: data.message,
        createdBy: data.userId || "system",
        entityType: data.entityType,
        entityId: data.entityId,
      },
    });

    // No debe abortar la creación de la alerta si el broadcast en vivo falla
    // (la fila en BD ya es la fuente de verdad; la campana la recogerá igual
    // en el próximo GET /alerts).
    try {
      await this.emitLive(
        {
          id: notification.id,
          type: (data.severity || "INFO") as NotificationEvent["type"],
          title: notification.title ?? data.type,
          message: notification.message,
          createdAt: notification.createdAt,
          tenantId,
          entityType: notification.entityType ?? undefined,
          entityId: notification.entityId ?? undefined,
        },
        data.type,
      );
    } catch (err) {
      this.logger.warn(
        `Error emitiendo notificación por WebSocket: ${err.message}`,
      );
    }

    return {
      success: true,
      data: notification,
      message: "Notification created successfully",
    };
  }

  /** Los avisos reservados van usuario a usuario, nunca a la sala común. */
  private async emitLive(event: NotificationEvent, type: string) {
    if (!MANAGER_ONLY_ALERT_TYPES.includes(type)) {
      this.websocketService.broadcastNotification(event);
      return;
    }
    const managers = await this.prisma.user.findMany({
      where: {
        tenantId: event.tenantId,
        isActive: true,
        deletedAt: null,
        role: { in: MANAGER_ROLES },
      },
      select: { id: true },
    });
    for (const { id } of managers) {
      this.websocketService.sendNotificationToUser(id, event);
    }
  }

  /** Notificación compartida de cambio de precio (albaranes, albarán manual, edición manual en Artículos). */
  async notifyPriceChange(
    tenantId: string,
    productName: string,
    oldPrice: number,
    newPrice: number,
    percentageChange: number,
    productId?: string,
    /** Solo cuando la comparación es con el mismo proveedor (cargos sin stock). */
    supplierName?: string,
  ): Promise<void> {
    const direction = newPrice > oldPrice ? "aumentado" : "disminuido";
    const severity = percentageChange > 25 ? "ERROR" : "WARNING";

    await this.createNotification(tenantId, {
      // Semantic type so no-cost roles can filter it out (COST_ALERT_TYPES).
      type: "PRICE_CHANGE",
      severity,
      title: `Cambio de precio: ${productName}`,
      message: `${supplierName ? `${supplierName}: precio` : "Precio"} ${direction} ${Math.abs(percentageChange).toFixed(1)}%. De ${oldPrice.toFixed(2)}€ a ${newPrice.toFixed(2)}€.`,
      ...(productId ? { entityType: "PRODUCT", entityId: productId } : {}),
    });
  }

  /** Notificación compartida de retraso de producción (ver ProductionService.checkForDelays) — reutiliza la campana en vez de una UI de alertas propia del módulo de producción. */
  async notifyProductionDelay(
    tenantId: string,
    orderNumber: string,
    orderTitle: string,
    status: "DELAYED" | "CRITICAL",
    orderId?: string,
  ): Promise<void> {
    const alertType = status === "CRITICAL" ? "ERROR" : "WARNING";
    const label = status === "CRITICAL" ? "muy retrasada" : "retrasada";

    await this.createNotification(tenantId, {
      type: alertType,
      title: `Retraso en producción: ${orderTitle}`,
      message: `La orden ${orderNumber} (${orderTitle}) está ${label}.`,
      severity: alertType,
      ...(orderId ? { entityType: "PRODUCTION_ORDER", entityId: orderId } : {}),
    });
  }

  async getUserNotifications(
    tenantId: string,
    userId?: string,
    limit: number = 50,
    excludeCostAlerts = false,
    includeManagerAlerts = false,
    unreadOnly = false,
  ) {
    const where: any = { tenantId };

    // Lista de gerencia: cuenta y agrupa todos los avisos sin leer.
    if (unreadOnly) {
      where.isRead = false;
    }

    if (!includeManagerAlerts) {
      where.type = { notIn: [...MANAGER_ONLY_ALERT_TYPES] };
    }

    if (userId) {
      where.userId = userId;
    }

    if (excludeCostAlerts) {
      // Hide price/cost alerts from roles without `recipes.cost`. Matches both
      // the semantic type (new alerts) and the title prefix (historical rows).
      where.NOT = {
        OR: [
          { type: { in: [...COST_ALERT_TYPES] } },
          { title: { startsWith: "Cambio de precio" } },
          { title: { startsWith: "Desviación de precio" } },
        ],
      };
    }

    const notifications = await this.prisma.alert.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    return {
      success: true,
      data: notifications,
      message: "Notifications retrieved successfully",
    };
  }

  async markAsRead(notificationId: string, tenantId: string) {
    const existing = await this.prisma.alert.findFirst({
      where: { id: notificationId, tenantId },
    });

    if (!existing) {
      throw new Error("Notification not found");
    }

    const notification = await this.prisma.alert.update({
      where: { id: notificationId },
      data: { isRead: true, readAt: new Date() },
    });

    return {
      success: true,
      data: notification,
      message: "Notification marked as read",
    };
  }

  /**
   * Marca varios avisos como leídos en una sola escritura. Solo toca los del
   * tenant y los que siguen sin leer (no reescribe el readAt de los ya leídos);
   * los ids ajenos o inexistentes se ignoran sin error.
   */
  async markManyAsRead(ids: string[], tenantId: string) {
    if (ids.length === 0) {
      return { success: true, data: { count: 0 } };
    }
    const { count } = await this.prisma.alert.updateMany({
      where: { id: { in: ids }, tenantId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { success: true, data: { count } };
  }

  async sendBulkNotifications(
    tenantId: string,
    data: {
      title: string;
      message: string;
      type: string;
      severity?: string;
      userRoles?: string[];
    },
  ) {
    // Encontrar usuarios del tenant con los roles especificados
    const where: any = { tenantId, isActive: true };

    if (data.userRoles && data.userRoles.length > 0) {
      where.role = { in: data.userRoles };
    }

    const users = await this.prisma.user.findMany({
      where,
      select: { id: true },
    });

    // Crear notificación para cada usuario
    const notifications = await Promise.all(
      users.map((user) =>
        this.createNotification(tenantId, {
          ...data,
          userId: user.id,
        }),
      ),
    );

    return {
      success: true,
      data: {
        count: notifications.length,
        notifications,
      },
      message: `Sent ${notifications.length} notifications successfully`,
    };
  }
}
