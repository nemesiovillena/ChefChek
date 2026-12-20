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
import { createPkcePair } from "./tenant-google-drive.client";
import {
  DropboxApp,
  DropboxError,
  TenantDropboxClient,
  buildDropboxAuthUrl,
  dropboxAppFromEnv,
  exchangeDropboxCode,
} from "./tenant-dropbox.client";

/** Salt propio: un secreto filtrado de otro módulo no sirve para este. */
export const DROPBOX_SECRET_SALT = "chefchek-backup-destination-dropbox";
/** Carpeta dentro de la carpeta de la app (Apps/<app> en su Dropbox). */
export const DROPBOX_FOLDER = "/copias";
const PROVIDER = "DROPBOX" as const;
/** Tiempo para volver de Dropbox con el permiso. */
const STATE_TTL_MS = 10 * 60_000;

interface PendingConnection {
  tenantId: string;
  userId: string;
  codeVerifier: string;
  expiresAt: number;
}

/**
 * Conexión del Dropbox de cada restaurante. Igual que Google Drive: el `state`
 * de OAuth es de un solo uso, caduca a los 10 minutos, solo vale para el mismo
 * usuario y restaurante, y se guarda en memoria (solo su hash).
 */
@Injectable()
export class BackupDropboxService {
  private readonly logger = new Logger(BackupDropboxService.name);
  private readonly pending = new Map<string, PendingConnection>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly destinations: BackupDestinationsService,
    private readonly alerts: BackupDestinationAlertsService,
  ) {}

  isAvailable(): boolean {
    return dropboxAppFromEnv() !== null;
  }

  /** Dirección de Dropbox a la que se envía al usuario para dar permiso. */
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
    return { url: buildDropboxAuthUrl(app, state, challenge) };
  }

  /** Vuelta de Dropbox: cambia el código por el permiso, prueba y guarda. */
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
        "El enlace de Dropbox ha caducado o no es de esta sesión. Vuelve a pulsar «Conectar Dropbox».",
      );
    }
    if (!code) {
      throw new BadRequestException("Dropbox no ha dado permiso.");
    }
    const recipient = await this.destinations.requireRecipient(tenantId);
    const { refreshToken } = await this.wrap(() =>
      exchangeDropboxCode(app, code, pending.codeVerifier),
    );
    const existing = await this.prisma.backupDestination.findUnique({
      where: { tenantId_provider: { tenantId, provider: PROVIDER } },
    });
    const client = new TenantDropboxClient(app, refreshToken);
    const email = await this.wrap(async () => {
      await this.probe(client, recipient);
      return client.accountEmail();
    });

    const data = {
      region: "dropbox",
      zoneName: email ?? "Dropbox",
      folderId: DROPBOX_FOLDER,
      secretEncrypted: encryptSecret(refreshToken, DROPBOX_SECRET_SALT),
      enabled: true,
      lastError: null,
      updatedBy: userId,
    };
    await this.prisma.backupDestination.upsert({
      where: { tenantId_provider: { tenantId, provider: PROVIDER } },
      create: { tenantId, provider: PROVIDER, createdBy: userId, ...data },
      update: data,
    });
    if (existing) {
      // El permiso anterior ya no se usa. En Dropbox se retira por token, así
      // que no afecta al que se acaba de dar.
      await this.revokeQuietly(existing.secretEncrypted);
    }
    await this.alerts.configChanged(
      tenantId,
      userId,
      existing ? "DROPBOX_CHANGED" : "DROPBOX_CONNECTED",
    );
  }

  async test(tenantId: string): Promise<void> {
    const destination = await this.requireDestination(tenantId);
    const recipient = await this.destinations.requireRecipient(tenantId);
    await this.wrap(() => this.probe(this.clientFor(destination), recipient));
  }

  /** Retira el permiso en Dropbox y lo borra; las copias siguen en su Dropbox. */
  async disconnect(tenantId: string, userId: string | null): Promise<void> {
    const destination = await this.requireDestination(tenantId);
    await this.alerts.configChanged(tenantId, userId, "DROPBOX_DISCONNECTED");
    await this.prisma.backupDestination.delete({
      where: { id: destination.id },
    });
    await this.revokeQuietly(destination.secretEncrypted);
  }

  clientFor(destination: { secretEncrypted: string }): TenantDropboxClient {
    return new TenantDropboxClient(
      this.requireApp(),
      this.readToken(destination.secretEncrypted),
    );
  }

  private requireApp(): DropboxApp {
    const app = dropboxAppFromEnv();
    if (!app) {
      throw new ServiceUnavailableException(
        "Dropbox todavía no está activado en este servidor.",
      );
    }
    return app;
  }

  private async requireDestination(tenantId: string) {
    const destination = await this.prisma.backupDestination.findUnique({
      where: { tenantId_provider: { tenantId, provider: PROVIDER } },
    });
    if (!destination) {
      throw new BadRequestException("Dropbox no está conectado.");
    }
    return destination;
  }

  private readToken(secretEncrypted: string): string {
    try {
      return decryptSecret(secretEncrypted, DROPBOX_SECRET_SALT);
    } catch {
      throw new DropboxError(
        "No se pudo leer el permiso guardado. Vuelve a conectar Dropbox.",
        undefined,
        true,
      );
    }
  }

  /** Sube un archivo pequeño cifrado, lo vuelve a leer y lo borra. */
  private async probe(
    client: TenantDropboxClient,
    recipient: string,
  ): Promise<void> {
    const content = await encryptForRecipient(
      Buffer.from(`Prueba de conexión de ChefChek ${new Date().toISOString()}`),
      recipient,
    );
    const path = `${DROPBOX_FOLDER}/prueba-conexion-${randomBytes(6).toString("hex")}.age`;
    await client.upload(path, content);
    const readBack = await client.download(path);
    await client.deleteFile(path);
    if (!readBack.equals(content)) {
      throw new DropboxError(
        "El archivo de prueba no coincide al leerlo de Dropbox.",
      );
    }
  }

  private async wrap<T>(task: () => Promise<T>): Promise<T> {
    try {
      return await task();
    } catch (error) {
      if (error instanceof DropboxError) {
        throw new BadRequestException(error.message);
      }
      this.logger.warn(
        `Dropbox falló (${error instanceof Error ? error.name : "error"})`,
      );
      throw new BadRequestException("No se pudo comprobar Dropbox.");
    }
  }

  private async revokeQuietly(secretEncrypted: string): Promise<void> {
    try {
      await new TenantDropboxClient(
        this.requireApp(),
        decryptSecret(secretEncrypted, DROPBOX_SECRET_SALT),
      ).revoke();
    } catch {
      this.logger.warn("No se pudo retirar el permiso anterior en Dropbox.");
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
