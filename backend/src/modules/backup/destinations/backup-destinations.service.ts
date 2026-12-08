import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { BackupDestinationProvider } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../../../common/services/prisma.service";
import { BunnyStorageService } from "../../../common/bunny/bunny-storage.service";
import {
  decryptSecret,
  encryptSecret,
} from "../../../common/utils/encryption.util";
import {
  encryptForRecipient,
  generateBackupKeyPair,
  isBackupRecipient,
  recoveryKeyFileContent,
} from "./backup-encryption.util";
import { BackupDestinationAlertsService } from "./backup-destination-alerts.service";
import {
  BUNNY_STORAGE_REGIONS,
  TenantBunnyError,
  TenantBunnyStorageClient,
  isBunnyRegion,
  isValidZoneName,
  sha256Hex,
} from "./tenant-bunny-storage.client";

/** Salt propio: un secreto filtrado de otro módulo no sirve para este. */
export const BUNNY_DESTINATION_SECRET_SALT =
  "chefchek-backup-destination-bunny";
const RECENT_UPLOADS = 10;

export interface ConnectBunnyInput {
  region: string;
  zoneName: string;
  password?: string;
  alertEmail?: string | null;
}

/** Configuración de las copias en la cuenta del propio restaurante. */
@Injectable()
export class BackupDestinationsService {
  private readonly logger = new Logger(BackupDestinationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bunny: BunnyStorageService,
    private readonly alerts: BackupDestinationAlertsService,
  ) {}

  /** Estado para la pantalla. Nunca incluye contraseñas ni permisos. */
  async getOverview(tenantId: string, googleDriveAvailable = false) {
    const [key, destinations, uploads, totals] = await Promise.all([
      this.prisma.backupEncryptionKey.findUnique({ where: { tenantId } }),
      this.prisma.backupDestination.findMany({ where: { tenantId } }),
      this.prisma.backupDestinationUpload.findMany({
        where: { tenantId },
        orderBy: { createdAt: "desc" },
        take: RECENT_UPLOADS,
      }),
      this.prisma.backupDestinationUpload.groupBy({
        by: ["provider"],
        where: { tenantId, status: "COMPLETED" },
        _sum: { sizeBytes: true },
        _count: true,
      }),
    ]);
    const describe = (provider: BackupDestinationProvider) => {
      const destination = destinations.find((d) => d.provider === provider);
      if (!destination) {
        return null;
      }
      const total = totals.find((t) => t.provider === provider);
      return {
        region: destination.region,
        zoneName: destination.zoneName,
        alertEmail: destination.alertEmail,
        running: Boolean(destination.runningSince),
        lastAttemptAt: destination.lastAttemptAt?.toISOString() ?? null,
        lastSuccessAt: destination.lastSuccessAt?.toISOString() ?? null,
        lastError: destination.lastError,
        connectedAt: destination.createdAt.toISOString(),
        uploadedTotal: {
          count: total?._count ?? 0,
          bytes: (total?._sum.sizeBytes ?? BigInt(0)).toString(),
        },
      };
    };
    return {
      regions: Object.entries(BUNNY_STORAGE_REGIONS).map(([id, r]) => ({
        id,
        label: r.label,
      })),
      key: {
        recipient: key?.confirmedAt ? key.recipient : null,
        confirmedAt: key?.confirmedAt?.toISOString() ?? null,
        pending: Boolean(key?.pendingRecipient),
      },
      bunny: describe("BUNNY"),
      googleDrive: describe("GOOGLE_DRIVE"),
      googleDriveAvailable,
      running: destinations.some((d) => Boolean(d.runningSince)),
      uploads: uploads.map((u) => ({
        id: u.id,
        provider: u.provider,
        status: u.status,
        trigger: u.trigger,
        sizeBytes: u.sizeBytes?.toString() ?? null,
        fileName: u.storageKey?.split("/").pop() ?? null,
        errorMessage: u.errorMessage,
        createdAt: u.createdAt.toISOString(),
        completedAt: u.completedAt?.toISOString() ?? null,
      })),
    };
  }

  /**
   * Crea una clave nueva, pendiente hasta que el restaurante confirme que la
   * ha guardado. La privada solo viaja en esta respuesta.
   */
  async createKey(tenantId: string, userId: string | null, replace: boolean) {
    const current = await this.prisma.backupEncryptionKey.findUnique({
      where: { tenantId },
    });
    if (current?.confirmedAt && !replace) {
      throw new BadRequestException(
        "Ya hay una clave. Para cambiarla, confirma que quieres sustituirla.",
      );
    }
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true },
    });
    const pair = await generateBackupKeyPair();
    const now = new Date();
    await this.prisma.backupEncryptionKey.upsert({
      where: { tenantId },
      create: {
        tenantId,
        pendingRecipient: pair.recipient,
        pendingCreatedAt: now,
        updatedBy: userId,
      },
      update: {
        pendingRecipient: pair.recipient,
        pendingCreatedAt: now,
        updatedBy: userId,
      },
    });
    return {
      recipient: pair.recipient,
      recoveryKey: pair.identity,
      fileContent: recoveryKeyFileContent(pair, tenant?.name ?? "", now),
    };
  }

  async confirmKey(tenantId: string, userId: string | null, recipient: string) {
    const current = await this.prisma.backupEncryptionKey.findUnique({
      where: { tenantId },
    });
    if (
      !isBackupRecipient(recipient) ||
      !current?.pendingRecipient ||
      current.pendingRecipient !== recipient
    ) {
      throw new BadRequestException(
        "La clave no coincide con la que se acaba de crear. Vuelve a crearla.",
      );
    }
    const replaced = Boolean(current.confirmedAt);
    await this.prisma.$transaction([
      this.prisma.backupEncryptionKey.update({
        where: { tenantId },
        data: {
          recipient,
          confirmedAt: new Date(),
          pendingRecipient: null,
          pendingCreatedAt: null,
          updatedBy: userId,
        },
      }),
      // El paquete de imágenes subido va cifrado con la clave anterior, que
      // quizá se perdió: la próxima copia lo vuelve a subir con la nueva.
      this.prisma.backupDestination.updateMany({
        where: { tenantId },
        data: { filesFingerprint: null },
      }),
    ]);
    await this.alerts.configChanged(
      tenantId,
      userId,
      replaced ? "KEY_REPLACED" : "KEY_CREATED",
    );
  }

  /** Prueba la zona con una subida cifrada y, si funciona, la guarda. */
  async connectBunny(
    tenantId: string,
    userId: string | null,
    input: ConnectBunnyInput,
  ) {
    const region = input.region?.trim();
    const zoneName = input.zoneName?.trim();
    if (!region || !isBunnyRegion(region)) {
      throw new BadRequestException("Elige una región de la lista.");
    }
    if (!zoneName || !isValidZoneName(zoneName)) {
      throw new BadRequestException(
        "El nombre de la zona solo puede tener letras, números y guiones.",
      );
    }
    if (this.bunny.isChefChekZone(zoneName)) {
      throw new BadRequestException(
        "Esa zona es de ChefChek. Crea una zona propia en tu cuenta de Bunny.",
      );
    }
    const recipient = await this.requireRecipient(tenantId);
    await this.requireNoOtherDestination(tenantId, "BUNNY");
    const existing = await this.prisma.backupDestination.findUnique({
      where: { tenantId_provider: { tenantId, provider: "BUNNY" } },
    });
    const sameZone =
      existing?.region === region && existing.zoneName === zoneName;
    const password =
      input.password?.trim() ||
      (sameZone && existing ? this.readPassword(existing) : "");
    if (!password) {
      throw new BadRequestException("Escribe la contraseña de la zona.");
    }

    await this.probe(
      new TenantBunnyStorageClient({ region, zoneName, password }),
      recipient,
    );

    const alertEmail = input.alertEmail?.trim() || null;
    const data = {
      region,
      zoneName,
      secretEncrypted: encryptSecret(password, BUNNY_DESTINATION_SECRET_SALT),
      alertEmail,
      enabled: true,
      lastError: null,
      updatedBy: userId,
    };
    await this.prisma.backupDestination.upsert({
      where: { tenantId_provider: { tenantId, provider: "BUNNY" } },
      create: { tenantId, provider: "BUNNY", createdBy: userId, ...data },
      update: data,
    });
    // También el correo: quien lo cambie se quedaría con los avisos.
    const changedTarget =
      !existing ||
      !sameZone ||
      Boolean(input.password) ||
      existing.alertEmail !== alertEmail;
    if (changedTarget) {
      await this.alerts.configChanged(
        tenantId,
        userId,
        existing ? "BUNNY_CHANGED" : "BUNNY_CONNECTED",
      );
    }
  }

  /** Vuelve a probar la zona guardada, sin cambiar nada. */
  async testBunny(tenantId: string): Promise<void> {
    const destination = await this.requireDestination(tenantId);
    await this.probe(
      this.clientFor(destination),
      await this.requireRecipient(tenantId),
    );
  }

  /** Borra la contraseña guardada; las copias ya subidas siguen en Bunny. */
  async disconnectBunny(tenantId: string, userId: string | null) {
    const destination = await this.requireDestination(tenantId);
    // Antes de borrar: el correo de avisos se guarda en el propio destino.
    await this.alerts.configChanged(tenantId, userId, "BUNNY_DISCONNECTED");
    await this.prisma.backupDestination.delete({
      where: { id: destination.id },
    });
  }

  clientFor(destination: {
    region: string;
    zoneName: string;
    secretEncrypted: string;
  }): TenantBunnyStorageClient {
    if (!isBunnyRegion(destination.region)) {
      throw new TenantBunnyError("Región de Bunny no válida.");
    }
    return new TenantBunnyStorageClient({
      region: destination.region,
      zoneName: destination.zoneName,
      password: this.readPassword(destination),
    });
  }

  async requireRecipient(tenantId: string): Promise<string> {
    const key = await this.prisma.backupEncryptionKey.findUnique({
      where: { tenantId },
    });
    if (!key?.confirmedAt || !key.recipient) {
      throw new BadRequestException(
        "Antes de conectar, crea y guarda la clave de recuperación.",
      );
    }
    return key.recipient;
  }

  /**
   * Cada restaurante guarda sus copias en un único sitio: para cambiar, antes
   * se desconecta el otro (sus copias ya subidas se quedan donde están).
   */
  async requireNoOtherDestination(
    tenantId: string,
    provider: BackupDestinationProvider,
  ): Promise<void> {
    const other = await this.prisma.backupDestination.findFirst({
      where: { tenantId, provider: { not: provider } },
      select: { provider: true },
    });
    if (other) {
      const name = other.provider === "BUNNY" ? "Bunny" : "Google Drive";
      throw new BadRequestException(
        `Ya guardas las copias en ${name}. Desconéctalo antes de cambiar de sitio.`,
      );
    }
  }

  private async requireDestination(tenantId: string) {
    const destination = await this.prisma.backupDestination.findUnique({
      where: { tenantId_provider: { tenantId, provider: "BUNNY" } },
    });
    if (!destination) {
      throw new BadRequestException("No hay ninguna zona de Bunny conectada.");
    }
    return destination;
  }

  private readPassword(destination: { secretEncrypted: string }): string {
    try {
      return decryptSecret(
        destination.secretEncrypted,
        BUNNY_DESTINATION_SECRET_SALT,
      );
    } catch {
      // Sin detalles: el error de descifrado no debe acabar en ninguna respuesta.
      throw new BadRequestException(
        "No se pudo leer la contraseña guardada. Vuelve a escribirla.",
      );
    }
  }

  /**
   * Sube un archivo pequeño cifrado y lo vuelve a leer. No borra nada: la
   * prueba queda en la carpeta `chefchek-prueba-conexion/`.
   */
  private async probe(client: TenantBunnyStorageClient, recipient: string) {
    const content = await encryptForRecipient(
      Buffer.from(`Prueba de conexión de ChefChek ${new Date().toISOString()}`),
      recipient,
    );
    const key = `chefchek-prueba-conexion/${new Date().toISOString().slice(0, 10)}-${randomUUID()}.age`;
    try {
      const { sha256 } = await client.upload(key, content);
      const readBack = await client.download(key);
      if (sha256Hex(readBack) !== sha256) {
        throw new TenantBunnyError(
          "El archivo de prueba no coincide al leerlo de Bunny.",
        );
      }
    } catch (error) {
      if (error instanceof TenantBunnyError) {
        throw new BadRequestException(error.message);
      }
      this.logger.warn(
        `Prueba de Bunny fallida (${error instanceof Error ? error.name : "error"})`,
      );
      throw new BadRequestException("No se pudo comprobar la zona de Bunny.");
    }
  }
}
