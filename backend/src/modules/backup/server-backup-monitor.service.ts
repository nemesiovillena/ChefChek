import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Cron } from "@nestjs/schedule";
import { BunnyStorageService } from "../../common/bunny/bunny-storage.service";
import { PrismaService } from "../../common/services/prisma.service";
import {
  NotificationsService,
  SERVER_BACKUP_ALERT_TYPE,
} from "../core/notifications.service";
import {
  SERVER_DUMPS_FOLDER,
  ServerBackupReport,
  ServerBackupState,
  evaluateServerBackups,
} from "./server-backup-status.util";

const CACHE_MS = 5 * 60 * 1000;
const SIGNAL_TIMEOUT_MS = 10_000;
const HISTORY_LIMIT = 30;
/** Un corte breve de Bunny no avisa: hacen falta varias horas seguidas. */
export const UNAVAILABLE_CHECKS_BEFORE_ALERT = 3;

type NotifiableState = Exclude<ServerBackupState, "DISABLED">;

const MESSAGES: Record<
  NotifiableState,
  { severity: string; title: string; message: string }
> = {
  OK: {
    severity: "INFO",
    title: "Copias de seguridad: todo correcto",
    message:
      "La última copia del servidor es reciente y tiene un tamaño normal.",
  },
  MISSING: {
    severity: "ERROR",
    title: "No se encuentra ninguna copia del servidor",
    message: "No hay copias de la base de datos. Avisa al soporte de ChefChek.",
  },
  STALE: {
    severity: "ERROR",
    title: "Falta la copia del servidor",
    message:
      "La última copia de la base de datos tiene más de 8 horas. Avisa al soporte de ChefChek.",
  },
  SMALL: {
    severity: "ERROR",
    title: "Copia del servidor más pequeña de lo normal",
    message:
      "La última copia de la base de datos podría estar incompleta. Avisa al soporte de ChefChek.",
  },
  UNAVAILABLE: {
    severity: "WARNING",
    title: "No se pueden comprobar las copias",
    message:
      "El almacenamiento de las copias no responde desde hace varias horas. No significa que falten copias.",
  },
};

/**
 * Vigila los volcados del servidor, uno cada 6 h. No puede avisar si se cae el servidor
 * entero: de eso se encarga el vigilante externo, al que aquí solo se le
 * comunica que una copia falta o es anómala.
 */
@Injectable()
export class ServerBackupMonitorService {
  private readonly logger = new Logger(ServerBackupMonitorService.name);
  private cached: { at: number; report: Promise<ServerBackupReport> } | null =
    null;
  private unavailableChecks = 0;
  private lastSignal: string | null = null;
  private running = false;

  constructor(
    private readonly bunny: BunnyStorageService,
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  /** Resumen para el restaurante: sin tamaños ni historial de la BD común. */
  async getSummary() {
    const { state, checkedAt, lastGoodAt } = await this.getReport();
    return { state, checkedAt, lastGoodAt };
  }

  /** Detalle para SUPERADMIN, sin nombres de archivo ni rutas. */
  async getHistory() {
    const report = await this.getReport();
    return { ...report, copies: report.copies.slice(0, HISTORY_LIMIT) };
  }

  // Minuto 45: el volcado sale a las 03:30 UTC y se revisa un cuarto de hora después.
  @Cron("45 * * * *")
  async runCheck(): Promise<void> {
    // Fuera de producción no hay volcado diario: avisaría siempre de que falta.
    if (
      process.env.NODE_ENV !== "production" ||
      !this.bunny.backupsEnabled ||
      this.running
    ) {
      return;
    }
    this.running = true;
    try {
      const report = await this.refresh();
      if (report.state === "DISABLED") {
        return;
      }
      if (report.state === "UNAVAILABLE") {
        this.unavailableChecks += 1;
        if (this.unavailableChecks < UNAVAILABLE_CHECKS_BEFORE_ALERT) {
          return;
        }
      } else {
        this.unavailableChecks = 0;
        // Antes que la campana: si la BD falla, el vigilante externo se entera.
        await this.signalExternalMonitor(report);
      }
      await this.notifyTenants(report.state);
    } catch (error) {
      this.logger.error(
        `Falló la revisión de las copias (${errorName(error)})`,
      );
    } finally {
      this.running = false;
    }
  }

  private getReport(): Promise<ServerBackupReport> {
    if (this.cached && Date.now() - this.cached.at < CACHE_MS) {
      return this.cached.report;
    }
    return this.refresh();
  }

  private refresh(): Promise<ServerBackupReport> {
    const report = this.readReport();
    this.cached = { at: Date.now(), report };
    return report;
  }

  /** Nunca rechaza: un fallo de Bunny es el estado UNAVAILABLE. */
  private async readReport(): Promise<ServerBackupReport> {
    const empty = { checkedAt: new Date(), lastGoodAt: null, copies: [] };
    if (!this.bunny.backupsEnabled) {
      return { ...empty, state: "DISABLED" };
    }
    try {
      const files = await this.bunny.listBackupFolder(SERVER_DUMPS_FOLDER);
      return evaluateServerBackups(files, new Date());
    } catch (error) {
      this.logger.warn(
        `No se pudo leer la lista de copias (${errorName(error)})`,
      );
      return { ...empty, state: "UNAVAILABLE" };
    }
  }

  private async notifyTenants(state: NotifiableState): Promise<void> {
    const tenants = await this.prisma.tenant.findMany({
      where: { isActive: true, deletedAt: null },
      select: { id: true },
    });
    for (const { id } of tenants) {
      try {
        await this.notifyTenant(id, state);
      } catch (error) {
        // El fallo de un restaurante no deja sin aviso a los demás.
        this.logger.error(
          `No se pudo avisar al tenant ${id} (${errorName(error)})`,
        );
      }
    }
  }

  /**
   * El último aviso guardado dice en qué estado quedó el restaurante: solo se
   * avisa si cambia, también después de reiniciar el backend.
   */
  private async notifyTenant(
    tenantId: string,
    state: NotifiableState,
  ): Promise<void> {
    const last = await this.prisma.alert.findFirst({
      where: { tenantId, type: SERVER_BACKUP_ALERT_TYPE },
      orderBy: { createdAt: "desc" },
      select: { entityId: true },
    });
    const lastState = last?.entityId ?? "OK";
    // No poder comprobarlo no cierra ni sustituye una incidencia ya avisada.
    if (
      lastState === state ||
      (state === "UNAVAILABLE" && lastState !== "OK")
    ) {
      return;
    }
    await this.notifications.createNotification(tenantId, {
      type: SERVER_BACKUP_ALERT_TYPE,
      ...MESSAGES[state],
      entityType: SERVER_BACKUP_ALERT_TYPE,
      entityId: state,
    });
  }

  /**
   * Comunica la anomalía una vez por copia y estado; si falla, reintenta a la
   * hora siguiente. No envía datos y la dirección nunca se registra: quien la
   * tenga puede falsear el estado de las copias.
   */
  private async signalExternalMonitor(
    report: ServerBackupReport,
  ): Promise<void> {
    if (report.state === "OK") {
      this.lastSignal = null;
      return;
    }
    const url = this.config.get<string>("BACKUP_MONITOR_FAIL_URL");
    const signal = `${report.state}:${report.copies[0]?.createdAt.toISOString() ?? ""}`;
    if (!url || signal === this.lastSignal) {
      return;
    }
    if (!url.startsWith("https://")) {
      this.logger.error("BACKUP_MONITOR_FAIL_URL debe empezar por https://");
      return;
    }
    try {
      const res = await fetch(url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(SIGNAL_TIMEOUT_MS),
      });
      if (res.ok) {
        this.lastSignal = signal;
      } else {
        this.logger.error(`El vigilante externo respondió ${res.status}`);
      }
    } catch (error) {
      this.logger.error(
        `No se pudo avisar al vigilante externo (${errorName(error)})`,
      );
    }
  }
}

/** Solo el tipo: el mensaje de un error de red puede incluir la dirección. */
function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "error";
}
