import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import { PrismaService } from "../../../common/services/prisma.service";
import {
  decryptSecret,
  encryptSecret,
} from "../../../common/utils/encryption.util";
import { encryptForRecipient } from "./backup-encryption.util";
import { BackupDestinationAlertsService } from "./backup-destination-alerts.service";
import { BackupDestinationsService } from "./backup-destinations.service";
import {
  GoogleDriveApp,
  GoogleDriveError,
  TenantGoogleDriveClient,
  buildGoogleAuthUrl,
  createPkcePair,
  driveFolderName,
  exchangeGoogleCode,
  googleDriveAppFromEnv,
  revokeGoogleToken,
} from "./tenant-google-drive.client";

/** Salt propio: un secreto filtrado de otro módulo no sirve para este. */
export const GOOGLE_DRIVE_SECRET_SALT = "chefchek-backup-destination-google";
const PROVIDER = "GOOGLE_DRIVE" as const;
/** Tiempo para volver de Google con el permiso. */
const STATE_TTL_MS = 10 * 60_000;

interface PendingConnection {
  tenantId: string;
  userId: string;
  codeVerifier: string;
  expiresAt: number;
}

/**
 * Conexión del Google Drive de cada restaurante. El `state` de OAuth es de un
 * solo uso, caduca a los 10 minutos y solo vale para el mismo usuario y
 * restaurante que lo pidió. Se guarda en memoria: si el servidor se reinicia a
 * mitad, basta con volver a pulsar «Conectar».
 */
@Injectable()
export class BackupGoogleDriveService {
  private readonly logger = new Logger(BackupGoogleDriveService.name);
  private readonly pending = new Map<string, PendingConnection>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly destinations: BackupDestinationsService,
    private readonly alerts: BackupDestinationAlertsService,
  ) {}

  isAvailable(): boolean {
    return googleDriveAppFromEnv() !== null;
  }

  /** Dirección de Google a la que se envía al usuario para dar permiso. */
  async start(tenantId: string, userId: string): Promise<{ url: string }> {
    const app = this.requireApp();
    await this.destinations.requireRecipient(tenantId);
    this.dropExpired();
    const state = randomBytes(32).toString("base64url");
    const { verifier, challenge } = createPkcePair();
    this.pending.set(hashState(state), {
      tenantId,
      userId,
      codeVerifier: verifier,
      expiresAt: Date.now() + STATE_TTL_MS,
    });
    return { url: buildGoogleAuthUrl(app, state, challenge) };
  }

  /**
   * Vuelta de Google: cambia el código por el permiso, crea la carpeta, prueba
   * una subida y guarda la conexión.
   */
  async complete(
    tenantId: string,
    userId: string,
    code: string,
    state: string,
  ): Promise<void> {
    const app = this.requireApp();
    const key = hashState(state ?? "");
    const pending = this.pending.get(key);
    // De un solo uso: se borra aunque luego falle.
    this.pending.delete(key);
    if (
      !pending ||
      pending.expiresAt < Date.now() ||
      pending.tenantId !== tenantId ||
      pending.userId !== userId
    ) {
      throw new BadRequestException(
        "El enlace de Google ha caducado o no es de esta sesión. Vuelve a pulsar «Conectar Google Drive».",
      );
    }
    if (!code) {
      throw new BadRequestException("Google no ha dado permiso.");
    }
    const recipient = await this.destinations.requireRecipient(tenantId);
    const { refreshToken } = await this.wrap(() =>
      exchangeGoogleCode(app, code, pending.codeVerifier),
    );
    const existing = await this.prisma.backupDestination.findUnique({
      where: { tenantId_provider: { tenantId, provider: PROVIDER } },
    });
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { slug: true },
    });
    const folderName = driveFolderName(tenant?.slug ?? tenantId);
    const client = new TenantGoogleDriveClient(app, refreshToken);
    const { folderId, email } = await this.wrap(async () => {
      // Se reutiliza la carpeta guardada aunque se haya renombrado; si no
      // queda (se desconectó o se borró), la del restaurante por su nombre.
      const id =
        existing?.folderId && (await client.folderExists(existing.folderId))
          ? existing.folderId
          : ((await client.findFolder(folderName)) ??
            (await client.createFolder(folderName)));
      await this.probe(client, id, recipient);
      return { folderId: id, email: await client.accountEmail() };
    });

    const data = {
      region: "google",
      zoneName: email ?? "Google Drive",
      folderId,
      secretEncrypted: encryptSecret(refreshToken, GOOGLE_DRIVE_SECRET_SALT),
      enabled: true,
      lastError: null,
      updatedBy: userId,
    };
    await this.prisma.backupDestination.upsert({
      where: { tenantId_provider: { tenantId, provider: PROVIDER } },
      create: { tenantId, provider: PROVIDER, createdBy: userId, ...data },
      update: data,
    });
    // No se retira el permiso anterior: Google lo hace por cuenta y app, y
    // retiraría también el que se acaba de dar si es la misma cuenta.
    await this.alerts.configChanged(
      tenantId,
      userId,
      existing ? "DRIVE_CHANGED" : "DRIVE_CONNECTED",
    );
  }

  async test(tenantId: string): Promise<void> {
    const destination = await this.requireDestination(tenantId);
    const recipient = await this.destinations.requireRecipient(tenantId);
    await this.wrap(async () => {
      const client = this.clientFor(destination);
      await this.probe(client, this.folderOf(destination), recipient);
    });
  }

  /** Retira el permiso en Google y lo borra; las copias siguen en su Drive. */
  async disconnect(tenantId: string, userId: string | null): Promise<void> {
    const destination = await this.requireDestination(tenantId);
    await this.alerts.configChanged(tenantId, userId, "DRIVE_DISCONNECTED");
    await this.prisma.backupDestination.delete({
      where: { id: destination.id },
    });
    // Google retira el permiso de toda la cuenta: si otro restaurante usa la
    // misma, se le dejaría sin copias.
    const shared = await this.prisma.backupDestination.count({
      where: { provider: PROVIDER, zoneName: destination.zoneName },
    });
    if (shared === 0) {
      await this.revokeQuietly(destination.secretEncrypted);
    }
  }

  clientFor(destination: { secretEncrypted: string }): TenantGoogleDriveClient {
    return new TenantGoogleDriveClient(
      this.requireApp(),
      this.readToken(destination.secretEncrypted),
    );
  }

  folderOf(destination: { folderId: string | null }): string {
    if (!destination.folderId) {
      throw new GoogleDriveError(
        "Falta la carpeta de las copias. Vuelve a conectar Google Drive.",
        undefined,
        true,
      );
    }
    return destination.folderId;
  }

  private requireApp(): GoogleDriveApp {
    const app = googleDriveAppFromEnv();
    if (!app) {
      throw new ServiceUnavailableException(
        "Google Drive todavía no está activado en este servidor.",
      );
    }
    return app;
  }

  private async requireDestination(tenantId: string) {
    const destination = await this.prisma.backupDestination.findUnique({
      where: { tenantId_provider: { tenantId, provider: PROVIDER } },
    });
    if (!destination) {
      throw new BadRequestException("Google Drive no está conectado.");
    }
    return destination;
  }

  private readToken(secretEncrypted: string): string {
    try {
      return decryptSecret(secretEncrypted, GOOGLE_DRIVE_SECRET_SALT);
    } catch {
      throw new GoogleDriveError(
        "No se pudo leer el permiso guardado. Vuelve a conectar Google Drive.",
        undefined,
        true,
      );
    }
  }

  /** Sube un archivo pequeño cifrado, lo vuelve a leer y lo borra. */
  private async probe(
    client: TenantGoogleDriveClient,
    folderId: string,
    recipient: string,
  ): Promise<void> {
    const content = await encryptForRecipient(
      Buffer.from(`Prueba de conexión de ChefChek ${new Date().toISOString()}`),
      recipient,
    );
    const name = `prueba-conexion-${new Date().toISOString().slice(0, 10)}.age`;
    const { fileId } = await client.upload(name, folderId, content);
    const readBack = await client.download(fileId);
    await client.deleteFile(fileId);
    if (!readBack.equals(content)) {
      throw new GoogleDriveError(
        "El archivo de prueba no coincide al leerlo de Google Drive.",
      );
    }
  }

  private async wrap<T>(task: () => Promise<T>): Promise<T> {
    try {
      return await task();
    } catch (error) {
      if (error instanceof GoogleDriveError) {
        throw new BadRequestException(error.message);
      }
      this.logger.warn(
        `Google Drive falló (${error instanceof Error ? error.name : "error"})`,
      );
      throw new BadRequestException("No se pudo comprobar Google Drive.");
    }
  }

  private async revokeQuietly(secretEncrypted: string): Promise<void> {
    try {
      await revokeGoogleToken(
        decryptSecret(secretEncrypted, GOOGLE_DRIVE_SECRET_SALT),
      );
    } catch {
      this.logger.warn("No se pudo retirar el permiso anterior en Google.");
    }
  }

  private dropExpired(): void {
    const now = Date.now();
    for (const [key, value] of this.pending) {
      if (value.expiresAt < now) {
        this.pending.delete(key);
      }
    }
  }
}

/** En memoria solo se guarda el hash del `state`. */
function hashState(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}
