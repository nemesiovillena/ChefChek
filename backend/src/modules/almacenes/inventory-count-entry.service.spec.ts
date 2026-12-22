import { BadRequestException, NotFoundException } from "@nestjs/common";
import { InventoryCountEntryService } from "./inventory-count-entry.service";

const cola = {
  id: "cola",
  name: "Coca-Cola",
  storedClean: false,
  referenceUnit: "ud",
  purchaseFormat: "Caja 24",
  unitSize: 24,
};

/**
 * Prisma en memoria: entradas de recuento y líneas del inventario, con la
 * transacción pasando el mismo cliente. `status` es el estado del inventario
 * que devuelve el SELECT … FOR UPDATE.
 */
function makePrisma(opts: { status?: string | null; product?: any } = {}) {
  const entries: any[] = [];
  const items = new Map<string, any>();
  const key = (w: any) => `${w.productId}:${w.state}`;
  let seq = 0;
  const prisma: any = {
    product: {
      updateMany: jest.fn(),
      findFirst: jest.fn(async () =>
        opts.product === undefined ? cola : opts.product,
      ),
    },
    warehouse: { findFirst: jest.fn(async () => ({ id: "w1" })) },
    productShelf: { upsert: jest.fn(), deleteMany: jest.fn() },
    $queryRaw: jest.fn(async () =>
      opts.status === null ? [] : [{ status: opts.status ?? "PENDING" }],
    ),
    inventoryCountEntry: {
      create: jest.fn(async ({ data }: any) => {
        const entry = { id: `e${++seq}`, ...data };
        entries.push(entry);
        return entry;
      }),
      findFirst: jest.fn(
        async ({ where }: any) =>
          entries.find(
            (e) => e.id === where.id && e.inventoryId === where.inventoryId,
          ) ?? null,
      ),
      delete: jest.fn(async ({ where }: any) => {
        entries.splice(
          entries.findIndex((e) => e.id === where.id),
          1,
        );
      }),
      aggregate: jest.fn(async ({ where }: any) => {
        const mine = entries.filter((e) => key(e) === key(where));
        return {
          _sum: { quantity: mine.reduce((t, e) => t + e.quantity, 0) },
          _count: { _all: mine.length },
        };
      }),
    },
    inventoryItem: {
      findUnique: jest.fn(
        async ({ where }: any) =>
          items.get(key(where.inventoryId_productId_state)) ?? null,
      ),
      upsert: jest.fn(async ({ where, create, update }: any) => {
        const k = key(where.inventoryId_productId_state);
        items.set(k, { ...(items.get(k) ?? create), ...update });
      }),
      deleteMany: jest.fn(async ({ where }: any) => items.delete(key(where))),
    },
  };
  prisma.$transaction = jest.fn(async (fn: any) => fn(prisma));
  return { prisma, entries, items };
}

describe("InventoryCountEntryService.addEntry", () => {
  it("suma los recuentos de varias personas en la línea del inventario", async () => {
    const { prisma, items } = makePrisma();
    const service = new InventoryCountEntryService(prisma);

    await service.addEntry("t1", "ana", "inv", "cola", { boxes: 1 });
    const result = await service.addEntry("t1", "luis", "inv", "cola", {
      loose: 12,
    });

    expect(result.counted).toBe(36);
    expect(items.get("cola:RAW")).toMatchObject({
      actualQuantity: 36,
      quantity: 36,
    });
  });

  it("calcula el total con el formato del artículo, no con lo que mande el cliente", async () => {
    const { prisma, entries } = makePrisma();
    await new InventoryCountEntryService(prisma).addEntry(
      "t1",
      "ana",
      "inv",
      "cola",
      {
        boxes: 2,
        loose: 5,
      },
    );
    expect(entries[0]).toMatchObject({
      boxes: 2,
      loose: 5,
      quantity: 53,
      userId: "ana",
    });
  });

  it("pide al menos cajas o sueltas", async () => {
    const { prisma } = makePrisma();
    await expect(
      new InventoryCountEntryService(prisma).addEntry(
        "t1",
        "ana",
        "inv",
        "cola",
        {},
      ),
    ).rejects.toThrow(BadRequestException);
  });

  describe("con el peso limpio", () => {
    const chipirones = {
      ...cola,
      id: "chipirones",
      name: "Chipirones",
      referenceUnit: "kilo",
      unitSize: 1,
      wastePercentage: 5,
      countedClean: false,
    };
    const add = (prisma: any, dto: any) =>
      new InventoryCountEntryService(prisma).addEntry(
        "t1",
        "ana",
        "inv",
        "chipirones",
        dto,
      );

    it("suma la merma y lo recuerda en el artículo", async () => {
      const { prisma, entries } = makePrisma({ product: chipirones });
      const result = await add(prisma, { loose: 6, looseClean: true });
      expect(result.counted).toBe(6.3158);
      expect(entries[0]).toMatchObject({ loose: 6, looseClean: true });
      expect(prisma.product.updateMany).toHaveBeenCalledWith({
        where: { id: "chipirones", tenantId: "t1" },
        data: { countedClean: true },
      });
    });

    it("sin limpiar se apunta tal cual y olvida la elección anterior", async () => {
      const { prisma } = makePrisma({
        product: { ...chipirones, countedClean: true },
      });
      const result = await add(prisma, { loose: 6, looseClean: false });
      expect(result.counted).toBe(6);
      expect(prisma.product.updateMany).toHaveBeenCalledWith({
        where: { id: "chipirones", tenantId: "t1" },
        data: { countedClean: false },
      });
    });

    it("en el stock limpio no suma la merma ni cambia lo recordado", async () => {
      const { prisma } = makePrisma({
        product: { ...chipirones, storedClean: true },
      });
      const result = await add(prisma, {
        loose: 6,
        looseClean: true,
        state: "CLEAN",
      });
      expect(result.counted).toBe(6);
      expect(prisma.product.updateMany).not.toHaveBeenCalled();
    });

    it("no vale para artículos por unidades", async () => {
      await expect(
        add(makePrisma().prisma, { loose: 6, looseClean: true }),
      ).rejects.toThrow("por peso o volumen");
    });
  });

  describe("por piezas", () => {
    const lomo = {
      id: "lomo",
      name: "Lomo alto",
      storedClean: false,
      referenceUnit: "kilo",
      purchaseFormat: "Pieza",
      unitSize: 1,
      wastePercentage: 15,
      portionWeight: null,
    };
    const add = (prisma: any, dto: any, productId = "lomo") =>
      new InventoryCountEntryService(prisma).addEntry(
        "t1",
        "ana",
        "inv",
        productId,
        dto,
      );

    it("pasa las piezas a kilos de compra, las suma a los kilos y recuerda el peso", async () => {
      const { prisma, entries } = makePrisma({ product: lomo });
      const result = await add(prisma, {
        pieces: 36,
        pieceWeight: 370,
        loose: 6,
      });
      expect(result.counted).toBeCloseTo(21.6706);
      expect(entries[0]).toMatchObject({
        pieces: 36,
        pieceWeight: 370,
        loose: 6,
      });
      expect(prisma.product.updateMany).toHaveBeenCalledWith({
        where: { id: "lomo", tenantId: "t1" },
        data: { portionWeight: 370 },
      });
    });

    it("no toca la ficha si el peso no cambia o no se cuentan piezas", async () => {
      const { prisma, entries } = makePrisma({
        product: { ...lomo, portionWeight: 370 },
      });
      await add(prisma, { pieces: 2, pieceWeight: 370 });
      await add(prisma, { loose: 3, pieceWeight: 200 });
      expect(prisma.product.updateMany).not.toHaveBeenCalled();
      expect(entries[1]).toMatchObject({ pieceWeight: null, quantity: 3 });
    });

    it("pide el peso y rechaza artículos por unidades", async () => {
      const { prisma, entries } = makePrisma({ product: lomo });
      await expect(add(prisma, { pieces: 3 })).rejects.toThrow(
        "cuánto pesa cada pieza",
      );
      await expect(
        add(makePrisma().prisma, { pieces: 3, pieceWeight: 100 }, "cola"),
      ).rejects.toThrow("ya va por unidades");
      expect(entries).toHaveLength(0);
    });
  });

  it("no apunta en un inventario cerrado", async () => {
    const { prisma, entries } = makePrisma({ status: "COMPLETED" });
    await expect(
      new InventoryCountEntryService(prisma).addEntry(
        "t1",
        "ana",
        "inv",
        "cola",
        { loose: 3 },
      ),
    ).rejects.toThrow("ya está cerrado");
    expect(entries).toHaveLength(0);
  });

  it("no encuentra el inventario de otro restaurante", async () => {
    const { prisma } = makePrisma({ status: null });
    await expect(
      new InventoryCountEntryService(prisma).addEntry(
        "t1",
        "ana",
        "inv",
        "cola",
        { loose: 3 },
      ),
    ).rejects.toThrow(NotFoundException);
  });

  it("no deja contar limpio un artículo sin la marca", async () => {
    const { prisma, entries } = makePrisma();
    await expect(
      new InventoryCountEntryService(prisma).addEntry(
        "t1",
        "ana",
        "inv",
        "cola",
        {
          loose: 3,
          state: "CLEAN",
        },
      ),
    ).rejects.toThrow("no está marcado «Puede guardarse limpio»");
    expect(entries).toHaveLength(0);
  });
});

describe("InventoryCountEntryService.deleteEntry", () => {
  it("deja la línea en la suma de los recuentos que quedan", async () => {
    const { prisma, items } = makePrisma();
    const service = new InventoryCountEntryService(prisma);
    await service.addEntry("t1", "ana", "inv", "cola", { loose: 24 });
    const { entryId } = await service.addEntry("t1", "luis", "inv", "cola", {
      loose: 12,
    });

    const result = await service.deleteEntry("t1", "inv", entryId);

    expect(result.counted).toBe(24);
    expect(items.get("cola:RAW")).toMatchObject({ actualQuantity: 24 });
  });

  it("sin recuentos, el artículo vuelve a «sin contar»", async () => {
    const { prisma, items } = makePrisma();
    const service = new InventoryCountEntryService(prisma);
    const { entryId } = await service.addEntry("t1", "ana", "inv", "cola", {
      loose: 24,
    });

    const result = await service.deleteEntry("t1", "inv", entryId);

    expect(result.counted).toBeNull();
    expect(items.has("cola:RAW")).toBe(false);
  });
});

describe("InventoryCountEntryService.setShelf", () => {
  it("guarda la balda del artículo en ese almacén", async () => {
    const { prisma } = makePrisma();
    await new InventoryCountEntryService(prisma).setShelf("t1", "w1", "cola", {
      shelf: 3,
    });
    expect(prisma.productShelf.upsert).toHaveBeenCalledWith({
      where: {
        productId_warehouseId: { productId: "cola", warehouseId: "w1" },
      },
      create: {
        tenantId: "t1",
        productId: "cola",
        warehouseId: "w1",
        shelf: 3,
      },
      update: { shelf: 3 },
    });
  });

  it("sin número, quita la balda", async () => {
    const { prisma } = makePrisma();
    await new InventoryCountEntryService(prisma).setShelf("t1", "w1", "cola", {
      shelf: null,
    });
    expect(prisma.productShelf.deleteMany).toHaveBeenCalledWith({
      where: { tenantId: "t1", warehouseId: "w1", productId: "cola" },
    });
    expect(prisma.productShelf.upsert).not.toHaveBeenCalled();
  });
});
