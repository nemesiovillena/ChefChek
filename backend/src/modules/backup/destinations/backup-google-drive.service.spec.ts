import { decryptSecret } from "../../../common/utils/encryption.util";
import {
  BackupGoogleDriveService,
  GOOGLE_DRIVE_SECRET_SALT,
} from "./backup-google-drive.service";
import * as driveClient from "./tenant-google-drive.client";

describe("Conexión del Google Drive del restaurante", () => {
  const ENV = {
    GOOGLE_DRIVE_CLIENT_ID: "cliente",
    GOOGLE_DRIVE_CLIENT_SECRET: "secreto",
    GOOGLE_DRIVE_REDIRECT_URI: "https://app.example.com/vuelta",
    CONFIG_ENCRYPTION_KEY: "clave-solo-para-pruebas-de-drive",
  };
  let prisma: any;
  let destinations: {
    requireRecipient: jest.Mock;
    requireNoOtherDestination: jest.Mock;
  };
  let alerts: { configChanged: jest.Mock };
  let service: BackupGoogleDriveService;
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
        count: jest.fn().mockResolvedValue(0),
      },
    };
    destinations = {
      requireRecipient: jest.fn().mockResolvedValue("age1x"),
      requireNoOtherDestination: jest.fn().mockResolvedValue(undefined),
    };
    alerts = { configChanged: jest.fn() };
    service = new BackupGoogleDriveService(
      prisma,
      destinations as never,
      alerts as never,
    );
    jest
      .spyOn(driveClient, "exchangeGoogleCode")
      .mockResolvedValue({ refreshToken: "permiso-google", scope: "" });
    jest
      .spyOn(driveClient.TenantGoogleDriveClient.prototype, "createFolder")
      .mockResolvedValue("carpeta-nueva");
    jest
      .spyOn(driveClient.TenantGoogleDriveClient.prototype, "accountEmail")
      .mockResolvedValue("cocina@example.com");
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

  it("no guarda el permiso si entretanto se ha conectado Bunny", async () => {
    const { url } = await service.start("t1", "u1");
    destinations.requireNoOtherDestination.mockRejectedValue(
      new Error("Ya guardas las copias en Bunny"),
    );
    await expect(
      service.complete("t1", "u1", "codigo", stateOf(url)),
    ).rejects.toThrow("Bunny");
    expect(destinations.requireNoOtherDestination).toHaveBeenCalledWith(
      "t1",
      "GOOGLE_DRIVE",
    );
    expect(driveClient.exchangeGoogleCode).not.toHaveBeenCalled();
    expect(prisma.backupDestination.upsert).not.toHaveBeenCalled();
  });

  it("guarda el permiso cifrado y avisa del cambio", async () => {
    const { url } = await service.start("t1", "u1");
    await service.complete("t1", "u1", "codigo", stateOf(url));

    const { create } = prisma.backupDestination.upsert.mock.calls[0][0];
    expect(create).toEqual(
      expect.objectContaining({
        provider: "GOOGLE_DRIVE",
        zoneName: "cocina@example.com",
        folderId: "carpeta-nueva",
      }),
    );
    expect(create.secretEncrypted).not.toContain("permiso-google");
    expect(
      decryptSecret(create.secretEncrypted, GOOGLE_DRIVE_SECRET_SALT),
    ).toBe("permiso-google");
    expect(alerts.configChanged).toHaveBeenCalledWith(
      "t1",
      "u1",
      "DRIVE_CONNECTED",
    );
  });

  it("el state solo vale una vez", async () => {
    const { url } = await service.start("t1", "u1");
    await service.complete("t1", "u1", "codigo", stateOf(url));

    await expect(
      service.complete("t1", "u1", "codigo", stateOf(url)),
    ).rejects.toThrow("caducado");
  });

  it("no acepta el state de otro usuario ni de otro restaurante", async () => {
    const { url } = await service.start("t1", "u1");
    await expect(
      service.complete("t2", "u1", "codigo", stateOf(url)),
    ).rejects.toThrow("no es de esta sesión");

    const again = await service.start("t1", "u1");
    await expect(
      service.complete("t1", "u2", "codigo", stateOf(again.url)),
    ).rejects.toThrow("no es de esta sesión");
    expect(prisma.backupDestination.upsert).not.toHaveBeenCalled();
  });

  it("no acepta un state caducado", async () => {
    const now = Date.now();
    const clock = jest.spyOn(Date, "now").mockReturnValue(now);
    const { url } = await service.start("t1", "u1");
    clock.mockReturnValue(now + 11 * 60_000);

    await expect(
      service.complete("t1", "u1", "codigo", stateOf(url)),
    ).rejects.toThrow("caducado");
  });

  it("al reconectar la misma cuenta usa la misma carpeta", async () => {
    prisma.backupDestination.findUnique.mockResolvedValue({
      id: "d2",
      folderId: "carpeta-antigua",
      secretEncrypted: "x",
    });
    jest
      .spyOn(driveClient.TenantGoogleDriveClient.prototype, "folderExists")
      .mockResolvedValue(true);

    const { url } = await service.start("t1", "u1");
    await service.complete("t1", "u1", "codigo", stateOf(url));

    expect(
      prisma.backupDestination.upsert.mock.calls[0][0].update.folderId,
    ).toBe("carpeta-antigua");
    expect(alerts.configChanged).toHaveBeenCalledWith(
      "t1",
      "u1",
      "DRIVE_CHANGED",
    );
  });

  it("sin la app de Google configurada, no se puede conectar", async () => {
    delete process.env.GOOGLE_DRIVE_CLIENT_SECRET;
    expect(service.isAvailable()).toBe(false);
    await expect(service.start("t1", "u1")).rejects.toThrow("no está activado");
  });

  it("al desconectar no retira el permiso si otro restaurante usa la misma cuenta", async () => {
    const revoke = jest
      .spyOn(driveClient, "revokeGoogleToken")
      .mockResolvedValue(undefined);
    prisma.backupDestination.findUnique.mockResolvedValue({
      id: "d2",
      zoneName: "cocina@example.com",
      secretEncrypted: "x",
    });
    prisma.backupDestination.count.mockResolvedValue(1);

    await service.disconnect("t1", "u1");

    expect(prisma.backupDestination.delete).toHaveBeenCalledWith({
      where: { id: "d2" },
    });
    expect(revoke).not.toHaveBeenCalled();
  });
});
