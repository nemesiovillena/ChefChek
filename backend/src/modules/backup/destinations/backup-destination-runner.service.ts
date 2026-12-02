import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { BackupDestination } from "@prisma/client";
import { PrismaService } from "../../../common/services/prisma.service";
import { BackupService } from "../backup.service";
import { encryptForRecipient } from "./backup-encryption.util";
import { BackupDestinationAlertsService } from "./backup-destination-alerts.service";
import { BackupDestinationsService } from "./backup-destinations.service";
import { TenantBunnyError } from "./tenant-bunny-storage.client";

export type DestinationRunTrigger = "SCHEDULED" | "MANUAL";

/** Más que la copia más lenta: pasado este tiempo, el bloqueo se considera huérfano. */
const LOCK_EXPIRES_MS = 2 * 60 * 60_000;
const RETRY_DELAYS_MS = [30_000, 2 * 60_000];

/**
 * Copia diaria en la cuenta de cada restaurante. Se hace la copia una vez, se
 * guarda primero en el Bunny de ChefChek (como cualquier otra) y después se
 * cifra y se sube a su zona. Si falla su zona, la de ChefChek ya está hecha.
 */
@Injectable()
export class BackupDestinationRunnerService {
  private readonly logger = new Logger(BackupDestinationRunnerService.name);
  private cronRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly backups: BackupService,
    private readonly destinations: BackupDestinationsService,
    private readonly alerts: BackupDestinationAlertsService,
  ) {}

  // De madrugada en España, después del volcado del servidor (03:30 UTC).
  @Cron("15 5 * * *", { timeZone: "Europe/Madrid" })
  async runScheduled(): Promise<void> {
    // Fuera de producción no se sube nada a cuentas de restaurantes.
    if (process.env.NODE_ENV !== "production" || this.cronRunning) {
      return;
    }
    this.cronRunning = true;
    try {
      const pending = await this.prisma.backupDestination.findMany({
        where: { enabled: true, tenant: { isActive: true, deletedAt: null } },
        select: { tenantId: true },
        orderBy: { createdAt: "asc" },
      });
      // Uno detrás de otro: exportar un restaurante usa bastante memoria.
      for (const { tenantId } of pending) {
        await this.runForTenant(tenantId, null, "SCHEDULED").catch((error) =>
          this.logger.error(
            `Copia en la cuenta del restaurante ${tenantId} fallida: ${errorName(error)}`,
          ),
        );
      }
    } finally {
      this.cronRunning = false;
    }
  }

  /** «Copiar ahora»: responde enseguida y la copia sigue en segundo plano. */
  async startManual(tenantId: string, userId: string | null): Promise<void> {
    const destination = await this.lock(tenantId);
    if (!destination) {
      throw new BadRequestException(
        "Ya hay una copia en curso o no hay ninguna zona conectada.",
      );
    }
    void this.runLocked(destination, userId, "MANUAL").catch((error) =>
      this.logger.error(`Copia manual fallida: ${errorName(error)}`),
    );
  }

  async runForTenant(
    tenantId: string,
    userId: string | null,
    trigger: DestinationRunTrigger,
  ): Promise<void> {
    const destination = await this.lock(tenantId);
    if (destination) {
      await this.runLocked(destination, userId, trigger);
    }
  }

  /** Bloqueo en BD: solo una copia a la vez por restaurante. */
  private async lock(tenantId: string): Promise<BackupDestination | null> {
    const now = new Date();
    const { count } = await this.prisma.backupDestination.updateMany({
      where: {
        tenantId,
        provider: "BUNNY",
        enabled: true,
        OR: [
          { runningSince: null },
          { runningSince: { lt: new Date(now.getTime() - LOCK_EXPIRES_MS) } },
        ],
      },
      data: { runningSince: now, lastAttemptAt: now },
    });
    if (count === 0) {
      return null;
    }
    return this.prisma.backupDestination.findUnique({
      where: { tenantId_provider: { tenantId, provider: "BUNNY" } },
    });
  }

  private async runLocked(
    destination: BackupDestination,
    userId: string | null,
    trigger: DestinationRunTrigger,
  ): Promise<void> {
    const { tenantId } = destination;
    const upload = await this.prisma.backupDestinationUpload.create({
      data: {
        tenantId,
        destinationId: destination.id,
        provider: "BUNNY",
        status: "RUNNING",
        trigger,
      },
    });
    try {
      const tenant = await this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { slug: true },
      });
      const recipient = await this.destinations.requireRecipient(tenantId);
      // Antes de exportar: si la contraseña guardada no se puede leer, no hay copia que subir.
      const client = this.destinations.clientFor(destination);
      const exported = await this.backups.exportTenantNow(
        tenantId,
        tenant?.slug ?? null,
        userId,
        trigger === "SCHEDULED" ? "AUTO_SCHEDULED" : "MANUAL",
        "Copia para la cuenta del restaurante",
      );
      const encrypted = await encryptForRecipient(exported.content, recipient);
      // Nombre con fecha y hora: nunca se sobrescribe una copia anterior.
      const month = new Date().toISOString().slice(0, 7);
      const storageKey = `chefchek-copias/${month}/${exported.filename}.age`;
      const { sha256 } = await withRetries(() =>
        client.upload(storageKey, encrypted),
      );
      await this.prisma.backupDestinationUpload.update({
        where: { id: upload.id },
        data: {
          status: "COMPLETED",
          backupId: exported.backupId,
          storageKey,
          sizeBytes: BigInt(encrypted.length),
          sha256,
          completedAt: new Date(),
        },
      });
      await this.release(destination.id, {
        lastSuccessAt: new Date(),
        lastError: null,
      });
      if (destination.lastError) {
        await this.alerts.uploadRecovered(tenantId);
      }
    } catch (error) {
      const reason = publicReason(error);
      await this.prisma.backupDestinationUpload.update({
        where: { id: upload.id },
        data: {
          status: "FAILED",
          errorMessage: reason,
          completedAt: new Date(),
        },
      });
      await this.release(destination.id, { lastError: reason });
      // Un aviso por racha de fallos, no uno cada noche.
      if (!destination.lastError) {
        await this.alerts.uploadFailed(tenantId, reason);
      }
      throw error;
    }
  }

  private async release(
    destinationId: string,
    data: { lastSuccessAt?: Date; lastError: string | null },
  ): Promise<void> {
    // updateMany: si se desconectó durante la copia, no hay nada que soltar.
    await this.prisma.backupDestination.updateMany({
      where: { id: destinationId },
      data: { ...data, runningSince: null },
    });
  }
}

/** Reintenta los cortos de red y los errores del servidor, no los de acceso. */
async function withRetries<T>(task: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      const status =
        error instanceof TenantBunnyError ? error.status : undefined;
      const retryable = status === undefined || status >= 500;
      if (!retryable || attempt >= RETRY_DELAYS_MS.length) {
        throw error;
      }
      await new Promise((resolve) =>
        setTimeout(resolve, RETRY_DELAYS_MS[attempt]),
      );
    }
  }
}

/** Texto que se guarda y se enseña: nunca cabeceras ni contraseñas. */
function publicReason(error: unknown): string {
  if (
    error instanceof TenantBunnyError ||
    error instanceof BadRequestException
  ) {
    return error.message;
  }
  return "No se pudo hacer la copia. Se volverá a intentar en la próxima copia.";
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "error";
}
