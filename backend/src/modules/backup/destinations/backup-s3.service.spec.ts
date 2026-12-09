import {
  decryptSecret,
  encryptSecret,
} from "../../../common/utils/encryption.util";
import { BackupS3Service, S3_SECRET_SALT } from "./backup-s3.service";

describe("Conexión del almacenamiento S3 del restaurante", () => {
  const ACCOUNT = "0123456789abcdef0123456789abcdef";
  const HOST = `${ACCOUNT}.r2.cloudflarestorage.com`;
  let prisma: any;
  let destinations: { requireRecipient: jest.Mock };
  let alerts: { configChanged: jest.Mock };
  let service: BackupS3Service;
  let probe: jest.SpyInstance;
  let savedKey: string | undefined;

  const input = {
    service: "r2",
    region: "auto",
    accountId: ACCOUNT,
    bucket: "copias-casa",
    accessKeyId: "AKID",
    secretAccessKey: "clave-secreta",
  };

  beforeEach(() => {
    savedKey = process.env.CONFIG_ENCRYPTION_KEY;
    process.env.CONFIG_ENCRYPTION_KEY = "clave-solo-para-pruebas-de-s3";
    prisma = {
      backupDestination: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn(),
        delete: jest.fn(),
      },
    };
    destinations = { requireRecipient: jest.fn().mockResolvedValue("age1x") };
    alerts = { configChanged: jest.fn() };
    service = new BackupS3Service(
      prisma,
      destinations as never,
      alerts as never,
    );
    // La prueba de conexión se comprueba en el cliente.
    probe = jest.spyOn(service as any, "probe").mockResolvedValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (savedKey === undefined) {
      delete process.env.CONFIG_ENCRYPTION_KEY;
    } else {
      process.env.CONFIG_ENCRYPTION_KEY = savedKey;
    }
  });

  it("guarda bucket, región y host del proveedor; las claves, cifradas", async () => {
    await service.connect("t1", "u1", input);

    expect(probe).toHaveBeenCalledTimes(1);
    const { create } = prisma.backupDestination.upsert.mock.calls[0][0];
    expect(create).toEqual(
      expect.objectContaining({
        tenantId: "t1",
        provider: "S3",
        region: "auto",
        zoneName: "copias-casa",
        folderId: HOST,
      }),
    );
    expect(create.secretEncrypted).not.toContain("clave-secreta");
    expect(
      JSON.parse(decryptSecret(create.secretEncrypted, S3_SECRET_SALT)),
    ).toEqual({ accessKeyId: "AKID", secretAccessKey: "clave-secreta" });
    expect(alerts.configChanged).toHaveBeenCalledWith(
      "t1",
      "u1",
      "S3_CONNECTED",
    );
  });

  it("no acepta un proveedor fuera de la lista ni datos que cambien el host", async () => {
    await expect(
      service.connect("t1", "u1", { ...input, service: "minio" }),
    ).rejects.toThrow("proveedor de la lista");
    await expect(
      service.connect("t1", "u1", { ...input, accountId: "evil.com" }),
    ).rejects.toThrow("ID de la cuenta de Cloudflare");
    await expect(
      service.connect("t1", "u1", {
        ...input,
        service: "aws",
        region: "x.evil.com",
      }),
    ).rejects.toThrow("Revisa la región");
    await expect(
      service.connect("t1", "u1", { ...input, bucket: "Mal_Nombre" }),
    ).rejects.toThrow("bucket");
    expect(probe).not.toHaveBeenCalled();
    expect(prisma.backupDestination.upsert).not.toHaveBeenCalled();
  });

  it("sin clave de recuperación no conecta", async () => {
    destinations.requireRecipient.mockRejectedValue(new Error("Sin clave"));
    await expect(service.connect("t1", "u1", input)).rejects.toThrow(
      "Sin clave",
    );
    expect(prisma.backupDestination.upsert).not.toHaveBeenCalled();
  });

  it("conserva la clave secreta guardada si no cambian el bucket ni el ID", async () => {
    prisma.backupDestination.findUnique.mockResolvedValue({
      region: "auto",
      zoneName: "copias-casa",
      folderId: HOST,
      alertEmail: null,
      secretEncrypted: encryptSecret(
        JSON.stringify({ accessKeyId: "AKID", secretAccessKey: "guardada" }),
        S3_SECRET_SALT,
      ),
    });

    await service.connect("t1", "u1", { ...input, secretAccessKey: "" });

    const { update } = prisma.backupDestination.upsert.mock.calls[0][0];
    expect(
      JSON.parse(decryptSecret(update.secretEncrypted, S3_SECRET_SALT))
        .secretAccessKey,
    ).toBe("guardada");
    // Nada cambió: sin aviso.
    expect(alerts.configChanged).not.toHaveBeenCalled();
  });

  it("pide la clave secreta si cambia el bucket", async () => {
    prisma.backupDestination.findUnique.mockResolvedValue({
      region: "auto",
      zoneName: "otro-bucket",
      folderId: HOST,
      alertEmail: null,
      secretEncrypted: encryptSecret(
        JSON.stringify({ accessKeyId: "AKID", secretAccessKey: "guardada" }),
        S3_SECRET_SALT,
      ),
    });

    await expect(
      service.connect("t1", "u1", { ...input, secretAccessKey: "" }),
    ).rejects.toThrow("clave secreta");
  });

  it("al desconectar avisa y borra las claves", async () => {
    prisma.backupDestination.findUnique.mockResolvedValue({ id: "d1" });
    await service.disconnect("t1", "u1");
    expect(alerts.configChanged).toHaveBeenCalledWith(
      "t1",
      "u1",
      "S3_DISCONNECTED",
    );
    expect(prisma.backupDestination.delete).toHaveBeenCalledWith({
      where: { id: "d1" },
    });
  });

  it("no usa un host guardado que no sea de la lista", () => {
    expect(() =>
      service.clientFor({
        region: "auto",
        zoneName: "copias-casa",
        folderId: "169.254.169.254",
        secretEncrypted: "x",
      }),
    ).toThrow("no admitido");
  });
});
