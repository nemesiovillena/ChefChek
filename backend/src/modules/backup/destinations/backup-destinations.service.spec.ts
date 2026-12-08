import { BadRequestException } from "@nestjs/common";
import { BackupDestinationsService } from "./backup-destinations.service";
import { generateBackupKeyPair } from "./backup-encryption.util";

describe("Configuración de las copias en la cuenta del restaurante", () => {
  const fetchMock = jest.fn();
  let prisma: any;
  let bunny: { isChefChekZone: jest.Mock };
  let alerts: { configChanged: jest.Mock };
  let service: BackupDestinationsService;
  let recipient: string;
  let stored: Map<string, Buffer>;

  beforeAll(async () => {
    process.env.CONFIG_ENCRYPTION_KEY = "clave-de-pruebas";
    recipient = (await generateBackupKeyPair()).recipient;
  });

  beforeEach(() => {
    stored = new Map();
    fetchMock.mockReset();
    // Bunny simulado: guarda lo que se sube y lo devuelve al leerlo.
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (init.method === "PUT") {
        stored.set(url, Buffer.from(init.body as Uint8Array));
        return new Response(null, { status: 201 });
      }
      const body = stored.get(url);
      return body
        ? new Response(new Uint8Array(body), { status: 200 })
        : new Response(null, { status: 404 });
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    prisma = {
      tenant: { findUnique: jest.fn().mockResolvedValue({ name: "Casa" }) },
      backupEncryptionKey: {
        findUnique: jest.fn().mockResolvedValue({
          tenantId: "t1",
          recipient,
          confirmedAt: new Date(),
          pendingRecipient: null,
        }),
        upsert: jest.fn(),
        update: jest.fn(),
      },
      backupDestination: {
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn(),
        updateMany: jest.fn(),
        delete: jest.fn(),
      },
      $transaction: jest.fn((ops: unknown[]) => Promise.all(ops)),
      backupDestinationUpload: {
        findMany: jest.fn().mockResolvedValue([]),
        groupBy: jest.fn().mockResolvedValue([]),
      },
    };
    bunny = { isChefChekZone: jest.fn().mockReturnValue(false) };
    alerts = { configChanged: jest.fn() };
    service = new BackupDestinationsService(
      prisma,
      bunny as never,
      alerts as never,
    );
  });

  const connect = (overrides: Record<string, unknown> = {}) =>
    service.connectBunny("t1", "u1", {
      region: "de",
      zoneName: "copias-casa",
      password: "contraseña-zona",
      ...overrides,
    });

  it("prueba la zona con un archivo cifrado y guarda la contraseña cifrada", async () => {
    await connect();

    const [[url, init]] = fetchMock.mock.calls;
    expect(url).toMatch(
      /^https:\/\/storage\.bunnycdn\.com\/copias-casa\/chefchek-prueba-conexion\//,
    );
    expect(Buffer.from(init.body).toString("utf8", 0, 21)).toBe(
      "age-encryption.org/v1",
    );
    const saved = prisma.backupDestination.upsert.mock.calls[0][0].create;
    expect(saved.tenantId).toBe("t1");
    expect(saved.secretEncrypted).not.toContain("contraseña-zona");
    expect(alerts.configChanged).toHaveBeenCalledWith(
      "t1",
      "u1",
      "BUNNY_CONNECTED",
    );
  });

  it("no guarda nada si Bunny rechaza la contraseña", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 401 }));

    await expect(connect()).rejects.toThrow("solo lectura");
    expect(prisma.backupDestination.upsert).not.toHaveBeenCalled();
    expect(alerts.configChanged).not.toHaveBeenCalled();
  });

  it.each([
    [{ region: "evil.example.com" }, "región"],
    [{ zoneName: "../otra" }, "nombre de la zona"],
  ])("rechaza %o sin llamar a ningún servidor", async (input, message) => {
    await expect(connect(input)).rejects.toThrow(message);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rechaza las zonas de ChefChek", async () => {
    bunny.isChefChekZone.mockReturnValue(true);
    await expect(connect()).rejects.toThrow("es de ChefChek");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("no conecta Bunny si las copias ya van a Google Drive", async () => {
    prisma.backupDestination.findFirst.mockResolvedValue({
      provider: "GOOGLE_DRIVE",
    });
    await expect(connect()).rejects.toThrow(
      "Ya guardas las copias en Google Drive",
    );
    expect(prisma.backupDestination.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: "t1", provider: { not: "BUNNY" } },
      }),
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(prisma.backupDestination.upsert).not.toHaveBeenCalled();
  });

  it("exige una clave confirmada antes de conectar", async () => {
    prisma.backupEncryptionKey.findUnique.mockResolvedValue({
      pendingRecipient: recipient,
      confirmedAt: null,
    });
    await expect(connect()).rejects.toThrow("clave de recuperación");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("nunca devuelve la contraseña en el estado", async () => {
    await connect();
    const secret = prisma.backupDestination.upsert.mock.calls[0][0].create
      .secretEncrypted as string;
    prisma.backupDestination.findMany.mockResolvedValue([
      {
        provider: "BUNNY",
        region: "de",
        zoneName: "copias-casa",
        secretEncrypted: secret,
        alertEmail: null,
        runningSince: null,
        lastAttemptAt: null,
        lastSuccessAt: null,
        lastError: null,
        createdAt: new Date(),
      },
    ]);

    const overview = JSON.stringify(await service.getOverview("t1"));
    expect(overview).not.toContain(secret);
    expect(overview).not.toContain("contraseña-zona");
    expect(overview).not.toContain("secretEncrypted");
  });

  it("reutiliza la contraseña guardada si la zona no cambia", async () => {
    await connect();
    const secretEncrypted =
      prisma.backupDestination.upsert.mock.calls[0][0].create.secretEncrypted;
    prisma.backupDestination.findUnique.mockResolvedValue({
      region: "de",
      zoneName: "copias-casa",
      secretEncrypted,
      createdAt: new Date(),
    });
    fetchMock.mockClear();

    alerts.configChanged.mockClear();
    await connect({ password: undefined, alertEmail: "avisos@example.com" });
    expect(fetchMock.mock.calls[0][1].headers.AccessKey).toBe(
      "contraseña-zona",
    );
    // Cambiar solo el correo de avisos también avisa.
    expect(alerts.configChanged).toHaveBeenCalledWith(
      "t1",
      "u1",
      "BUNNY_CHANGED",
    );
    await expect(
      connect({ password: undefined, zoneName: "otra-zona" }),
    ).rejects.toThrow("contraseña");
  });

  describe("clave de recuperación", () => {
    it("no sustituye una clave confirmada sin confirmación expresa", async () => {
      await expect(service.createKey("t1", "u1", false)).rejects.toThrow(
        BadRequestException,
      );
      const created = await service.createKey("t1", "u1", true);
      expect(created.recoveryKey).toMatch(/^AGE-SECRET-KEY-1/);
      expect(created.fileContent).toContain(created.recoveryKey);
      // La privada no se guarda: solo la pública, pendiente de confirmar.
      const saved = JSON.stringify(
        prisma.backupEncryptionKey.upsert.mock.calls[0][0],
      );
      expect(saved).not.toContain(created.recoveryKey);
      expect(saved).toContain(created.recipient);
    });

    it("solo confirma la clave que se acaba de crear", async () => {
      prisma.backupEncryptionKey.findUnique.mockResolvedValue({
        pendingRecipient: recipient,
        confirmedAt: null,
      });
      const other = (await generateBackupKeyPair()).recipient;

      await expect(service.confirmKey("t1", "u1", other)).rejects.toThrow(
        "no coincide",
      );
      await service.confirmKey("t1", "u1", recipient);
      expect(prisma.backupEncryptionKey.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ recipient, pendingRecipient: null }),
        }),
      );
      expect(alerts.configChanged).toHaveBeenCalledWith(
        "t1",
        "u1",
        "KEY_CREATED",
      );
    });

    it("con la clave nueva, la próxima copia vuelve a subir las imágenes", async () => {
      prisma.backupEncryptionKey.findUnique.mockResolvedValue({
        pendingRecipient: recipient,
        confirmedAt: new Date(),
      });
      await service.confirmKey("t1", "u1", recipient);
      expect(prisma.backupDestination.updateMany).toHaveBeenCalledWith({
        where: { tenantId: "t1" },
        data: { filesFingerprint: null },
      });
      expect(alerts.configChanged).toHaveBeenCalledWith(
        "t1",
        "u1",
        "KEY_REPLACED",
      );
    });
  });
});
