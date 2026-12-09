import { decryptSecret } from "../../../common/utils/encryption.util";
import {
  BackupDropboxService,
  DROPBOX_SECRET_SALT,
} from "./backup-dropbox.service";
import * as dropboxClient from "./tenant-dropbox.client";

describe("Conexión del Dropbox del restaurante", () => {
  const ENV = {
    DROPBOX_CLIENT_ID: "cliente",
    DROPBOX_CLIENT_SECRET: "secreto",
    DROPBOX_REDIRECT_URI: "https://app.example.com/vuelta",
    CONFIG_ENCRYPTION_KEY: "clave-solo-para-pruebas-de-dropbox",
  };
  let prisma: any;
  let destinations: { requireRecipient: jest.Mock };
  let alerts: { configChanged: jest.Mock };
  let service: BackupDropboxService;
  let saved: Record<string, string | undefined>;

  beforeEach(() => {
    saved = {};
    for (const [k, v] of Object.entries(ENV)) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
    prisma = {
      backupDestination: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn(),
        delete: jest.fn(),
      },
    };
    destinations = { requireRecipient: jest.fn().mockResolvedValue("age1x") };
    alerts = { configChanged: jest.fn() };
    service = new BackupDropboxService(
      prisma,
      destinations as never,
      alerts as never,
    );
    jest
      .spyOn(dropboxClient, "exchangeDropboxCode")
      .mockResolvedValue({ refreshToken: "permiso-dropbox" });
    jest
      .spyOn(dropboxClient.TenantDropboxClient.prototype, "accountEmail")
      .mockResolvedValue("cocina@example.com");
    jest
      .spyOn(dropboxClient.TenantDropboxClient.prototype, "revoke")
      .mockResolvedValue(undefined);
    // La prueba de conexión se comprueba en el cliente.
    jest.spyOn(service as any, "probe").mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  });

  const stateOf = (url: string) => new URL(url).searchParams.get("state")!;

  it("sin la clave de recuperación no empieza la conexión", async () => {
    destinations.requireRecipient.mockRejectedValue(new Error("Sin clave"));
    await expect(service.start("t1", "u1")).rejects.toThrow("Sin clave");
  });

  it("el enlace solo vale una vez y para el mismo usuario y restaurante", async () => {
    const { url } = await service.start("t1", "u1");
    await expect(
      service.complete("t2", "u1", "codigo", stateOf(url)),
    ).rejects.toThrow("caducado");
    // Ya se usó (aunque fallara): no vale otra vez.
    await expect(
      service.complete("t1", "u1", "codigo", stateOf(url)),
    ).rejects.toThrow("caducado");
    expect(prisma.backupDestination.upsert).not.toHaveBeenCalled();
  });

  it("guarda el permiso cifrado y avisa del cambio", async () => {
    const { url } = await service.start("t1", "u1");
    await service.complete("t1", "u1", "codigo", stateOf(url));

    const { create } = prisma.backupDestination.upsert.mock.calls[0][0];
    expect(create).toMatchObject({
      tenantId: "t1",
      provider: "DROPBOX",
      zoneName: "cocina@example.com",
    });
    expect(create.secretEncrypted).not.toContain("permiso-dropbox");
    expect(decryptSecret(create.secretEncrypted, DROPBOX_SECRET_SALT)).toBe(
      "permiso-dropbox",
    );
    expect(alerts.configChanged).toHaveBeenCalledWith(
      "t1",
      "u1",
      "DROPBOX_CONNECTED",
    );
  });

  it("al desconectar retira el permiso y deja las copias", async () => {
    prisma.backupDestination.findUnique.mockResolvedValue({
      id: "d1",
      secretEncrypted: (
        await import("../../../common/utils/encryption.util")
      ).encryptSecret("permiso-dropbox", DROPBOX_SECRET_SALT),
    });
    await service.disconnect("t1", "u1");
    expect(prisma.backupDestination.delete).toHaveBeenCalledWith({
      where: { id: "d1" },
    });
    expect(
      dropboxClient.TenantDropboxClient.prototype.revoke,
    ).toHaveBeenCalled();
    expect(alerts.configChanged).toHaveBeenCalledWith(
      "t1",
      "u1",
      "DROPBOX_DISCONNECTED",
    );
  });
});
