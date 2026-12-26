import { BadRequestException } from "@nestjs/common";
import { PrismaService } from "../../../common/services/prisma.service";
import { NotificationsService } from "../../core/notifications.service";
import { ModulesService } from "../../modules/modules.service";
import { PortionLedgerService } from "./portion-ledger.service";
import { PortionSettingsService } from "./portion-settings.service";

/**
 * Prisma en memoria mínimo: lo justo para el reparto FIFO, las ventas y los
 * avisos. `$transaction` pasa el propio fake como tx.
 */
function makeDb() {
  const db = {
    counters: [] as any[],
    labels: [] as any[],
    movements: [] as any[],
    dishes: [] as any[],
    saleLines: [] as any[],
    tickets: [] as any[],
    pushes: [] as any[],
    config: null as any,
    settings: [] as { key: string; value: string }[],
  };
  const matchLabel = (l: any, where: any) =>
    (where.portionCounterId === undefined ||
      l.portionCounterId === where.portionCounterId) &&
    (where.voidedAt === undefined || l.voidedAt === where.voidedAt) &&
    (where.retiredAt === undefined || l.retiredAt === where.retiredAt) &&
    (where.portionsRemaining?.gt === undefined ||
      (l.portionsRemaining ?? 0) > where.portionsRemaining.gt);
  const applyNum = (target: any, field: string, v: any) => {
    if (v && typeof v === "object") {
      if ("increment" in v) {
        target[field] += v.increment;
      }
      if ("decrement" in v) {
        target[field] -= v.decrement;
      }
    } else if (v !== undefined) {
      target[field] = v;
    }
  };

  const prisma: any = {
    $executeRaw: jest.fn().mockResolvedValue(0),
    $transaction: jest.fn((fn: any) => fn(prisma)),
    portionCounter: {
      findFirst: jest.fn(
        async ({ where }: any) =>
          db.counters.find(
            (c) =>
              (!where.id || c.id === where.id) &&
              (!where.tenantId || c.tenantId === where.tenantId) &&
              (where.active === undefined || c.active === where.active) &&
              (!where.recipeId || c.recipeId === where.recipeId) &&
              (!where.productId || c.productId === where.productId),
          ) ?? null,
      ),
      findUniqueOrThrow: jest.fn(async ({ where }: any) =>
        db.counters.find((c) => c.id === where.id),
      ),
      update: jest.fn(async ({ where, data }: any) => {
        const c = db.counters.find((x) => x.id === where.id);
        for (const [k, v] of Object.entries(data)) {
          applyNum(c, k, v);
        }
        return c;
      }),
    },
    foodLabel: {
      findMany: jest.fn(async ({ where, orderBy }: any) => {
        const rows = db.labels.filter((l) => matchLabel(l, where));
        const asc = orderBy?.[0]?.preparedAt !== "desc";
        return rows.sort((a, b) =>
          asc ? a.preparedAt - b.preparedAt : b.preparedAt - a.preparedAt,
        );
      }),
      findFirst: jest.fn(async (args: any) => {
        const rows = await prisma.foodLabel.findMany(args);
        return rows[0] ?? null;
      }),
      aggregate: jest.fn(async ({ where }: any) => ({
        _sum: {
          portionsRemaining: db.labels
            .filter((l) => matchLabel(l, where))
            .reduce((s, l) => s + (l.portionsRemaining ?? 0), 0),
        },
      })),
      update: jest.fn(async ({ where, data }: any) => {
        const l = db.labels.find((x) => x.id === where.id);
        for (const [k, v] of Object.entries(data)) {
          applyNum(l, k, v);
        }
        return l;
      }),
    },
    portionMovement: {
      create: jest.fn(async ({ data }: any) => {
        db.movements.push(data);
        return data;
      }),
      findMany: jest.fn(async ({ where }: any) =>
        where.type === "ORDER"
          ? db.movements
              .filter((m) => m.type === "ORDER")
              .map((m) => ({ cuinerTicketId: null, shortfall: false, ...m }))
          : where.cuinerSaleLineId
            ? db.movements.filter((m) =>
                where.cuinerSaleLineId.in.includes(m.cuinerSaleLineId),
              )
            : db.movements
                .filter(
                  (m) =>
                    m.counterId === where.counterId &&
                    m.foodLabelId === where.foodLabelId &&
                    m.shortfall === where.shortfall &&
                    where.type.in.includes(m.type) &&
                    (m.createdAt ?? new Date()) >= where.createdAt.gte &&
                    (m.quantity > 0 || m.reason === where.OR[1].reason),
                )
                .map((m) => ({ createdAt: new Date(), ...m }))
                .reverse(),
      ),
      groupBy: jest.fn(async ({ where }: any) =>
        where.counterId.in.flatMap((counterId: string) => {
          const counts = db.movements
            .filter(
              (m) =>
                m.counterId === counterId &&
                (m.type === "RECOUNT" ||
                  (m.type === "ADJUST" && /recuento/i.test(m.reason ?? ""))),
            )
            .map((m) => (m.createdAt ?? new Date()).getTime());
          return counts.length
            ? [
                {
                  counterId,
                  _max: { createdAt: new Date(Math.max(...counts)) },
                },
              ]
            : [];
        }),
      ),
      findFirst: jest.fn(async ({ where }: any) => {
        const types = where.type?.in ?? [where.type];
        const hits = db.movements.filter(
          (m) =>
            m.counterId === where.counterId &&
            m.quantity > 0 &&
            types.includes(m.type) &&
            (where.cuinerRegistroId?.not !== null ||
              (m.cuinerRegistroId !== null &&
                m.cuinerRegistroId !== undefined)),
        );
        return hits.length
          ? { ...hits[hits.length - 1], createdAt: new Date() }
          : null;
      }),
    },
    portionCounterDish: {
      findMany: jest.fn(async ({ where }: any = {}) =>
        db.dishes.filter(
          (d) =>
            (!where?.counterId || d.counterId === where.counterId) &&
            // `counter: { cuinerAvailable: null }` = contador que Cuiner no lleva.
            (where?.counter?.cuinerAvailable !== null ||
              (db.counters.find((c) => c.id === d.counterId)?.cuinerAvailable ??
                null) === null),
        ),
      ),
      count: jest.fn(
        async ({ where }: any) =>
          db.dishes.filter(
            (d) =>
              d.counterId === where.counterId &&
              d.tipo === where.tipo &&
              !!d.perPiece === where.perPiece,
          ).length,
      ),
    },
    configuration: {
      findMany: jest.fn(async () => db.settings),
    },
    cuinerConfig: {
      findUnique: jest.fn(async () => db.config),
      update: jest.fn(async ({ data }: any) => Object.assign(db.config, data)),
    },
    portionCuinerPush: {
      create: jest.fn(async ({ data }: any) => {
        db.pushes.push(data);
        return data;
      }),
    },
    cuinerTicket: {
      findMany: jest.fn(async ({ where }: any) =>
        db.tickets.filter(
          (t) =>
            !where.idVentasCab || where.idVentasCab.in.includes(t.idVentasCab),
        ),
      ),
    },
    cuinerSaleLine: {
      // Sin `fecha` explícita, la venta es del día (Madrid) en que se recibió.
      findMany: jest.fn(async () =>
        db.saleLines.map((l) => ({
          fecha: new Date(
            `${new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(l.createdAt)}T00:00:00Z`,
          ),
          ...l,
        })),
      ),
    },
  };
  return { db, prisma };
}

describe("PortionLedgerService", () => {
  const T = "t1";
  let db: ReturnType<typeof makeDb>["db"];
  let prisma: any;
  let modules: { isModuleEnabled: jest.Mock };
  let notifications: { createNotification: jest.Mock };
  let ledger: PortionLedgerService;

  const counter = (over: Partial<any> = {}) => ({
    id: "pc1",
    tenantId: T,
    name: "Solomillo",
    recipeId: null,
    productId: "p1",
    minPortions: 2,
    unlabeledPortions: 0,
    belowMinNotifiedAt: null,
    outNotifiedAt: null,
    active: true,
    ...over,
  });
  const label = (id: string, day: number, remaining: number) => ({
    id,
    portionCounterId: "pc1",
    portionsRemaining: remaining,
    voidedAt: null,
    retiredAt: null,
    preparedAt: new Date(2026, 10, day).getTime(),
  });

  beforeEach(() => {
    ({ db, prisma } = makeDb());
    modules = { isModuleEnabled: jest.fn().mockResolvedValue(true) };
    notifications = { createNotification: jest.fn() };
    ledger = new PortionLedgerService(
      prisma as PrismaService,
      modules as unknown as ModulesService,
      notifications as unknown as NotificationsService,
      new PortionSettingsService(prisma as PrismaService),
    );
  });

  describe("counterForNewLabel", () => {
    it("exige raciones si el artículo tiene contador", async () => {
      db.counters.push(counter());
      await expect(
        ledger.counterForNewLabel(T, { productId: "p1" }, undefined),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        ledger.counterForNewLabel(T, { productId: "p1" }, 6),
      ).resolves.toBe("pc1");
    });

    it("no cuenta si el módulo está desactivado o no hay contador", async () => {
      db.counters.push(counter());
      await expect(
        ledger.counterForNewLabel(T, { productId: "otro" }, 3),
      ).resolves.toBeNull();
      modules.isModuleEnabled.mockResolvedValue(false);
      await expect(
        ledger.counterForNewLabel(T, { productId: "p1" }, undefined),
      ).resolves.toBeNull();
    });
  });

  describe("availableByProduct", () => {
    const productCounter = (over: object) => ({
      tenantId: "t1",
      active: true,
      unlabeledPortions: 0,
      ...over,
    });
    beforeEach(() => {
      prisma.portionCounter.findMany = jest.fn(async ({ where }: any) =>
        db.counters.filter(
          (c) =>
            c.tenantId === where.tenantId &&
            c.active === where.active &&
            where.productId.in.includes(c.productId),
        ),
      );
      db.counters.push(
        productCounter({
          id: "c-lomo",
          productId: "lomo",
          unlabeledPortions: 5,
        }),
        productCounter({ id: "c-off", productId: "atun", active: false }),
      );
      db.labels.push({
        id: "l-lomo",
        portionCounterId: "c-lomo",
        portionsRemaining: 54,
        voidedAt: null,
        retiredAt: null,
        preparedAt: new Date(),
      });
    });

    it("suma etiquetas y sin etiquetar, y deja fuera los inactivos", async () => {
      const result = await ledger.availableByProduct("t1", ["lomo", "atun"]);
      expect([...result]).toEqual([["lomo", 59]]);
    });

    it("no devuelve nada si el local no usa el contador", async () => {
      jest.spyOn(ledger, "isEnabled").mockResolvedValue(false);
      expect((await ledger.availableByProduct("t1", ["lomo"])).size).toBe(0);
    });
  });

  describe("ajustes y recuento", () => {
    it("un ajuste negativo gasta primero lo contado a mano y luego la etiqueta más antigua", async () => {
      db.counters.push(counter({ unlabeledPortions: 1 }));
      db.labels.push(label("nueva", 5, 4), label("vieja", 1, 2));
      await ledger.adjust(T, "pc1", -2, "Se cayó al suelo", { id: "u1" });
      expect(db.counters[0].unlabeledPortions).toBe(0);
      expect(db.labels.find((l) => l.id === "vieja").portionsRemaining).toBe(1);
      expect(db.labels.find((l) => l.id === "nueva").portionsRemaining).toBe(4);
      expect(db.movements.map((m) => m.quantity)).toEqual([-1, -1]);
    });

    it("rechaza un ajuste negativo mayor que lo disponible (para eso está el recuento)", async () => {
      db.counters.push(counter());
      db.labels.push(label("a", 1, 2));
      await expect(
        ledger.adjust(T, "pc1", -3, "error", { id: "u1" }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(db.movements).toHaveLength(0);
    });

    it("el recuento al alza entra como raciones sin etiqueta y deja traza", async () => {
      db.counters.push(counter());
      db.labels.push(label("a", 1, 3));
      await ledger.recount(T, "pc1", 7, undefined, { id: "u1", name: "Ana" });
      expect(db.counters[0].unlabeledPortions).toBe(4);
      expect(db.movements[0]).toMatchObject({
        type: "RECOUNT",
        quantity: 4,
        reason: "Recuento: 3 → 7",
        userName: "Ana",
      });
    });

    it("un recuento que coincide también queda registrado, sin mover nada", async () => {
      db.counters.push(counter({ unlabeledPortions: 5 }));
      db.config = { enabled: true, portionCursor: 100 };
      await ledger.recount(T, "pc1", 5, undefined, { id: "u1", name: "Ana" });
      expect(db.movements).toEqual([
        expect.objectContaining({
          type: "RECOUNT",
          quantity: 0,
          reason: "Recuento: 5 → 5",
        }),
      ]);
      expect(db.counters[0].unlabeledPortions).toBe(5);
      expect(db.pushes).toHaveLength(0);
    });
  });

  describe("applySales", () => {
    beforeEach(() => {
      db.counters.push(counter({ minPortions: 3 }));
      db.dishes.push({
        tenantId: T,
        counterId: "pc1",
        tipo: "P",
        producto: "00403",
        portionsPerSale: 1,
        createdAt: new Date(Date.now() - 3_600_000),
      });
    });

    it("descuenta FIFO, marca el faltante y avisa una sola vez", async () => {
      db.labels.push(label("a", 1, 2));
      db.saleLines.push({
        id: "s1",
        tipo: "P",
        producto: "00403",
        unidades: 3,
        createdAt: new Date(),
      });
      await expect(ledger.applySales(T)).resolves.toBe(1);
      expect(db.labels[0].portionsRemaining).toBe(0);
      expect(db.movements).toEqual([
        expect.objectContaining({
          type: "SALE",
          quantity: -2,
          foodLabelId: "a",
        }),
        expect.objectContaining({ quantity: -1, shortfall: true }),
      ]);
      expect(notifications.createNotification).toHaveBeenCalledTimes(1);
      expect(notifications.createNotification.mock.calls[0][1]).toMatchObject({
        type: "PORTIONS_OUT",
      });

      // Reenvío del conector: misma línea, no vuelve a descontar ni avisar.
      await expect(ledger.applySales(T)).resolves.toBe(0);
      expect(db.movements).toHaveLength(2);
      expect(notifications.createNotification).toHaveBeenCalledTimes(1);
    });

    it("ignora ventas recibidas antes de enlazar el plato", async () => {
      db.labels.push(label("a", 1, 5));
      db.saleLines.push({
        id: "vieja",
        tipo: "P",
        producto: "00403",
        unidades: 1,
        createdAt: new Date(Date.now() - 7_200_000),
      });
      await expect(ledger.applySales(T)).resolves.toBe(0);
      expect(db.labels[0].portionsRemaining).toBe(5);
    });

    it("ignora tickets antiguos que llegan tarde (vendidos antes de enlazar el plato)", async () => {
      db.labels.push(label("a", 1, 5));
      db.saleLines.push({
        id: "octubre",
        tipo: "P",
        producto: "00403",
        unidades: 1,
        fecha: new Date("2026-10-23T00:00:00Z"),
        createdAt: new Date(),
      });
      await expect(ledger.applySales(T)).resolves.toBe(0);
      expect(db.labels[0].portionsRemaining).toBe(5);
    });

    it("una devolución (unidades negativas) vuelve a la etiqueta más reciente", async () => {
      db.labels.push(label("vieja", 1, 1), label("nueva", 3, 1));
      db.saleLines.push({
        id: "s2",
        tipo: "P",
        producto: "00403",
        unidades: -1,
        createdAt: new Date(),
      });
      await ledger.applySales(T);
      expect(db.labels.find((l) => l.id === "nueva").portionsRemaining).toBe(2);
    });

    it("un plato vendido al peso resta una pieza por venta, no los kilos", async () => {
      db.dishes[0].perPiece = true;
      db.labels.push(label("a", 1, 4));
      db.saleLines.push({
        id: "chuleton",
        tipo: "P",
        producto: "00403",
        unidades: 0.88,
        createdAt: new Date(),
      });
      await ledger.applySales(T);
      expect(db.labels[0].portionsRemaining).toBe(3);
    });

    describe("ventas y último recuento", () => {
      const NOW = new Date("2026-12-25T07:35:00Z");
      const sale = (id: string, idVentasCab: number, over = {}) => ({
        id,
        idVentasCab,
        tipo: "P",
        producto: "00403",
        unidades: 1,
        fecha: new Date("2026-12-24T00:00:00Z"),
        createdAt: NOW,
        ...over,
      });
      const ticket = (
        idVentasCab: number,
        openedAt: string,
        closedAt: string,
      ) => ({
        idVentasCab,
        fecha: new Date("2026-12-24T00:00:00Z"),
        openedAt,
        closedAt,
      });

      beforeEach(() => {
        jest.useFakeTimers({ now: NOW, doNotFake: ["setImmediate"] });
        db.dishes[0].createdAt = new Date("2026-12-01T00:00:00Z");
        db.counters[0].unlabeledPortions = 10;
        // Contado el 24/12 a las 17:25 (hora de Madrid).
        db.movements.push({
          counterId: "pc1",
          type: "ADJUST",
          quantity: 10,
          reason: "recuento",
          createdAt: new Date("2026-12-24T16:25:00Z"),
        });
      });
      afterEach(() => jest.useRealTimers());

      it("no resta lo servido antes de contar; lo de después, sí", async () => {
        db.saleLines.push(sale("comida", 1), sale("cena", 2));
        db.tickets.push(
          ticket(1, "14:38", "17:43"),
          ticket(2, "21:10", "22:40"),
        );
        await expect(ledger.applySales(T)).resolves.toBe(1);
        expect(db.counters[0].unlabeledPortions).toBe(9);
        expect(db.movements.at(-1)).toMatchObject({ cuinerSaleLineId: "cena" });
      });

      it("sin la hora del ticket espera; cuando llega, decide", async () => {
        db.saleLines.push(sale("cena", 2));
        await expect(ledger.applySales(T)).resolves.toBe(0);
        db.tickets.push(ticket(2, "21:10", "22:40"));
        await ledger.applyTickets(T);
        expect(db.counters[0].unlabeledPortions).toBe(9);
      });

      it("si el ticket no llega en un día, la venta se resta", async () => {
        db.saleLines.push(
          sale("cena", 2, { createdAt: new Date(NOW.getTime() - 90_000_000) }),
        );
        await expect(ledger.applySales(T)).resolves.toBe(1);
      });
    });

    it("con el módulo desactivado no hace nada", async () => {
      modules.isModuleEnabled.mockResolvedValue(false);
      db.saleLines.push({
        id: "s3",
        tipo: "P",
        producto: "00403",
        unidades: 1,
        createdAt: new Date(),
      });
      await expect(ledger.applySales(T)).resolves.toBe(0);
      expect(db.movements).toHaveLength(0);
    });
  });

  describe("Contador de platos de Cuiner en vivo", () => {
    const dish = (over: Partial<any> = {}) => ({
      tenantId: T,
      counterId: "pc1",
      tipo: "P",
      producto: "00745",
      portionsPerSale: 1,
      perPiece: false,
      createdAt: new Date(Date.now() - 3_600_000),
      ...over,
    });
    const row = (
      id: number,
      operacion: string,
      unidades: number,
      over = {},
    ) => ({
      id,
      plato: "00745",
      operacion,
      unidades,
      cajero: "TPV1",
      mesa: "4",
      ...over,
    });

    beforeEach(() => {
      db.counters.push(counter({ minPortions: 0, unlabeledPortions: 5 }));
      db.dishes.push(dish());
      db.config = { enabled: true, portionCursor: 100 };
    });

    it("descuenta al pedir, devuelve al anular y suma lo cargado en Cuiner", async () => {
      const res = await ledger.applyCuinerRegistro(T, 100, 104, [
        row(101, "Salida", 2),
        row(102, "Borrado", -1),
        row(103, "Stock", 4, { cajero: "KDS:Cocina", mesa: null }),
        row(104, "Salida", 1, { plato: "99999" }),
      ]);
      expect(res).toEqual({ applied: 3, cursor: 104 });
      expect(db.counters[0].unlabeledPortions).toBe(8);
      expect(db.config.portionCursor).toBe(104);
      expect(db.movements.map((m) => [m.type, m.quantity])).toEqual([
        ["ORDER", -2],
        ["ORDER", 1],
        ["CUINER_LOAD", 4],
      ]);
      expect(db.movements[0]).toMatchObject({
        cuinerRegistroId: 101,
        reason: "Pedido en Cuiner · mesa 4 · TPV1",
      });
      // Lo que viene de Cuiner no se devuelve a Cuiner.
      expect(db.pushes).toHaveLength(0);
    });

    it("no repite un lote que no empieza donde quedó el anterior", async () => {
      const res = await ledger.applyCuinerRegistro(T, 90, 101, [
        row(101, "Salida", 1),
      ]);
      expect(res).toEqual({ applied: 0, cursor: 100 });
      expect(db.movements).toHaveLength(0);
    });

    it("ignora lo que escribió ChefChek; en platos por piezas cuenta piezas", async () => {
      db.dishes[0].perPiece = true;
      await ledger.applyCuinerRegistro(T, 100, 103, [
        row(101, "Stock", 3, { cajero: "ChefChek" }),
        row(102, "Stock", 19, { cajero: "KDS:Cocina" }),
        row(103, "Salida", 0.85),
      ]);
      expect(db.movements.map((m) => [m.type, m.quantity])).toEqual([
        ["CUINER_LOAD", 19],
        ["ORDER", -1],
      ]);
    });

    it("lo que cambia en ChefChek queda pendiente de escribir en Cuiner", async () => {
      await ledger.recount(T, "pc1", 9, undefined, { id: "u1" });
      await ledger.adjust(T, "pc1", -2, "Se quemó", { id: "u1" });
      expect(db.pushes.map((p) => [p.quantity, p.reason])).toEqual([
        [4, "RECOUNT"],
        [-2, "ADJUST"],
      ]);
    });

    it("sin enlace en vivo no encola nada", async () => {
      db.config.portionCursor = null;
      await ledger.adjust(T, "pc1", 1, "x", { id: "u1" });
      expect(db.pushes).toHaveLength(0);
    });

    it("un plato por piezas se carga solo en el TPV: ni etiqueta ni recuento", async () => {
      db.dishes[0].perPiece = true;
      await expect(
        ledger.counterForNewLabel(T, { productId: "p1" }, undefined),
      ).resolves.toBeNull();
      await expect(
        ledger.recount(T, "pc1", 9, undefined, { id: "u1" }),
      ).rejects.toThrow("se carga en el Contador de platos de Cuiner");
      expect(db.pushes).toHaveLength(0);
    });

    it("«En el TPV»: la etiqueta no suma y no se puede ajustar", async () => {
      db.settings.push({ key: "RACIONES_LOAD_SOURCE", value: "TPV" });
      await expect(
        ledger.counterForNewLabel(T, { productId: "p1" }, 4),
      ).resolves.toBeNull();
      await expect(
        ledger.adjust(T, "pc1", 2, "x", { id: "u1" }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it("«Solo en ChefChek»: las cargas del TPV no cuentan, los pedidos sí", async () => {
      db.settings.push({ key: "RACIONES_LOAD_SOURCE", value: "CHEFCHEK" });
      await ledger.applyCuinerRegistro(T, 100, 102, [
        row(101, "Stock", 4, { cajero: "KDS:Cocina" }),
        row(102, "Salida", 1),
      ]);
      expect(db.movements.map((m) => [m.type, m.quantity])).toEqual([
        ["ORDER", -1],
      ]);
      await ledger.adjust(T, "pc1", 1, "x", { id: "u1" });
      expect(db.pushes).toHaveLength(0);
    });

    it("«En los dos»: carga en ChefChek y en Cuiner seguidas → aviso de carga doble", async () => {
      await ledger.recount(T, "pc1", 15, undefined, { id: "u1", name: "Ana" });
      await ledger.applyCuinerRegistro(T, 100, 101, [
        row(101, "Stock", 10, { cajero: "KDS:Cocina", mesa: null }),
      ]);
      const titles = notifications.createNotification.mock.calls.map(
        (c: any[]) => c[1].title,
      );
      expect(titles).toContain("¿Carga doble? Solomillo");
    });

    describe("pedidos repetidos en el TPV", () => {
      const at = (hhmm: string) => new Date(`2026-12-25T${hhmm}:00+01:00`);
      const order = (quantity: number, time: string, mesa = "101") => ({
        counterId: "pc1",
        type: "ORDER",
        quantity,
        reason: `Pedido en Cuiner · mesa ${mesa} · TPV1`,
        createdAt: at(time),
      });
      const table = (id: number, mesa: string, charged: number) => {
        db.tickets.push({
          idVentasCab: id,
          fecha: new Date("2026-12-25T00:00:00Z"),
          mesa,
          openedAt: "14:05",
          closedAt: "18:03",
        });
        db.saleLines.push({
          id: `l${id}`,
          idVentasCab: id,
          tipo: "P",
          producto: "00745",
          unidades: charged,
          createdAt: at("18:10"),
        });
      };

      beforeEach(() => {
        jest.useFakeTimers({
          now: new Date("2026-12-26T07:40:00Z"),
          doNotFake: ["setImmediate"],
        });
        db.counters[0].cuinerAvailable = 5;
        db.movements.push(
          order(-3, "14:23"),
          order(-1, "14:24"),
          order(-1, "14:24"),
          order(-3, "14:24"),
          order(-1, "18:03"),
          order(1, "18:03"),
          order(-1, "18:03"),
        );
        table(1, "101", 3);
      });
      afterEach(() => jest.useRealTimers());

      it("al cobrar devuelve lo pedido de más, también en Cuiner y una sola vez", async () => {
        await expect(ledger.applyTickets(T)).resolves.toBe(1);
        expect(db.counters[0].unlabeledPortions).toBe(11);
        expect(db.pushes).toEqual([expect.objectContaining({ quantity: 6 })]);
        expect(db.movements.at(-1)).toMatchObject({
          type: "ORDER",
          quantity: 6,
          reason: "Pedido repetido en el TPV: mesa 101, 9 pedidas y 3 cobradas",
        });
        await expect(ledger.applyTickets(T)).resolves.toBe(0);
        expect(db.pushes).toHaveLength(1);
      });

      it("un recuento posterior ya lo corrigió: no se toca", async () => {
        db.movements.push({
          counterId: "pc1",
          type: "RECOUNT",
          quantity: 0,
          createdAt: at("19:00"),
        });
        await expect(ledger.applyTickets(T)).resolves.toBe(0);
        expect(db.pushes).toHaveLength(0);
      });

      it("un plato que se carga solo en el TPV no se corrige", async () => {
        db.settings.push({ key: "RACIONES_LOAD_SOURCE", value: "TPV" });
        await expect(ledger.applyTickets(T)).resolves.toBe(0);
      });
    });

    describe("raciones sumadas sin etiqueta y etiquetadas después", () => {
      const actor = { id: "u1", name: "Cocina" };
      const emit = (id: string, portions: number, already?: boolean) => {
        const l = label(id, 9, portions);
        db.labels.push(l);
        return ledger.recordLabelIn(T, l, actor, already);
      };
      const pushed = () => db.pushes.reduce((s, p) => s + p.quantity, 0);
      const titles = () =>
        notifications.createNotification.mock.calls.map(
          (c: any[]) => c[1].title,
        );

      beforeEach(async () => {
        await ledger.adjust(T, "pc1", 18, "Recién limpiados", actor);
      });

      it("el formulario sabe cuántas hay cargadas sin etiqueta", async () => {
        const summary = await ledger.counterSummary(T, { productId: "p1" });
        expect(summary).toMatchObject({
          available: 23,
          recentLoad: { quantity: 18, userName: "Cocina" },
        });
      });

      it("una carga fuera de la ventana no cuenta como reciente", async () => {
        db.movements[0].createdAt = new Date(Date.now() - 13 * 3_600_000);
        const summary = await ledger.counterSummary(T, { productId: "p1" });
        expect(summary?.recentLoad).toBeNull();
      });

      it("si son las mismas no suman otra vez, ni en ChefChek ni en Cuiner", async () => {
        await emit("l1", 18, true);
        expect(await ledger.available(prisma, "pc1")).toBe(23);
        expect(db.counters[0].unlabeledPortions).toBe(5);
        expect(pushed()).toBe(18);
        expect(titles()).toEqual([]);
      });

      it("si la etiqueta lleva más, solo suma la diferencia", async () => {
        await emit("l1", 20, true);
        expect(await ledger.available(prisma, "pc1")).toBe(25);
        expect(pushed()).toBe(20);
      });

      it("repartidas en dos etiquetas, la segunda solo toma lo que falta", async () => {
        await emit("l1", 10, true);
        await emit("l2", 10, true);
        expect(await ledger.available(prisma, "pc1")).toBe(25);
        expect(db.counters[0].unlabeledPortions).toBe(5);
        const summary = await ledger.counterSummary(T, { productId: "p1" });
        expect(summary?.recentLoad).toBeNull();
      });

      it("si son otras, suman y no avisa", async () => {
        await emit("l1", 18, false);
        expect(await ledger.available(prisma, "pc1")).toBe(41);
        expect(pushed()).toBe(36);
        expect(titles()).toEqual([]);
      });

      it("sin respuesta suman, pero avisa de una posible carga doble", async () => {
        await emit("l1", 18);
        expect(await ledger.available(prisma, "pc1")).toBe(41);
        expect(titles()).toEqual(["¿Carga doble? Solomillo"]);
      });
    });

    it("con enlace en vivo, lo cobrado no vuelve a descontar", async () => {
      db.counters[0].cuinerAvailable = 5;
      db.saleLines.push({
        id: "s1",
        tipo: "P",
        producto: "00745",
        unidades: 1,
        createdAt: new Date(),
      });
      await expect(ledger.applySales(T)).resolves.toBe(0);
      expect(db.counters[0].unlabeledPortions).toBe(5);
    });

    it("con enlace en vivo, un contador que Cuiner no lleva descuenta al cobrar", async () => {
      db.counters[0].cuinerAvailable = null;
      db.saleLines.push({
        id: "s1",
        tipo: "P",
        producto: "00745",
        unidades: 2,
        createdAt: new Date(),
      });
      await expect(ledger.applySales(T)).resolves.toBe(1);
      expect(db.counters[0].unlabeledPortions).toBe(3);
      expect(db.movements).toEqual([
        expect.objectContaining({ type: "SALE", quantity: -2 }),
      ]);
    });
  });
});
