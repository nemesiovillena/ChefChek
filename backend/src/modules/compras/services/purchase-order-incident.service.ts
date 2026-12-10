import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { PrismaService } from "../../../common/services/prisma.service";
import { NotificationsService } from "../../core/notifications.service";

/** Qué ha ido mal con el producto. */
export const INCIDENT_KINDS = [
  "NO_LLEGADO",
  "CANTIDAD",
  "MAL_ESTADO",
  "EQUIVOCADO",
  "OTRO",
] as const;
/** Qué se ha acordado con el proveedor. */
export const INCIDENT_RESOLUTIONS = [
  "LO_TRAEN",
  "ABONO",
  "DEVUELTO",
  "OTRA",
] as const;

export type IncidentKind = (typeof INCIDENT_KINDS)[number];
export type IncidentResolution = (typeof INCIDENT_RESOLUTIONS)[number];

const KIND_LABELS: Record<IncidentKind, string> = {
  NO_LLEGADO: "no ha llegado",
  CANTIDAD: "cantidad incorrecta",
  MAL_ESTADO: "mal estado",
  EQUIVOCADO: "producto equivocado",
  OTRO: "otro problema",
};
const RESOLUTION_LABELS: Record<IncidentResolution, string> = {
  LO_TRAEN: "lo traen más tarde",
  ABONO: "abono",
  DEVUELTO: "devuelto, no recibido",
  OTRA: "otra solución",
};

/** Días que una incidencia puede seguir abierta antes de avisar. */
const OPEN_INCIDENT_REMINDER_DAYS = 2;

export interface CreateIncidentInput {
  productIds: string[];
  kind: IncidentKind;
  resolution: IncidentResolution | null;
  note: string | null;
  photoUrl: string | null;
}

export interface UpdateIncidentInput {
  resolution?: IncidentResolution | null;
  close?: boolean;
  resolutionNote?: string | null;
}

export function isIncidentKind(value: unknown): value is IncidentKind {
  return INCIDENT_KINDS.includes(value as IncidentKind);
}

export function isIncidentResolution(
  value: unknown,
): value is IncidentResolution {
  return INCIDENT_RESOLUTIONS.includes(value as IncidentResolution);
}

/**
 * Incidencias de un pedido con su solución. A diferencia del antiguo
 * «Pedido erróneo» (solo un texto en el historial), quedan ABIERTAS hasta
 * que alguien las cierra, se ven en el pedido y en la lista de pedidos, y
 * avisan si llevan días sin cerrarse. Cada cambio deja también un evento en
 * el historial del pedido.
 */
@Injectable()
export class PurchaseOrderIncidentService {
  private readonly logger = new Logger(PurchaseOrderIncidentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async create(
    tenantId: string,
    orderId: string,
    userId: string | undefined,
    input: CreateIncidentInput,
  ) {
    const order = await this.prisma.purchaseOrder.findFirst({
      where: { id: orderId, tenantId },
      select: {
        id: true,
        lines: {
          select: { productId: true, product: { select: { name: true } } },
        },
      },
    });
    if (!order) {
      throw new NotFoundException("Pedido no encontrado");
    }
    const productIds = [...new Set(input.productIds)];
    const nameById = new Map(
      order.lines.map((l) => [l.productId, l.product.name]),
    );
    const foreign = productIds.filter((id) => !nameById.has(id));
    if (foreign.length > 0) {
      throw new BadRequestException(
        "Solo se pueden elegir productos de este pedido.",
      );
    }
    if (productIds.length === 0 && !input.note) {
      throw new BadRequestException(
        "Elige el producto o describe qué ha ido mal.",
      );
    }

    // Una fila por producto: cada uno se cierra por su cuenta (uno llega
    // mañana, otro se abona). Sin producto = incidencia general del pedido.
    const targets: (string | null)[] =
      productIds.length > 0 ? productIds : [null];
    const productNames = productIds.map((id) => nameById.get(id)!);
    await this.prisma.$transaction([
      ...targets.map((productId) =>
        this.prisma.purchaseOrderIncident.create({
          data: {
            tenantId,
            orderId,
            productId,
            kind: input.kind,
            resolution: input.resolution,
            note: input.note,
            photoUrl: input.photoUrl,
            createdBy: userId,
          },
        }),
      ),
      this.prisma.purchaseOrderEvent.create({
        data: {
          orderId,
          type: "INCIDENT_REPORTED",
          userId,
          payload: {
            description: describeIncident(
              productNames,
              input.kind,
              input.resolution,
              input.note,
            ),
            photoUrl: input.photoUrl,
          },
        },
      }),
    ]);
  }

  async update(
    tenantId: string,
    orderId: string,
    incidentId: string,
    userId: string | undefined,
    input: UpdateIncidentInput,
  ) {
    const incident = await this.prisma.purchaseOrderIncident.findFirst({
      where: { id: incidentId, orderId, tenantId },
      include: { product: { select: { name: true } } },
    });
    if (!incident) {
      throw new NotFoundException("Incidencia no encontrada");
    }
    if (incident.status === "RESUELTA") {
      throw new BadRequestException("La incidencia ya está cerrada.");
    }

    const resolution =
      input.resolution !== undefined ? input.resolution : incident.resolution;
    const subject = incident.product?.name ?? "Pedido";
    const description = input.close
      ? `${subject}: cerrada${input.resolutionNote ? ` (${input.resolutionNote})` : ""}`
      : `${subject}: solución cambiada a ${resolution ? RESOLUTION_LABELS[resolution as IncidentResolution] : "sin decidir"}`;

    await this.prisma.$transaction([
      this.prisma.purchaseOrderIncident.update({
        where: { id: incident.id },
        data: {
          resolution,
          ...(input.close
            ? {
                status: "RESUELTA",
                resolvedAt: new Date(),
                resolvedBy: userId,
                resolutionNote: input.resolutionNote ?? null,
              }
            : // Nueva solución = nuevo plazo antes de volver a avisar.
              { reminderSentAt: null }),
        },
      }),
      this.prisma.purchaseOrderEvent.create({
        data: {
          orderId,
          type: input.close ? "INCIDENT_RESOLVED" : "INCIDENT_UPDATED",
          userId,
          payload: { description },
        },
      }),
    ]);
  }

  /**
   * Avisa una vez de las incidencias que siguen abiertas tras
   * OPEN_INCIDENT_REMINDER_DAYS (el «lo traen mañana» que nunca llega).
   * Un aviso por pedido; la marca se borra si cambia la solución.
   */
  @Cron(CronExpression.EVERY_DAY_AT_9AM)
  async remindOpenIncidents(): Promise<void> {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - OPEN_INCIDENT_REMINDER_DAYS);
    const stale = await this.prisma.purchaseOrderIncident.findMany({
      where: {
        status: "ABIERTA",
        reminderSentAt: null,
        updatedAt: { lte: cutoff },
        order: { deletedAt: null },
      },
      include: {
        product: { select: { name: true } },
        order: {
          select: {
            orderNumber: true,
            supplier: { select: { name: true } },
          },
        },
      },
    });

    const byOrder = new Map<string, typeof stale>();
    for (const incident of stale) {
      byOrder.set(incident.orderId, [
        ...(byOrder.get(incident.orderId) ?? []),
        incident,
      ]);
    }
    for (const [orderId, incidents] of byOrder) {
      const { order, tenantId } = incidents[0];
      const products = incidents
        .map((i) => i.product?.name ?? "pedido")
        .join(", ");
      try {
        await this.notificationsService.createNotification(tenantId, {
          type: "OPEN_ORDER_INCIDENT",
          severity: "WARNING",
          // «Pide tu atención» agrupa por este título y enseña lo que va
          // tras los dos puntos.
          title: `Incidencia de pedido sin cerrar: ${order.orderNumber} (${order.supplier.name})`,
          message: `${order.orderNumber} (${order.supplier.name}): ${products} lleva ${OPEN_INCIDENT_REMINDER_DAYS}+ días pendiente. Reclama al proveedor o ciérrala si ya está resuelta.`,
          entityType: "PURCHASE_ORDER",
          entityId: orderId,
        });
        await this.prisma.purchaseOrderIncident.updateMany({
          where: { id: { in: incidents.map((i) => i.id) } },
          data: { reminderSentAt: new Date() },
        });
      } catch (error) {
        // Un pedido que falla no debe frenar los avisos del resto.
        this.logger.error(
          `Fallo avisando incidencias del pedido ${orderId}: ${error instanceof Error ? error.message : error}`,
        );
      }
    }
  }
}

/** Texto del historial: «Padrón: no ha llegado → abono. Nota». */
function describeIncident(
  productNames: string[],
  kind: IncidentKind,
  resolution: IncidentResolution | null,
  note: string | null,
): string {
  const subject = productNames.length > 0 ? productNames.join(", ") : "Pedido";
  const solution = resolution ? ` → ${RESOLUTION_LABELS[resolution]}` : "";
  return `${subject}: ${KIND_LABELS[kind]}${solution}${note ? `. ${note}` : ""}`;
}
