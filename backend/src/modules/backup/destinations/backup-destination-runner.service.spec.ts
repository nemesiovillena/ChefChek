import { BadRequestException } from "@nestjs/common";
import { BackupDestinationRunnerService } from "./backup-destination-runner.service";
import {
  decryptWithRecoveryKey,
  generateBackupKeyPair,
} from "./backup-encryption.util";
import { TenantBunnyError } from "./tenant-bunny-storage.client";
import { GoogleDriveError } from "./tenant-google-drive.client";
import { TenantFiles } from "./backup-tenant-files.service";
import { unpackFilesArchive } from "./backup-tenant-files.util";

describe("Copia en la cuenta del restaurante", () => {
  let prisma: any;
  let backups: { exportTenantNow: jest.Mock };
  let client: { upload: jest.Mock };
  let destinations: { requireRecipient: jest.Mock; clientFor: jest.Mock };
  let driveClient: { upload: jest.Mock };
  let drive: { clientFor: jest.Mock; folderOf: jest.Mock };
  let dropboxClient: { upload: jest.Mock };
  let dropbox: { clientFor: jest.Mock };
  let s3Client: { upload: jest.Mock };
  let s3: { clientFor: jest.Mock };
  let alerts: { uploadFailed: jest.Mock; uploadRecovered: jest.Mock };
  let tenantFiles: { collect: jest.Mock };
  let runner: BackupDestinationRunnerService;
  let pair: { identity: string; recipient: string };
  const archive = Buffer.from("contenido .json.gz");

  const withFiles = (warning: string | null = null): TenantFiles => ({
    archive: {
      format: "chefchek-archivos",
      version: 1,
      tenantId: "t1",
      createdAt: "2026-12-02T04:15:00.000Z",
      files: [
        {
          kind: "public",
          key: "uploads/recipes/a.jpg",
          sha256: "s",
          size: 3,
          data: "YWJj",
        },
      ],
      missing: [],
    },
    fingerprint: "huella-1",
    warning,
  });

  const destination = (lastError: string | null = null) => ({
    id: "d1",
    tenantId: "t1",
    provider: "BUNNY",
    region: "de",
    zoneName: "copias-casa",
    folderId: null,
    secretEncrypted: "x",
    lastError,
  });
  const driveDestination = (lastError: string | null = null) => ({
    id: "d2",
    tenantId: "t1",
    provider: "GOOGLE_DRIVE",
    region: "google",
    zoneName: "cocina@example.com",
    folderId: "folder-1",
    secretEncrypted: "y",
    lastError,
  });

  const dropboxDestination = () => ({
    id: "d3",
    tenantId: "t1",
    provider: "DROPBOX",
    region: "dropbox",
    zoneName: "cocina@example.com",
    folderId: "/copias",
    secretEncrypted: "z",
    lastError: null,
  });

  beforeAll(async () => {
    pair = await generateBackupKeyPair();
  });

  beforeEach(() => {
    prisma = {
      tenant: { findUnique: jest.fn().mockResolvedValue({ slug: "casa" }) },
      backupDestination: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findMany: jest.fn().mockResolvedValue([destination()]),
      },
      backupDestinationUpload: {
        create: jest
          .fn()
          .mockImplementation(({ data }) =>
            Promise.resolve({ id: `up-${data.destinationId}` }),
          ),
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
    driveClient = {
      upload: jest.fn().mockResolvedValue({ fileId: "f1", sha256: "def" }),
    };
    drive = {
      clientFor: jest.fn().mockReturnValue(driveClient),
      folderOf: jest.fn().mockReturnValue("folder-1"),
    };
    dropboxClient = {
      upload: jest.fn().mockImplementation(async (path: string) => ({
        path,
        sha256: "ghi",
      })),
    };
    dropbox = { clientFor: jest.fn().mockReturnValue(dropboxClient) };
    s3Client = { upload: jest.fn().mockResolvedValue({ sha256: "jkl" }) };
    s3 = { clientFor: jest.fn().mockReturnValue(s3Client) };
    tenantFiles = { collect: jest.fn().mockResolvedValue(null) };
    runner = new BackupDestinationRunnerService(
      prisma,
      backups as never,
      destinations as never,
      alerts as never,
      drive as never,
      dropbox as never,
      tenantFiles as never,
      s3 as never,
    );
  });

  const lastUploadUpdate = () =>
    prisma.backupDestinationUpload.update.mock.calls.at(-1)[0].data;
  const uploadUpdateFor = (id: string) =>
    prisma.backupDestinationUpload.update.mock.calls.find(
      (call: any[]) => call[0].where.id === `up-${id}`,
    )[0].data;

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
    prisma.backupDestination.findMany.mockResolvedValue([]);

    await runner.runForTenant("t1", null, "SCHEDULED");
    await expect(runner.startManual("t1", "u1", "BUNNY")).rejects.toThrow(
      "en curso",
    );
    expect(backups.exportTenantNow).not.toHaveBeenCalled();
  });

  it("«Copiar ahora» solo bloquea y sube al destino elegido", async () => {
    prisma.backupDestination.findMany.mockResolvedValue([driveDestination()]);

    await runner.startManual("t1", "u1", "GOOGLE_DRIVE");
    await new Promise((resolve) => setImmediate(resolve));

    expect(prisma.backupDestination.updateMany.mock.calls[0][0].where).toEqual(
      expect.objectContaining({ tenantId: "t1", provider: "GOOGLE_DRIVE" }),
    );
    expect(prisma.backupDestination.findMany.mock.calls[0][0].where).toEqual(
      expect.objectContaining({ provider: "GOOGLE_DRIVE" }),
    );
  });

  it("la copia de cada noche bloquea todos los destinos", async () => {
    await runner.runForTenant("t1", null, "SCHEDULED");

    expect(
      prisma.backupDestination.updateMany.mock.calls[0][0].where,
    ).not.toHaveProperty("provider");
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
    expect(alerts.uploadFailed).toHaveBeenCalledWith(
      "t1",
      "BUNNY",
      "Bunny rechazó la contraseña.",
    );

    // La noche siguiente sigue fallando: no se repite el aviso.
    prisma.backupDestination.findMany.mockResolvedValue([
      destination("Bunny rechazó la contraseña."),
    ]);
    await expect(
      runner.runForTenant("t1", null, "SCHEDULED"),
    ).rejects.toThrow();
    expect(alerts.uploadFailed).toHaveBeenCalledTimes(1);
  });

  it("avisa cuando vuelve a funcionar tras un fallo", async () => {
    prisma.backupDestination.findMany.mockResolvedValue([
      destination("fallo anterior"),
    ]);
    await runner.runForTenant("t1", null, "SCHEDULED");
    expect(alerts.uploadRecovered).toHaveBeenCalledWith("t1", "BUNNY");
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

  it("con Bunny y Drive exporta una vez y sube el mismo archivo cifrado a los dos", async () => {
    prisma.backupDestination.findMany.mockResolvedValue([
      destination(),
      driveDestination(),
    ]);

    await runner.runForTenant("t1", null, "SCHEDULED");

    expect(backups.exportTenantNow).toHaveBeenCalledTimes(1);
    const [name, folder, driveBody] = driveClient.upload.mock.calls[0];
    expect(name).toBe("casa_2026-12-02T04-15-00-000Z.json.gz.age");
    expect(folder).toBe("folder-1");
    expect(driveBody).toBe(client.upload.mock.calls[0][1]);
    expect(await decryptWithRecoveryKey(driveBody, pair.identity)).toEqual(
      archive,
    );
    expect(uploadUpdateFor("d2")).toEqual(
      expect.objectContaining({
        status: "COMPLETED",
        storageKey:
          "ChefChek-casa-copia-seguridad/casa_2026-12-02T04-15-00-000Z.json.gz.age",
      }),
    );
  });

  it("con Bunny, Drive y Dropbox sube el mismo archivo cifrado a los tres", async () => {
    prisma.backupDestination.findMany.mockResolvedValue([
      destination(),
      driveDestination(),
      dropboxDestination(),
    ]);

    await runner.runForTenant("t1", null, "SCHEDULED");

    expect(backups.exportTenantNow).toHaveBeenCalledTimes(1);
    const [path, body] = dropboxClient.upload.mock.calls[0];
    expect(path).toBe("/copias/casa_2026-12-02T04-15-00-000Z.json.gz.age");
    expect(body).toBe(client.upload.mock.calls[0][1]);
    expect(uploadUpdateFor("d3")).toEqual(
      expect.objectContaining({
        status: "COMPLETED",
        storageKey: "Dropbox/copias/casa_2026-12-02T04-15-00-000Z.json.gz.age",
      }),
    );
  });

  it("en S3 guarda con la misma ruta que Bunny, usando las claves de S3", async () => {
    prisma.backupDestination.findMany.mockResolvedValue([
      destination(),
      {
        id: "d4",
        tenantId: "t1",
        provider: "S3",
        region: "auto",
        zoneName: "copias-casa",
        folderId: "0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
        secretEncrypted: "w",
        lastError: null,
      },
    ]);

    await runner.runForTenant("t1", null, "SCHEDULED");

    expect(s3.clientFor).toHaveBeenCalledWith(
      expect.objectContaining({ id: "d4" }),
    );
    const [key, body] = s3Client.upload.mock.calls[0];
    expect(key).toMatch(
      /^chefchek-copias\/\d{4}-\d{2}\/casa_2026-12-02T04-15-00-000Z\.json\.gz\.age$/,
    );
    expect(body).toBe(client.upload.mock.calls[0][1]);
    expect(uploadUpdateFor("d4")).toEqual(
      expect.objectContaining({ status: "COMPLETED", storageKey: key }),
    );
  });

  it("si falla Drive, Bunny se guarda igual y el aviso dice cuál falló", async () => {
    prisma.backupDestination.findMany.mockResolvedValue([
      driveDestination(),
      destination(),
    ]);
    driveClient.upload.mockRejectedValue(
      new GoogleDriveError(
        "Google ha retirado el permiso de ChefChek. Vuelve a conectar Google Drive.",
        400,
        true,
      ),
    );

    await expect(
      runner.runForTenant("t1", null, "SCHEDULED"),
    ).rejects.toThrow();

    // Sin permiso no se reintenta: haría falta volver a conectar.
    expect(driveClient.upload).toHaveBeenCalledTimes(1);
    expect(uploadUpdateFor("d1").status).toBe("COMPLETED");
    expect(uploadUpdateFor("d2").status).toBe("FAILED");
    expect(alerts.uploadFailed).toHaveBeenCalledWith(
      "t1",
      "GOOGLE_DRIVE",
      expect.stringContaining("Vuelve a conectar"),
    );
    expect(alerts.uploadFailed).toHaveBeenCalledTimes(1);
  });

  it("sube también las imágenes, cifradas y aparte, y guarda su huella", async () => {
    tenantFiles.collect.mockResolvedValue(withFiles());

    await runner.runForTenant("t1", null, "SCHEDULED");

    expect(client.upload).toHaveBeenCalledTimes(2);
    const [key, body] = client.upload.mock.calls[1];
    expect(key).toMatch(
      /^chefchek-copias\/\d{4}-\d{2}\/casa_2026-12-02T04-15-00-000Z_archivos\.json\.gz\.age$/,
    );
    const archive = await unpackFilesArchive(
      await decryptWithRecoveryKey(body, pair.identity),
    );
    expect(archive?.files.map((f) => f.key)).toEqual(["uploads/recipes/a.jpg"]);
    expect(prisma.backupDestination.updateMany).toHaveBeenCalledWith({
      where: { id: "d1" },
      data: { filesFingerprint: "huella-1" },
    });
    expect(lastUploadUpdate().status).toBe("COMPLETED");
  });

  it("si las imágenes no han cambiado, no las vuelve a subir", async () => {
    tenantFiles.collect.mockResolvedValue(withFiles());
    prisma.backupDestination.findMany.mockResolvedValue([
      { ...destination(), filesFingerprint: "huella-1" },
    ]);

    await runner.runForTenant("t1", null, "SCHEDULED");

    expect(client.upload).toHaveBeenCalledTimes(1);
  });

  it("si fallan las imágenes, la copia de datos vale y se avisa una vez", async () => {
    tenantFiles.collect.mockRejectedValue(
      new BadRequestException("Las imágenes y adjuntos ocupan más de 200 MB."),
    );

    await runner.runForTenant("t1", null, "SCHEDULED");

    expect(lastUploadUpdate().status).toBe("COMPLETED");
    expect(prisma.backupDestination.updateMany).toHaveBeenLastCalledWith({
      where: { id: "d1" },
      data: expect.objectContaining({
        runningSince: null,
        lastError: expect.stringContaining("200 MB"),
      }),
    });
    expect(alerts.uploadFailed).toHaveBeenCalledWith(
      "t1",
      "BUNNY",
      expect.stringContaining("imágenes"),
    );
  });

  it("avisa de las imágenes que faltan aunque suba las demás", async () => {
    tenantFiles.collect.mockResolvedValue(withFiles("Faltan 2 imagen(es)."));

    await runner.runForTenant("t1", null, "SCHEDULED");

    expect(client.upload).toHaveBeenCalledTimes(2);
    expect(alerts.uploadFailed).toHaveBeenCalledWith(
      "t1",
      "BUNNY",
      "Faltan 2 imagen(es).",
    );
  });

  it("la copia programada no hace nada fuera de producción", async () => {
    await runner.runScheduled();
    expect(prisma.backupDestination.updateMany).not.toHaveBeenCalled();
  });
});
