import { BackupDestinationRunnerService } from "./backup-destination-runner.service";
import {
  decryptWithRecoveryKey,
  generateBackupKeyPair,
} from "./backup-encryption.util";
import { TenantBunnyError } from "./tenant-bunny-storage.client";

describe("Copia en la cuenta del restaurante", () => {
  let prisma: any;
  let backups: { exportTenantNow: jest.Mock };
  let client: { upload: jest.Mock };
  let destinations: { requireRecipient: jest.Mock; clientFor: jest.Mock };
  let alerts: { uploadFailed: jest.Mock; uploadRecovered: jest.Mock };
  let runner: BackupDestinationRunnerService;
  let pair: { identity: string; recipient: string };
  const archive = Buffer.from("contenido .json.gz");

  const destination = (lastError: string | null = null) => ({
    id: "d1",
    tenantId: "t1",
    region: "de",
    zoneName: "copias-casa",
    secretEncrypted: "x",
    lastError,
  });

  beforeAll(async () => {
    pair = await generateBackupKeyPair();
  });

  beforeEach(() => {
    prisma = {
      tenant: { findUnique: jest.fn().mockResolvedValue({ slug: "casa" }) },
      backupDestination: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUnique: jest.fn().mockResolvedValue(destination()),
        findMany: jest.fn(),
      },
      backupDestinationUpload: {
        create: jest.fn().mockResolvedValue({ id: "up1" }),
        update: jest.fn(),
      },
    };
    backups = {
      exportTenantNow: jest.fn().mockResolvedValue({
        backupId: "b1",
        filename: "casa_2026-12-02T04-15-00-000Z.json.gz",
        content: archive,
      }),
    };
    client = { upload: jest.fn().mockResolvedValue({ sha256: "abc" }) };
    destinations = {
      requireRecipient: jest.fn().mockResolvedValue(pair.recipient),
      clientFor: jest.fn().mockReturnValue(client),
    };
    alerts = { uploadFailed: jest.fn(), uploadRecovered: jest.fn() };
    runner = new BackupDestinationRunnerService(
      prisma,
      backups as never,
      destinations as never,
      alerts as never,
    );
  });

  const lastUploadUpdate = () =>
    prisma.backupDestinationUpload.update.mock.calls.at(-1)[0].data;

  it("sube la copia cifrada, con nombre propio, y la deja registrada", async () => {
    await runner.runForTenant("t1", null, "SCHEDULED");

    expect(backups.exportTenantNow).toHaveBeenCalledWith(
      "t1",
      "casa",
      null,
      "AUTO_SCHEDULED",
      expect.any(String),
    );
    const [key, body] = client.upload.mock.calls[0];
    expect(key).toMatch(
      /^chefchek-copias\/\d{4}-\d{2}\/casa_2026-12-02T04-15-00-000Z\.json\.gz\.age$/,
    );
    expect(body.includes(archive)).toBe(false);
    expect(await decryptWithRecoveryKey(body, pair.identity)).toEqual(archive);
    expect(lastUploadUpdate()).toEqual(
      expect.objectContaining({ status: "COMPLETED", backupId: "b1" }),
    );
    expect(prisma.backupDestination.updateMany).toHaveBeenLastCalledWith({
      where: { id: "d1" },
      data: expect.objectContaining({ runningSince: null, lastError: null }),
    });
  });

  it("no empieza otra copia si ya hay una en curso", async () => {
    prisma.backupDestination.updateMany.mockResolvedValue({ count: 0 });

    await runner.runForTenant("t1", null, "SCHEDULED");
    await expect(runner.startManual("t1", "u1")).rejects.toThrow("en curso");
    expect(backups.exportTenantNow).not.toHaveBeenCalled();
  });

  it("si falla su zona, guarda el motivo, suelta el bloqueo y avisa una sola vez", async () => {
    client.upload.mockRejectedValue(
      new TenantBunnyError("Bunny rechazó la contraseña.", 401),
    );

    await expect(
      runner.runForTenant("t1", null, "SCHEDULED"),
    ).rejects.toThrow();
    expect(client.upload).toHaveBeenCalledTimes(1);
    expect(lastUploadUpdate()).toEqual(
      expect.objectContaining({
        status: "FAILED",
        errorMessage: "Bunny rechazó la contraseña.",
      }),
    );
    expect(prisma.backupDestination.updateMany).toHaveBeenLastCalledWith({
      where: { id: "d1" },
      data: { lastError: "Bunny rechazó la contraseña.", runningSince: null },
    });
    expect(alerts.uploadFailed).toHaveBeenCalledTimes(1);

    // La noche siguiente sigue fallando: no se repite el aviso.
    prisma.backupDestination.findUnique.mockResolvedValue(
      destination("Bunny rechazó la contraseña."),
    );
    await expect(
      runner.runForTenant("t1", null, "SCHEDULED"),
    ).rejects.toThrow();
    expect(alerts.uploadFailed).toHaveBeenCalledTimes(1);
  });

  it("avisa cuando vuelve a funcionar tras un fallo", async () => {
    prisma.backupDestination.findUnique.mockResolvedValue(
      destination("fallo anterior"),
    );
    await runner.runForTenant("t1", null, "SCHEDULED");
    expect(alerts.uploadRecovered).toHaveBeenCalledWith("t1");
  });

  it("reintenta los cortes de red antes de darla por fallida", async () => {
    // Sin esperar los minutos reales entre intentos.
    const wait = jest.spyOn(global, "setTimeout").mockImplementation(((
      fn: () => void,
    ) => {
      fn();
      return 0;
    }) as never);
    client.upload
      .mockRejectedValueOnce(
        new TenantBunnyError("No se pudo conectar con Bunny."),
      )
      .mockResolvedValueOnce({ sha256: "abc" });

    await runner.runForTenant("t1", null, "SCHEDULED");
    wait.mockRestore();

    expect(client.upload).toHaveBeenCalledTimes(2);
    expect(lastUploadUpdate().status).toBe("COMPLETED");
  });

  it("no guarda detalles internos si falla la exportación", async () => {
    backups.exportTenantNow.mockRejectedValue(
      new Error('relation "x" does not exist at /app/dist/secret.js'),
    );

    await expect(
      runner.runForTenant("t1", null, "SCHEDULED"),
    ).rejects.toThrow();
    expect(client.upload).not.toHaveBeenCalled();
    expect(lastUploadUpdate().errorMessage).not.toContain("relation");
    expect(alerts.uploadFailed).toHaveBeenCalledTimes(1);
  });

  it("la copia programada no hace nada fuera de producción", async () => {
    await runner.runScheduled();
    expect(prisma.backupDestination.findMany).not.toHaveBeenCalled();
  });
});
