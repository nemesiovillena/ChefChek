import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { Prisma, PushDeliveryStatus, PushSubscription } from "@prisma/client";
import { randomUUID } from "crypto";
import { PrismaService } from "../../../common/services/prisma.service";
import { TeamIncidentsService } from "../../turnos/services/team-incidents.service";
import {
  PersonalAlert,
  buildPersonalAlerts,
  composeMessage,
} from "../utils/personal-alerts.util";
import { PushAccessService } from "./push-access.service";
import { PushResult, PushSenderService } from "./push-sender.service";
import { PushSubscriptionsService } from "./push-subscriptions.service";

const MINUTE_MS = 60_000;
/** Un hecho más viejo no se avisa: evita avalanchas tras una parada o una activación. */
export const MAX_ALERT_AGE_MS = 120 * MINUTE_MS;
export const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 5 * MINUTE_MS;
/** Pasado este tiempo, el hecho ya no se puede avisar y su control sobra. */
const DELIVERY_RETENTION_MS = 30 * 24 * 60 * MINUTE_MS;

const RESULT_STATUS: Record<
  Exclude<PushResult["status"], "GONE">,
  PushDeliveryStatus
> = {
  SENT: PushDeliveryStatus.SENT,
  RETRY: PushDeliveryStatus.RETRY,
  FAILED: PushDeliveryStatus.FAILED,
  UNKNOWN: PushDeliveryStatus.UNKNOWN,
};

/**
 * Avisa en el móvil de las incidencias nuevas. Los hechos se recalculan en
 * cada pasada, así que lo ya resuelto no se avisa. Ante la duda no se repite:
 * se prefiere perder un aviso a duplicarlo, y la lista lo sigue mostrando.
 */
@Injectable()
export class PushDispatchService {
  private readonly logger = new Logger(PushDispatchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: PushSenderService,
    private readonly access: PushAccessService,
    private readonly subscriptions: PushSubscriptionsService,
    private readonly incidents: TeamIncidentsService,
  ) {}

  @Cron(CronExpression.EVERY_5_MINUTES)
  async runTick(now: Date = new Date()): Promise<void> {
    if (!this.sender.alertsEnabled) {
      return;
    }
    const devices = await this.prisma.pushSubscription.findMany();
    const byTenant = new Map<string, PushSubscription[]>();
    for (const device of devices) {
      byTenant.set(device.tenantId, [
        ...(byTenant.get(device.tenantId) ?? []),
        device,
      ]);
    }
    for (const [tenantId, tenantDevices] of byTenant) {
      try {
        await this.processTenant(tenantId, tenantDevices, now);
      } catch (error) {
        // El fallo de un restaurante no deja sin avisos a los demás. Solo el
        // tipo de error: el mensaje podría llevar datos personales.
        this.logger.error(
          `Avisos push: falló el tenant ${tenantId} (${error instanceof Error ? error.name : "error"})`,
        );
      }
    }
    await this.prisma.pushDelivery.deleteMany({
      where: {
        createdAt: { lt: new Date(now.getTime() - DELIVERY_RETENTION_MS) },
      },
    });
  }

  private async processTenant(
    tenantId: string,
    devices: PushSubscription[],
    now: Date,
  ): Promise<void> {
    // Sin nadie autorizado no se calculan las incidencias.
    const userIds = [...new Set(devices.map((device) => device.userId))];
    const allowed = new Set<string>();
    for (const userId of userIds) {
      if (await this.access.canReceive(tenantId, userId)) {
        allowed.add(userId);
      }
    }
    if (allowed.size === 0) {
      return;
    }
    const alerts = buildPersonalAlerts(
      await this.incidents.getOverview(tenantId, now),
      now,
    );
    for (const device of devices) {
      if (allowed.has(device.userId)) {
        await this.processDevice(device, alerts, now);
      }
    }
  }

  private async processDevice(
    device: PushSubscription,
    alerts: PersonalAlert[],
    now: Date,
  ): Promise<void> {
    const preferences = await this.access.getPreferences(
      device.tenantId,
      device.userId,
    );
    const oldest = Math.max(
      now.getTime() - MAX_ALERT_AGE_MS,
      device.createdAt.getTime(),
    );
    const candidates = alerts.filter(
      (alert) => preferences[alert.category] && alert.since.getTime() >= oldest,
    );
    const claimed = await this.claim(
      device.id,
      candidates.map((alert) => alert.key),
      now,
    );
    if (claimed.length === 0) {
      return;
    }
    const keys = new Set(claimed);
    // Se vuelve a comprobar justo antes de enviar: calcular y reservar lleva
    // tiempo, y en ese rato se pudo retirar la autorización.
    const result: PushResult = (await this.access.canReceive(
      device.tenantId,
      device.userId,
    ))
      ? await this.subscriptions.deliver(
          device,
          composeMessage(candidates.filter((alert) => keys.has(alert.key))),
        )
      : { status: "FAILED" };
    if (result.status === "GONE") {
      return; // El dispositivo se ha borrado y, con él, sus reservas.
    }
    const retryMs =
      result.status === "RETRY"
        ? Math.max(RETRY_DELAY_MS, (result.retryAfterSeconds ?? 0) * 1000)
        : null;
    await this.prisma.pushDelivery.updateMany({
      where: {
        subscriptionId: device.id,
        factKey: { in: claimed },
        status: PushDeliveryStatus.CLAIMED,
      },
      data: {
        status: RESULT_STATUS[result.status],
        nextAttemptAt: retryMs ? new Date(now.getTime() + retryMs) : null,
      },
    });
  }

  /**
   * Reserva de una vez los hechos aún no avisados a este dispositivo, o los
   * que toca reintentar, y devuelve solo los que se ha quedado esta pasada.
   * Dos pasadas simultáneas nunca reservan el mismo.
   */
  private async claim(
    subscriptionId: string,
    factKeys: string[],
    now: Date,
  ): Promise<string[]> {
    if (factKeys.length === 0) {
      return [];
    }
    const ids = factKeys.map(() => randomUUID());
    // Las columnas guardan la hora en UTC sin zona. Sin esta conversión, la
    // fecha se movería según la zona horaria con que esté configurada la BD.
    const nowUtc = Prisma.sql`(${now}::timestamptz AT TIME ZONE 'UTC')`;
    const rows = await this.prisma.$queryRaw<{ factKey: string }[]>`
      INSERT INTO "push_deliveries"
        ("id", "subscriptionId", "factKey", "status", "attempts", "createdAt", "updatedAt")
      SELECT fact.id, ${subscriptionId}, fact.key, 'CLAIMED'::"PushDeliveryStatus", 1, ${nowUtc}, ${nowUtc}
      FROM unnest(${ids}::text[], ${factKeys}::text[]) AS fact(id, key)
      ON CONFLICT ("subscriptionId", "factKey") DO UPDATE
        SET "status" = 'CLAIMED'::"PushDeliveryStatus",
            "attempts" = "push_deliveries"."attempts" + 1,
            "updatedAt" = ${nowUtc}
        WHERE "push_deliveries"."status" = 'RETRY'::"PushDeliveryStatus"
          AND "push_deliveries"."attempts" < ${MAX_ATTEMPTS}
          AND "push_deliveries"."nextAttemptAt" <= ${nowUtc}
      RETURNING "factKey"`;
    return rows.map((row) => row.factKey);
  }
}
