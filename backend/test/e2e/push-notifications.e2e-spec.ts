import { INestApplication, ValidationPipe } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import * as bcrypt from "bcrypt";
import request from "supertest";
import { AppModule } from "../../src/app.module";
import { PrismaService } from "../../src/common/services/prisma.service";
import { PushDispatchService } from "../../src/modules/push-notifications/services/push-dispatch.service";
import { PushSubscriptionsService } from "../../src/modules/push-notifications/services/push-subscriptions.service";
import { PushSenderService } from "../../src/modules/push-notifications/services/push-sender.service";
import { TeamIncidentsService } from "../../src/modules/turnos/services/team-incidents.service";

/**
 * Avisos en el móvil: quién puede activarlos y que cada hecho se avisa una
 * sola vez. HTTP y Postgres reales; solo se sustituyen el servicio push
 * externo y la lista de incidencias.
 */
describe("E2E - Avisos en el móvil", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let dispatch: PushDispatchService;
  let subscriptions: PushSubscriptionsService;
  const slug = "e2e-push";
  const otherSlug = "e2e-push-other";
  const ids: Record<string, string> = {};
  const sessions: Record<string, string> = {};
  const sender = {
    publicKey: "clave-publica",
    alertsEnabled: true,
    send: jest.fn(),
  };
  const incidents = { getOverview: jest.fn() };

  const body = (res: request.Response) => res.body?.data ?? res.body;
  const call = (
    who: string,
    method: "get" | "post" | "patch" | "put" | "delete",
    path = "",
    data?: object,
  ) =>
    request(app.getHttpServer())
      [method](`/api/v1/push${path}`)
      .set({
        Authorization: `Bearer ${sessions[who]}`,
        "X-Tenant-Slug": who === "ajeno" ? otherSlug : slug,
      })
      .send(data);
  const endpoint = (name: string) => `https://web.push.apple.com/${name}`;
  const device = (name: string) => ({
    endpoint: endpoint(name),
    p256dh: "B".repeat(87),
    auth: "a".repeat(22),
    platform: "IOS" as const,
  });
  const register = (who: string, name: string) =>
    call(who, "post", "/devices", device(name));
  /** Alta sin pasar por HTTP, que limita las activaciones por minuto. */
  const registerDirect = (who: string, name: string) =>
    subscriptions.register(
      who === "ajeno" ? ids.otherTenant : ids.tenant,
      ids[who],
      device(name),
    );
  const allow = (who: string, value: string) => {
    const tenantId = who === "ajeno" ? ids.otherTenant : ids.tenant;
    const key = `pushAlerts.allowed.${ids[who]}`;
    return prisma.configuration.upsert({
      where: { tenantId_key: { tenantId, key } },
      create: { tenantId, key, value, updatedBy: "e2e" },
      update: { value },
    });
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PushSenderService)
      .useValue(sender)
      .overrideProvider(TeamIncidentsService)
      .useValue(incidents)
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prisma = moduleRef.get(PrismaService);
    dispatch = moduleRef.get(PushDispatchService);
    subscriptions = moduleRef.get(PushSubscriptionsService);

    const passwordHash = await bcrypt.hash("TestPass123!", 10);
    for (const [name, tenantSlug] of [
      ["tenant", slug],
      ["otherTenant", otherSlug],
    ]) {
      ids[name] = (
        await prisma.tenant.create({ data: { name, slug: tenantSlug } })
      ).id;
      await prisma.configuration.create({
        data: {
          tenantId: ids[name],
          key: "modules.check-in.enabled",
          value: "true",
          updatedBy: "e2e",
        },
      });
    }
    for (const [who, role, isSharedAccount] of [
      ["admin", "ADMIN", false],
      ["otroAdmin", "ADMIN", false],
      ["gestion", "GESTION", false],
      ["empleado", "USER", false],
      ["tablet", "ADMIN", true],
      ["ajeno", "ADMIN", false],
    ] as const) {
      const email = `push-${who}@test.com`.toLowerCase();
      const tenantId = who === "ajeno" ? ids.otherTenant : ids.tenant;
      ids[who] = (
        await prisma.user.create({
          data: {
            email,
            passwordHash,
            name: who,
            tenantId,
            role,
            isSharedAccount,
          },
        })
      ).id;
      const login = await request(app.getHttpServer())
        .post("/api/v1/auth/login")
        .set("x-tenant-slug", who === "ajeno" ? otherSlug : slug)
        .send({ email, password: "TestPass123!" });
      sessions[who] = login.body.data.session.id;
      // Todos autorizados menos otroAdmin: a los demás los frena el rol o la cuenta.
      if (who !== "otroAdmin") {
        await allow(who, "true");
      }
    }
  });

  beforeEach(async () => {
    sender.alertsEnabled = true;
    sender.send.mockReset().mockResolvedValue({ status: "SENT" });
    incidents.getOverview.mockReset();
    await prisma.pushSubscription.deleteMany({
      where: { tenantId: { in: [ids.tenant, ids.otherTenant] } },
    });
  });

  afterAll(async () => {
    const tenantIds = [ids.tenant, ids.otherTenant];
    const where = { tenantId: { in: tenantIds } };
    await prisma.pushSubscription.deleteMany({ where });
    await prisma.configuration.deleteMany({ where });
    await prisma.session.deleteMany({ where: { user: where } });
    await prisma.$executeRaw`DELETE FROM "users" WHERE "tenantId" = ANY(${tenantIds})`;
    await prisma.$executeRaw`DELETE FROM "tenants" WHERE "id" = ANY(${tenantIds})`;
    await app.close();
  });

  describe("permisos", () => {
    it("solo puede activarlos una cuenta personal de administración autorizada", async () => {
      expect(body(await call("admin", "get"))).toMatchObject({
        allowed: true,
        publicKey: "clave-publica",
        devices: [],
        preferences: {
          entry: true,
          exit: true,
          approvals: true,
          schedule: true,
        },
      });
      expect((await register("admin", "admin")).status).toBe(201);

      for (const who of ["otroAdmin", "gestion", "empleado", "tablet"]) {
        expect(body(await call(who, "get"))).toEqual({ allowed: false });
        expect((await register(who, who)).status).toBe(403);
      }
    });

    it("nunca devuelve la dirección de envío ni sus claves, y las guarda cifradas", async () => {
      await register("admin", "privado");
      const state = JSON.stringify(body(await call("admin", "get")));
      expect(state).not.toContain("web.push.apple.com");
      expect(state).not.toContain("B".repeat(87));
      const row = await prisma.pushSubscription.findFirstOrThrow({
        where: { userId: ids.admin },
      });
      expect(row.secret).not.toContain("apple");
    });

    it("rechaza destinos que no son un servicio push", async () => {
      const res = await call("admin", "post", "/devices", {
        endpoint: "https://127.0.0.1/interno",
        p256dh: "B".repeat(87),
        auth: "a".repeat(22),
        platform: "IOS",
      });
      expect(res.status).toBe(400);
    });

    it("nadie toca los dispositivos de otra persona ni de otro restaurante", async () => {
      const { id } = body(await register("admin", "mio"));
      expect(
        (await call("ajeno", "patch", `/devices/${id}`, { name: "x" })).status,
      ).toBe(404);
      expect((await call("ajeno", "post", `/devices/${id}/test`)).status).toBe(
        404,
      );
      await call("ajeno", "delete", `/devices/${id}`);
      await call("empleado", "delete", `/devices/${id}`);
      expect(await prisma.pushSubscription.count({ where: { id } })).toBe(1);
    });

    it("otra cuenta que entra en el navegador lo libera; la misma, no", async () => {
      await register("admin", "compartido");
      const release = (who: string) =>
        call(who, "post", "/release", { endpoint: endpoint("compartido") });
      expect(body(await release("admin"))).toEqual({ released: false });
      expect(body(await release("empleado"))).toEqual({ released: true });
      expect(
        await prisma.pushSubscription.count({ where: { userId: ids.admin } }),
      ).toBe(0);
    });

    it("como mucho cinco dispositivos, aunque se activen a la vez; repetir uno no suma", async () => {
      await registerDirect("admin", "d1");
      await registerDirect("admin", "d1");
      const results = await Promise.allSettled(
        ["d2", "d3", "d4", "d5", "d6", "d7"].map((name) =>
          registerDirect("admin", name),
        ),
      );
      const rejected = results.filter((res) => res.status === "rejected");
      expect(rejected).toHaveLength(2);
      for (const res of rejected) {
        expect((res as PromiseRejectedResult).reason.getStatus()).toBe(409);
      }
      expect(
        await prisma.pushSubscription.count({ where: { userId: ids.admin } }),
      ).toBe(5);
    });
  });

  describe("envío", () => {
    const NOW = new Date();
    const later = (minutes: number) =>
      new Date(NOW.getTime() + minutes * 60_000);
    const missing = (employeeId: string, since = NOW) => ({
      key: "ENTRADA:x",
      type: "SIN_ENTRADA",
      employeeId,
      employeeName: employeeId,
      since,
      plannedStart: "12:00",
      plannedEnd: "16:00",
      pendingCorrection: false,
    });
    const setCurrent = (...current: object[]) =>
      incidents.getOverview.mockResolvedValue({
        current,
        requests: [],
        reviewPunches: [],
        unpublishedWeeks: [],
      });
    /** Activa un dispositivo como si llevara un día activo. */
    const activeDevice = async (who = "admin", name = who) => {
      const { id } = await registerDirect(who, name);
      await prisma.pushSubscription.update({
        where: { id },
        data: { createdAt: later(-1440) },
      });
      return id as string;
    };
    const statuses = async (subscriptionId: string) =>
      (await prisma.pushDelivery.findMany({ where: { subscriptionId } })).map(
        (delivery) => delivery.status,
      );

    it("agrupa lo nuevo en un aviso y no lo repite", async () => {
      const id = await activeDevice();
      setCurrent(missing("e1"), missing("e2"));
      await dispatch.runTick(NOW);
      await dispatch.runTick(later(5));
      expect(sender.send).toHaveBeenCalledTimes(1);
      expect(sender.send.mock.calls[0][0].endpoint).toBe(endpoint("admin"));
      expect(sender.send.mock.calls[0][1].title).toBe("2 avisos de personal");

      setCurrent(missing("e1"), missing("e3"));
      await dispatch.runTick(later(10));
      expect(sender.send).toHaveBeenCalledTimes(2);
      expect(sender.send.mock.calls[1][1].body).toMatch(/^e3 /);
      expect(await statuses(id)).toEqual(["SENT", "SENT", "SENT"]);
    });

    it("varias pasadas a la vez avisan una sola vez", async () => {
      await activeDevice();
      setCurrent(missing("e1"), missing("e2"));
      await Promise.all([1, 2, 3, 4].map(() => dispatch.runTick(NOW)));
      expect(sender.send).toHaveBeenCalledTimes(1);
    });

    it("reintenta un rechazo temporal cuando toca y hasta tres veces", async () => {
      const id = await activeDevice();
      setCurrent(missing("e1"));
      sender.send.mockResolvedValue({
        status: "RETRY",
        retryAfterSeconds: 600,
      });
      const expected: [number, number][] = [
        [0, 1],
        [9, 1],
        [10, 2],
        [20, 3],
        [40, 3],
      ];
      for (const [minutes, calls] of expected) {
        await dispatch.runTick(later(minutes));
        expect(sender.send).toHaveBeenCalledTimes(calls);
      }
      expect(await statuses(id)).toEqual(["RETRY"]);
    });

    it("con resultado incierto, o parado a mitad del envío, no repite", async () => {
      const id = await activeDevice();
      setCurrent(missing("e1"));
      sender.send.mockResolvedValue({ status: "UNKNOWN" });
      await dispatch.runTick(NOW);
      await dispatch.runTick(later(30));
      expect(await statuses(id)).toEqual(["UNKNOWN"]);

      await prisma.pushDelivery.updateMany({
        where: { subscriptionId: id },
        data: { status: "CLAIMED" },
      });
      await dispatch.runTick(later(60));
      expect(sender.send).toHaveBeenCalledTimes(1);
    });

    it("borra el dispositivo que ya no existe", async () => {
      const id = await activeDevice();
      setCurrent(missing("e1"));
      sender.send.mockResolvedValue({ status: "GONE" });
      await dispatch.runTick(NOW);
      expect(await prisma.pushSubscription.count({ where: { id } })).toBe(0);
      expect(await statuses(id)).toEqual([]);
    });

    it("no avisa de lo viejo, de lo anterior a la activación ni de lo ya resuelto", async () => {
      const id = await activeDevice();
      setCurrent(missing("e1", later(-121)));
      await dispatch.runTick(NOW);

      await prisma.pushSubscription.update({
        where: { id },
        data: { createdAt: later(-10) },
      });
      setCurrent(missing("e1", later(-11)));
      await dispatch.runTick(NOW);

      setCurrent();
      await dispatch.runTick(NOW);
      expect(sender.send).not.toHaveBeenCalled();
    });

    it("respeta los avisos elegidos", async () => {
      await activeDevice();
      const preferences = {
        entry: false,
        exit: true,
        approvals: true,
        schedule: true,
      };
      const saved = await call("admin", "put", "/preferences", preferences);
      expect(body(saved)).toEqual(preferences);
      setCurrent(missing("e1"));
      await dispatch.runTick(NOW);
      expect(sender.send).not.toHaveBeenCalled();
      await call("admin", "put", "/preferences", {
        ...preferences,
        entry: true,
      });
    });

    it("deja de avisar al quitar la autorización, el rol, la cuenta o el módulo", async () => {
      await activeDevice();
      setCurrent(missing("e1"));
      const setUser = (data: object) =>
        prisma.user.update({ where: { id: ids.admin }, data });
      const setModule = (value: string) =>
        prisma.configuration.update({
          where: {
            tenantId_key: {
              tenantId: ids.tenant,
              key: "modules.check-in.enabled",
            },
          },
          data: { value },
        });
      const cases: [() => Promise<unknown>, () => Promise<unknown>][] = [
        [() => allow("admin", "false"), () => allow("admin", "true")],
        [() => setUser({ role: "USER" }), () => setUser({ role: "ADMIN" })],
        [() => setUser({ isActive: false }), () => setUser({ isActive: true })],
        [
          () => setUser({ isSharedAccount: true }),
          () => setUser({ isSharedAccount: false }),
        ],
        [() => setModule("false"), () => setModule("true")],
      ];
      for (const [remove, restore] of cases) {
        await remove();
        try {
          await dispatch.runTick(NOW);
          expect(sender.send).not.toHaveBeenCalled();
        } finally {
          await restore();
        }
      }
      // Los casos anteriores no han gastado el aviso.
      await dispatch.runTick(NOW);
      expect(sender.send).toHaveBeenCalledTimes(1);
    });

    it("si la autorización se retira mientras se calcula, no se envía", async () => {
      await activeDevice();
      incidents.getOverview.mockImplementation(async () => {
        await allow("admin", "false");
        return {
          current: [missing("e1")],
          requests: [],
          reviewPunches: [],
          unpublishedWeeks: [],
        };
      });
      try {
        await dispatch.runTick(NOW);
        expect(sender.send).not.toHaveBeenCalled();
      } finally {
        await allow("admin", "true");
      }
    });

    it("cada restaurante recibe lo suyo, y el fallo de uno no afecta a otro", async () => {
      await activeDevice("admin");
      await activeDevice("ajeno");
      incidents.getOverview.mockImplementation(async (tenantId: string) => {
        if (tenantId === ids.tenant) {
          throw new Error("fallo simulado");
        }
        return {
          current: [missing("suyo")],
          requests: [],
          reviewPunches: [],
          unpublishedWeeks: [],
        };
      });
      await dispatch.runTick(NOW);
      expect(sender.send).toHaveBeenCalledTimes(1);
      expect(sender.send.mock.calls[0][0].endpoint).toBe(endpoint("ajeno"));
    });

    it("apagado no envía avisos, pero la prueba sí funciona", async () => {
      const id = await activeDevice();
      sender.alertsEnabled = false;
      setCurrent(missing("e1"));
      await dispatch.runTick(NOW);
      expect(incidents.getOverview).not.toHaveBeenCalled();
      expect(sender.send).not.toHaveBeenCalled();

      const test = await call("admin", "post", `/devices/${id}/test`);
      expect(body(test)).toEqual({ status: "SENT" });
      const [device] = body(await call("admin", "get")).devices;
      expect(device.lastAcceptedAt).not.toBeNull();
    });
  });
});
