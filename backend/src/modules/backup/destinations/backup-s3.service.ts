import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../../../common/services/prisma.service";
import {
  decryptSecret,
  encryptSecret,
} from "../../../common/utils/encryption.util";
import { encryptForRecipient } from "./backup-encryption.util";
import { BackupDestinationAlertsService } from "./backup-destination-alerts.service";
import { BackupDestinationsService } from "./backup-destinations.service";
import { sha256Hex } from "./tenant-bunny-storage.client";
import {
  S3StorageError,
  TenantS3StorageClient,
  isAllowedS3Host,
  isS3Service,
  isValidBucketName,
  s3HostFor,
} from "./tenant-s3-storage.client";

/** Salt propio: un secreto filtrado de otro módulo no sirve para este. */
export const S3_SECRET_SALT = "chefchek-backup-destination-s3";
const PROVIDER = "S3" as const;

export interface ConnectS3Input {
  service: string;
  region: string;
  accountId?: string;
  bucket: string;
  accessKeyId: string;
  /** Opcional solo si el bucket y el ID de la clave no cambian. */
  secretAccessKey?: string;
  alertEmail?: string | null;
}

interface S3Keys {
  accessKeyId: string;
  secretAccessKey: string;
}

/**
 * Almacenamiento compatible con S3 del restaurante (R2, Backblaze, Amazon…).
 * Se guarda: región en `region`, bucket en `zoneName`, host del proveedor en
 * `folderId` y las dos claves, cifradas, en `secretEncrypted`.
 */
@Injectable()
export class BackupS3Service {
  private readonly logger = new Logger(BackupS3Service.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly destinations: BackupDestinationsService,
    private readonly alerts: BackupDestinationAlertsService,
  ) {}

  /** Prueba el bucket con una subida cifrada y, si funciona, lo guarda. */
  async connect(
    tenantId: string,
    userId: string | null,
    input: ConnectS3Input,
  ): Promise<void> {
    const service = input.service?.trim();
    const region = input.region?.trim().toLowerCase();
    const bucket = input.bucket?.trim();
    const accessKeyId = input.accessKeyId?.trim();
    if (!service || !isS3Service(service)) {
      throw new BadRequestException("Elige un proveedor de la lista.");
    }
    const host = region
      ? s3HostFor(service, region, input.accountId?.trim().toLowerCase())
      : null;
    if (!host) {
      throw new BadRequestException(
        service === "r2"
          ? "Revisa el ID de la cuenta de Cloudflare (32 letras y números) y la región."
          : "Revisa la región: solo letras minúsculas, números y guiones.",
      );
    }
    if (!bucket || !isValidBucketName(bucket)) {
      throw new BadRequestException(
        "El nombre del bucket solo puede tener minúsculas, números, puntos y guiones.",
      );
    }
    if (!accessKeyId || accessKeyId.length > 128) {
      throw new BadRequestException("Escribe el ID de la clave de acceso.");
    }
    const recipient = await this.destinations.requireRecipient(tenantId);
    const existing = await this.prisma.backupDestination.findUnique({
      where: { tenantId_provider: { tenantId, provider: PROVIDER } },
    });
    const stored = existing ? this.tryReadKeys(existing.secretEncrypted) : null;
    const sameTarget =
      existing?.folderId === host &&
      existing.zoneName === bucket &&
      stored?.accessKeyId === accessKeyId;
    const secretAccessKey =
      input.secretAccessKey?.trim() ||
      (sameTarget && stored ? stored.secretAccessKey : "");
    if (!secretAccessKey) {
      throw new BadRequestException("Escribe la clave secreta.");
    }

    await this.probe(
      new TenantS3StorageClient({
        host,
        region: region!,
        bucket,
        accessKeyId,
        secretAccessKey,
      }),
      recipient,
    );

    const alertEmail = input.alertEmail?.trim() || null;
    const keys: S3Keys = { accessKeyId, secretAccessKey };
    const data = {
      region: region!,
      zoneName: bucket,
      folderId: host,
      secretEncrypted: encryptSecret(JSON.stringify(keys), S3_SECRET_SALT),
      alertEmail,
      enabled: true,
      lastError: null,
      updatedBy: userId,
    };
    await this.prisma.backupDestination.upsert({
      where: { tenantId_provider: { tenantId, provider: PROVIDER } },
      create: { tenantId, provider: PROVIDER, createdBy: userId, ...data },
      update: data,
    });
    // También el correo: quien lo cambie se quedaría con los avisos.
    const changed =
      !existing ||
      !sameTarget ||
      Boolean(input.secretAccessKey) ||
      existing.alertEmail !== alertEmail;
    if (changed) {
      await this.alerts.configChanged(
        tenantId,
        userId,
        existing ? "S3_CHANGED" : "S3_CONNECTED",
      );
    }
  }

  /** Vuelve a probar el bucket guardado, sin cambiar nada. */
  async test(tenantId: string): Promise<void> {
    const destination = await this.requireDestination(tenantId);
    await this.probe(
      this.clientFor(destination),
      await this.destinations.requireRecipient(tenantId),
    );
  }

  /** Borra las claves guardadas; las copias siguen en su bucket. */
  async disconnect(tenantId: string, userId: string | null): Promise<void> {
    const destination = await this.requireDestination(tenantId);
    // Antes de borrar: el correo de avisos se guarda en el propio destino.
    await this.alerts.configChanged(tenantId, userId, "S3_DISCONNECTED");
    await this.prisma.backupDestination.delete({
      where: { id: destination.id },
    });
  }

  clientFor(destination: {
    region: string;
    zoneName: string;
    folderId: string | null;
    secretEncrypted: string;
  }): TenantS3StorageClient {
    const host = destination.folderId ?? "";
    if (!isAllowedS3Host(host)) {
      throw new S3StorageError("Proveedor de almacenamiento no admitido.");
    }
    return new TenantS3StorageClient({
      host,
      region: destination.region,
      bucket: destination.zoneName,
      ...this.readKeys(destination.secretEncrypted),
    });
  }

  private async requireDestination(tenantId: string) {
    const destination = await this.prisma.backupDestination.findUnique({
      where: { tenantId_provider: { tenantId, provider: PROVIDER } },
    });
    if (!destination) {
      throw new BadRequestException(
        "No hay ningún almacenamiento S3 conectado.",
      );
    }
    return destination;
  }

  private readKeys(secretEncrypted: string): S3Keys {
    const keys = this.tryReadKeys(secretEncrypted);
    if (keys) {
      return keys;
    }
    throw new BadRequestException(
      "No se pudieron leer las claves guardadas. Vuelve a escribirlas.",
    );
  }

  /** Sin detalles: el error de descifrado no debe acabar en ninguna respuesta. */
  private tryReadKeys(secretEncrypted: string): S3Keys | null {
    try {
      const keys = JSON.parse(decryptSecret(secretEncrypted, S3_SECRET_SALT));
      return keys?.accessKeyId && keys?.secretAccessKey ? keys : null;
    } catch {
      return null;
    }
  }

  /**
   * Sube un archivo pequeño cifrado y lo vuelve a leer. No borra nada: así
   * basta con claves que solo escriben y leen (sin permiso para borrar).
   */
  private async probe(
    client: TenantS3StorageClient,
    recipient: string,
  ): Promise<void> {
    const content = await encryptForRecipient(
      Buffer.from(`Prueba de conexión de ChefChek ${new Date().toISOString()}`),
      recipient,
    );
    const key = `chefchek-prueba-conexion/${new Date().toISOString().slice(0, 10)}-${randomUUID()}.age`;
    try {
      const { sha256 } = await client.upload(key, content);
      const readBack = await client.download(key);
      if (sha256Hex(readBack) !== sha256) {
        throw new S3StorageError(
          "El archivo de prueba no coincide al leerlo del almacenamiento.",
        );
      }
    } catch (error) {
      if (error instanceof S3StorageError) {
        throw new BadRequestException(error.message);
      }
      this.logger.warn(
        `Prueba de S3 fallida (${error instanceof Error ? error.name : "error"})`,
      );
      throw new BadRequestException("No se pudo comprobar el almacenamiento.");
    }
  }
}
