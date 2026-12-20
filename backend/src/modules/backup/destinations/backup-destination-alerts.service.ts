import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../../common/services/prisma.service";
import {
  BACKUP_DESTINATION_ALERT_TYPE,
  NotificationsService,
} from "../../core/notifications.service";
import { MailService } from "../../mail/mail.service";

export type DestinationConfigChange =
  | "KEY_CREATED"
  | "KEY_REPLACED"
  | "BUNNY_CONNECTED"
  | "BUNNY_CHANGED"
  | "BUNNY_DISCONNECTED"
  | "DRIVE_CONNECTED"
  | "DRIVE_CHANGED"
  | "DRIVE_DISCONNECTED"
  | "DROPBOX_CONNECTED"
  | "DROPBOX_CHANGED"
  | "DROPBOX_DISCONNECTED"
  | "S3_CONNECTED"
  | "S3_CHANGED"
  | "S3_DISCONNECTED";

export type DestinationProvider = "BUNNY" | "GOOGLE_DRIVE" | "DROPBOX" | "S3";

const PROVIDER_LABEL: Record<DestinationProvider, string> = {
  BUNNY: "vuestro Bunny",
  GOOGLE_DRIVE: "vuestro Google Drive",
  DROPBOX: "vuestro Dropbox",
  S3: "vuestro almacenamiento S3",
};

const CONFIG_MESSAGES: Record<
  DestinationConfigChange,
  { title: string; message: string }
> = {
  KEY_CREATED: {
    title: "Clave de las copias creada",
    message:
      "Se ha creado la clave de recuperación de las copias en vuestra cuenta.",
  },
  KEY_REPLACED: {
    title: "Clave de las copias cambiada",
    message:
      "Las copias nuevas usan otra clave. Conservad también la anterior: sin ella no se leen las copias antiguas.",
  },
  BUNNY_CONNECTED: {
    title: "Copias conectadas a vuestro Bunny",
    message: "Desde esta noche, la copia diaria se guarda también en Bunny.",
  },
  BUNNY_CHANGED: {
    title: "Destino de las copias cambiado",
    message:
      "Se ha cambiado la zona o la contraseña de Bunny donde se guardan las copias.",
  },
  BUNNY_DISCONNECTED: {
    title: "Copias desconectadas de Bunny",
    message:
      "Las copias ya no se guardan en vuestro Bunny. Las que ya estaban allí no se han borrado.",
  },
  DRIVE_CONNECTED: {
    title: "Copias conectadas a vuestro Google Drive",
    message:
      "Desde esta noche, la copia diaria se guarda también en Google Drive.",
  },
  DRIVE_CHANGED: {
    title: "Destino de las copias cambiado",
    message:
      "Se ha vuelto a conectar Google Drive, quizá con otra cuenta de Google.",
  },
  DRIVE_DISCONNECTED: {
    title: "Copias desconectadas de Google Drive",
    message:
      "Las copias ya no se guardan en vuestro Google Drive. Las que ya estaban allí no se han borrado.",
  },
  DROPBOX_CONNECTED: {
    title: "Copias conectadas a vuestro Dropbox",
    message: "Desde esta noche, la copia diaria se guarda también en Dropbox.",
  },
  DROPBOX_CHANGED: {
    title: "Destino de las copias cambiado",
    message: "Se ha vuelto a conectar Dropbox, quizá con otra cuenta.",
  },
  DROPBOX_DISCONNECTED: {
    title: "Copias desconectadas de Dropbox",
    message:
      "Las copias ya no se guardan en vuestro Dropbox. Las que ya estaban allí no se han borrado.",
  },
  S3_CONNECTED: {
    title: "Copias conectadas a vuestro almacenamiento S3",
    message:
      "Desde esta noche, la copia diaria se guarda también en vuestro bucket.",
  },
  S3_CHANGED: {
    title: "Destino de las copias cambiado",
    message:
      "Se ha cambiado el bucket o las claves del almacenamiento S3 donde se guardan las copias.",
  },
  S3_DISCONNECTED: {
    title: "Copias desconectadas del almacenamiento S3",
    message:
      "Las copias ya no se guardan en vuestro bucket. Las que ya estaban allí no se han borrado.",
  },
};

/**
 * Avisos de las copias en la cuenta del restaurante. Solo los ve gerencia
 * (OWNER/ADMIN): quien cambie el destino podría llevarse las copias.
 */
@Injectable()
export class BackupDestinationAlertsService {
  private readonly logger = new Logger(BackupDestinationAlertsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
  ) {}

  async configChanged(
    tenantId: string,
    userId: string | null,
    change: DestinationConfigChange,
  ): Promise<void> {
    const { title, message } = CONFIG_MESSAGES[change];
    await this.audit(tenantId, userId, change);
    const provider: DestinationProvider = change.startsWith("DRIVE_")
      ? "GOOGLE_DRIVE"
      : change.startsWith("DROPBOX_")
        ? "DROPBOX"
        : change.startsWith("S3_")
          ? "S3"
          : "BUNNY";
    await this.notify(tenantId, provider, title, message, "WARNING", userId);
  }

  async uploadFailed(
    tenantId: string,
    provider: DestinationProvider,
    reason: string,
  ): Promise<void> {
    await this.notify(
      tenantId,
      provider,
      `Falló la copia en ${PROVIDER_LABEL[provider]}`,
      `La copia de ChefChek sí se ha hecho; la de vuestra cuenta no. Motivo: ${reason}`,
      "ERROR",
      null,
    );
  }

  async uploadRecovered(
    tenantId: string,
    provider: DestinationProvider,
  ): Promise<void> {
    await this.notify(
      tenantId,
      provider,
      `Copia en ${PROVIDER_LABEL[provider]} restablecida`,
      "La copia de hoy se ha guardado bien en vuestra cuenta.",
      "SUCCESS",
      null,
    );
  }

  private async notify(
    tenantId: string,
    provider: DestinationProvider,
    title: string,
    message: string,
    severity: string,
    userId: string | null,
  ): Promise<void> {
    try {
      await this.notifications.createNotification(tenantId, {
        type: BACKUP_DESTINATION_ALERT_TYPE,
        severity,
        title,
        message,
        userId: userId ?? undefined,
        entityType: BACKUP_DESTINATION_ALERT_TYPE,
        // La campana solo enlaza avisos con entidad: aquí, el proveedor.
        entityId: provider,
      });
    } catch (error) {
      this.logger.warn(
        `No se pudo crear el aviso de copias: ${errorName(error)}`,
      );
    }
    await this.email(tenantId, title, message);
  }

  /** Solo si el restaurante indicó un correo y tiene su servidor de correo. */
  private async email(tenantId: string, subject: string, text: string) {
    const destination = await this.prisma.backupDestination.findFirst({
      where: { tenantId, alertEmail: { not: null } },
      select: { alertEmail: true },
    });
    if (!destination?.alertEmail) {
      return;
    }
    try {
      await this.mail.sendMail(tenantId, {
        to: destination.alertEmail,
        subject: `ChefChek: ${subject}`,
        text,
      });
    } catch (error) {
      this.logger.warn(
        `No se pudo enviar el correo de copias: ${errorName(error)}`,
      );
    }
  }

  private async audit(
    tenantId: string,
    userId: string | null,
    action: DestinationConfigChange,
  ): Promise<void> {
    if (!userId) {
      return;
    }
    try {
      await this.prisma.auditLog.create({
        data: {
          tenantId,
          userId,
          action: `BACKUP_DESTINATION_${action}`,
          entityType: "BackupDestination",
          entityId: tenantId,
        },
      });
    } catch (error) {
      this.logger.warn(`No se pudo registrar el cambio: ${errorName(error)}`);
    }
  }
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : "error";
}
