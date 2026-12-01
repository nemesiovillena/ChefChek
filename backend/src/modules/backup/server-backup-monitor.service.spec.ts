import { Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { BunnyStorageService } from "../../common/bunny/bunny-storage.service";
import { PrismaService } from "../../common/services/prisma.service";
import { NotificationsService } from "../core/notifications.service";
import { ServerBackupMonitorService } from "./server-backup-monitor.service";

const FAIL_URL = "https://vigilante.test/direccion-secreta/fail";
const NOW = new Date("2026-12-10T04:45:00Z");
const GOOD = [
  { name: "chefchek-20261209-0330.dump", sizeBytes: 1000 },
  { name: "chefchek-20261210-0330.dump", sizeBytes: 1000 },
];
const SMALL = [GOOD[0], { ...GOOD[1], sizeBytes: 10 }];
const STALE = [{ name: "chefchek-20261207-0330.dump", sizeBytes: 1000 }];

describe("ServerBackupMonitorService", () => {
  const realFetch = global.fetch;
  const realEnv = process.env.NODE_ENV;
  let fetchMock: jest.Mock;
  let bunny: { backupsEnabled: boolean; listBackupFolder: jest.Mock };
  let tenants: { id: string }[];
  /** Último estado avisado a cada restaurante, como lo guardaría la BD. */
  let lastStates: Map<string, string>;
  let create: jest.Mock;
  let failUrl: string | undefined;
  let logged: jest.SpyInstance[];

  const prisma = {
    tenant: { findMany: jest.fn(async () => tenants) },
    alert: {
      findFirst: jest.fn(async ({ where }: { where: { tenantId: string } }) =>
        lastStates.has(where.tenantId)
          ? { entityId: lastStates.get(where.tenantId) }
          : null,
      ),
    },
  };

  const build = () =>
    new ServerBackupMonitorService(
      bunny as unknown as BunnyStorageService,
      prisma as unknown as PrismaService,
      { createNotification: create } as unknown as NotificationsService,
      { get: () => failUrl } as unknown as ConfigService,
    );
  const notified = () =>
    create.mock.calls.map(([tenantId, data]) => `${tenantId}:${data.entityId}`);

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW, doNotFake: ["nextTick", "setImmediate"] });
    process.env.NODE_ENV = "production";
    fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 200 });
    global.fetch = fetchMock as unknown as typeof fetch;
    bunny = {
      backupsEnabled: true,
      listBackupFolder: jest.fn().mockResolvedValue(GOOD),
    };
    tenants = [{ id: "t1" }];
    lastStates = new Map();
    create = jest.fn(async (tenantId: string, data: { entityId: string }) => {
      lastStates.set(tenantId, data.entityId);
    });
    failUrl = FAIL_URL;
    logged = (["error", "warn", "log"] as const).map((level) =>
      jest.spyOn(Logger.prototype, level).mockImplementation(),
    );
  });

  afterEach(() => {
    jest.useRealTimers();
    global.fetch = realFetch;
    process.env.NODE_ENV = realEnv;
    jest.restoreAllMocks();
  });

  it("sin incidencias no avisa a nadie", async () => {
    await build().runCheck();
    expect(create).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("avisa una vez por incidencia y otra al recuperarse", async () => {
    const service = build();
    bunny.listBackupFolder.mockResolvedValue(STALE);
    await service.runCheck();
    await service.runCheck();
    expect(notified()).toEqual(["t1:STALE"]);

    bunny.listBackupFolder.mockResolvedValue(GOOD);
    await service.runCheck();
    await service.runCheck();
    expect(notified()).toEqual(["t1:STALE", "t1:OK"]);
  });

  it("no repite el aviso después de reiniciar el backend", async () => {
    bunny.listBackupFolder.mockResolvedValue(SMALL);
    await build().runCheck();
    await build().runCheck();
    expect(notified()).toEqual(["t1:SMALL"]);
  });

  it("un corte breve de Bunny no avisa; tres revisiones seguidas, sí", async () => {
    const service = build();
    bunny.listBackupFolder.mockRejectedValue(new Error("caído"));
    await service.runCheck();
    await service.runCheck();
    bunny.listBackupFolder.mockResolvedValueOnce(GOOD);
    await service.runCheck();
    await service.runCheck();
    await service.runCheck();
    expect(notified()).toEqual([]);
    await service.runCheck();
    expect(notified()).toEqual(["t1:UNAVAILABLE"]);
    // No saber si hay copia no es lo mismo que una copia fallida.
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("no poder comprobar no cierra una incidencia abierta", async () => {
    lastStates.set("t1", "STALE");
    bunny.listBackupFolder.mockRejectedValue(new Error("caído"));
    const service = build();
    for (let i = 0; i < 5; i++) {
      await service.runCheck();
    }
    expect(notified()).toEqual([]);
  });

  it("el fallo de un restaurante no deja sin aviso a los demás", async () => {
    tenants = [{ id: "t1" }, { id: "t2" }];
    bunny.listBackupFolder.mockResolvedValue(STALE);
    create.mockRejectedValueOnce(new Error("BD"));
    await build().runCheck();
    expect(notified()).toEqual(["t1:STALE", "t2:STALE"]);
  });

  it("solo revisa en producción y con Bunny configurado", async () => {
    bunny.listBackupFolder.mockResolvedValue([]);
    process.env.NODE_ENV = "development";
    await build().runCheck();
    process.env.NODE_ENV = "production";
    bunny.backupsEnabled = false;
    await build().runCheck();
    expect(bunny.listBackupFolder).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  describe("vigilante externo", () => {
    beforeEach(() => bunny.listBackupFolder.mockResolvedValue(SMALL));

    it("recibe una sola señal por copia, sin datos ni redirecciones", async () => {
      const service = build();
      await service.runCheck();
      await service.runCheck();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(FAIL_URL);
      expect(init).toMatchObject({ method: "POST", redirect: "error" });
      expect(init.body).toBeUndefined();
    });

    it("se reintenta si falla y no impide avisar en la campana", async () => {
      fetchMock.mockRejectedValueOnce(new Error(`fallo en ${FAIL_URL}`));
      const service = build();
      await service.runCheck();
      expect(notified()).toEqual(["t1:SMALL"]);
      await service.runCheck();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("recibe la señal aunque falle la base de datos", async () => {
      prisma.tenant.findMany.mockRejectedValueOnce(new Error("BD caída"));
      await expect(build().runCheck()).resolves.toBeUndefined();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("su dirección nunca aparece en los registros", async () => {
      fetchMock.mockRejectedValue(new Error(`fallo en ${FAIL_URL}`));
      await build().runCheck();
      failUrl = FAIL_URL.replace("https", "http");
      await build().runCheck();
      const output = JSON.stringify(logged.flatMap((spy) => spy.mock.calls));
      expect(output).toContain("vigilante externo");
      expect(output).not.toContain("direccion-secreta");
    });

    it("no se usa sin dirección o si no es https", async () => {
      failUrl = undefined;
      await build().runCheck();
      failUrl = FAIL_URL.replace("https", "http");
      await build().runCheck();
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe("consultas", () => {
    it("el restaurante no recibe tamaños ni historial", async () => {
      expect(Object.keys(await build().getSummary()).sort()).toEqual([
        "checkedAt",
        "lastGoodAt",
        "state",
      ]);
    });

    it("el historial no incluye nombres de archivo", async () => {
      const history = await build().getHistory();
      expect(history.copies).toHaveLength(2);
      expect(JSON.stringify(history)).not.toContain(".dump");
    });

    it("no consulta Bunny otra vez antes de 5 minutos", async () => {
      const service = build();
      await service.getSummary();
      await service.getHistory();
      expect(bunny.listBackupFolder).toHaveBeenCalledTimes(1);
      jest.setSystemTime(NOW.getTime() + 5 * 60_000);
      await service.getSummary();
      expect(bunny.listBackupFolder).toHaveBeenCalledTimes(2);
    });

    it("distingue Bunny caído de Bunny sin configurar", async () => {
      bunny.listBackupFolder.mockRejectedValue(new Error("401"));
      expect((await build().getSummary()).state).toBe("UNAVAILABLE");
      bunny.backupsEnabled = false;
      expect((await build().getSummary()).state).toBe("DISABLED");
    });
  });
});
