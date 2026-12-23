import { BadRequestException } from "@nestjs/common";
import { InventoryService } from "./inventory.service";

/**
 * Prisma en memoria mínimo: stock por (producto, almacén, estado) y registro
 * de movimientos, suficiente para comprobar el efecto real de cerrar
 * inventarios.
 */
function makePrisma(opts: {
  inventory: any;
  // clave `${productId}@${warehouseId}`, con `#CLEAN` si es limpio
  stock: Record<string, number>;
  claimed?: number;
  products?: any[];
}) {
  const stock = { ...opts.stock };
  const movements: any[] = [];
  const itemUpdates: any[] = [];
  const key = (w: any) =>
    `${w.productId}@${w.warehouseId}${w.state === "CLEAN" ? "#CLEAN" : ""}`;
  const products =
    opts.products ??
    opts.inventory.items.map((i: any) => ({
      id: i.productId,
      name: i.productId,
      storedClean: false,
      purchasePrice: 0,
      unitSize: 1,
    }));
  const prisma: any = {
    inventory: {
      findFirst: jest.fn(async () => opts.inventory),
      updateMany: jest.fn(async () => ({ count: opts.claimed ?? 1 })),
      create: jest.fn(async (a: any) => a.data),
      update: jest.fn(),
      deleteMany: jest.fn(async () => ({ count: 1 })),
    },
    product: { findMany: jest.fn(async () => products) },
    inventoryItem: {
      update: jest.fn(async (a: any) => itemUpdates.push(a)),
    },
    warehouse: {
      findFirst: jest.fn(async (a: any) =>
        a.where.isDefault
          ? { id: "w-general" }
          : {
              id: a.where.id,
              name: a.where.id === "w-general" ? "General" : "Otro",
            },
      ),
      create: jest.fn(),
    },
    stockMovement: {
      create: jest.fn(async (a: any) => movements.push(a.data)),
    },
  };
  prisma.stock = {
    findFirst: jest.fn(async (a: any) =>
      key(a.where) in stock
        ? { id: key(a.where), quantity: stock[key(a.where)] }
        : null,
    ),
    update: jest.fn(async (a: any) => {
      const q = a.data.quantity;
      stock[a.where.id] =
        typeof q === "number" ? q : stock[a.where.id] + q.increment;
      return { quantity: stock[a.where.id] };
    }),
    create: jest.fn(async (a: any) => {
      stock[key(a.data)] = a.data.quantity;
    }),
  };
  // Cada inventario de prueba puede traer sus recuentos; por defecto, ninguno.
  if (opts.inventory && !opts.inventory.entries) {
    opts.inventory.entries = [];
  }
  prisma.stock.findMany = jest.fn(async (a: any) =>
    Object.entries(stock)
      .filter(([k, q]) => q !== 0 && k.endsWith(`@${a.where.warehouseId}`))
      .map(([k]) => ({
        productId: k.split("@")[0],
        state: "RAW",
        product: { referenceUnit: "kilo", purchaseFormat: "" },
      })),
  );
  prisma.inventoryItem.create = jest.fn(async (a: any) => ({
    id: `i-${a.data.productId}`,
    ...a.data,
  }));
  prisma.$transaction = jest.fn((fn: any) => fn(prisma));
  return { prisma, stock, movements, itemUpdates };
}

const item = (productId: string, actualQuantity: number, state = "RAW") => ({
  id: `i-${productId}-${state}`,
  productId,
  actualQuantity,
  state,
  unit: "ud",
});

// 9 €/kg, 20 % de merma, se guarda limpio.
const chipiron = {
  id: "chipiron",
  name: "Chipirón",
  storedClean: true,
  purchasePrice: 9,
  unitSize: 1,
  discountPercentage: 0,
  wastePercentage: 20,
};

describe("InventoryService.complete", () => {
  it("reparto: lo contado sale de General y entra en el almacén, sin cambiar el total", async () => {
    const { prisma, stock, movements } = makePrisma({
      inventory: {
        id: "inv",
        name: "Reparto Congelador 1",
        mode: "DISTRIBUTE",
        warehouse: { id: "w-cong", name: "Congelador 1" },
        items: [item("carne", 8), item("pescado", 3)],
      },
      stock: { "carne@w-general": 20, "pescado@w-general": 2 },
    });

    const result = await new InventoryService(prisma).complete("t1", "inv");

    expect(stock).toEqual({
      "carne@w-general": 12,
      "carne@w-cong": 8,
      // se contó más de lo que figuraba en General: queda en negativo y se avisa
      "pescado@w-general": -1,
      "pescado@w-cong": 3,
    });
    expect(result.data).toMatchObject({
      changed: 2,
      sourceBelowZero: ["pescado"],
    });
    expect(movements).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          productId: "carne",
          warehouseId: "w-general",
          type: "EXIT",
          quantity: 8,
          originalQuantity: 8,
          originalUnit: "unidad del stock",
        }),
        expect.objectContaining({
          productId: "carne",
          warehouseId: "w-cong",
          type: "ENTRANCE",
          quantity: 8,
          originalQuantity: 8,
          originalUnit: "unidad del stock",
        }),
      ]),
    );
  });

  it("reparto: si el almacén ya tenía de más, la diferencia vuelve a General", async () => {
    const { prisma, stock } = makePrisma({
      inventory: {
        id: "inv",
        name: "Reparto Barra",
        mode: "DISTRIBUTE",
        warehouse: { id: "w-barra", name: "Barra" },
        items: [item("cerveza", 4)],
      },
      stock: { "cerveza@w-general": 10, "cerveza@w-barra": 6 },
    });

    await new InventoryService(prisma).complete("t1", "inv");

    expect(stock).toEqual({ "cerveza@w-general": 12, "cerveza@w-barra": 4 });
  });

  it("ajuste: el almacén queda en lo contado con un ADJUSTMENT por la diferencia", async () => {
    const { prisma, stock, movements } = makePrisma({
      inventory: {
        id: "inv",
        name: "Inventario General",
        mode: "ADJUST",
        warehouse: { id: "w-general", name: "General" },
        items: [item("carne", 17), item("sal", 5)],
      },
      stock: { "carne@w-general": 20, "sal@w-general": 5 },
    });

    const result = await new InventoryService(prisma).complete("t1", "inv");

    expect(stock).toEqual({ "carne@w-general": 17, "sal@w-general": 5 });
    expect(movements).toEqual([
      expect.objectContaining({
        productId: "carne",
        type: "ADJUSTMENT",
        quantity: -3,
        originalQuantity: -3,
        originalUnit: "unidad del stock",
      }),
    ]);
    expect(result.data.changed).toBe(1);
  });

  it("no aplica dos veces un inventario ya cerrado", async () => {
    const { prisma, movements } = makePrisma({
      inventory: {
        id: "inv",
        mode: "ADJUST",
        warehouse: { id: "w-general", name: "General" },
        items: [item("carne", 1)],
      },
      stock: {},
      claimed: 0,
    });

    await expect(
      new InventoryService(prisma).complete("t1", "inv"),
    ).rejects.toThrow("Este inventario ya está cerrado");
    expect(movements).toHaveLength(0);
  });

  it("no cierra un inventario sin nada contado", async () => {
    const { prisma } = makePrisma({
      inventory: {
        id: "inv",
        mode: "ADJUST",
        warehouse: { id: "w-general", name: "General" },
        items: [],
      },
      stock: {},
    });

    await expect(
      new InventoryService(prisma).complete("t1", "inv"),
    ).rejects.toThrow(BadRequestException);
  });
});

describe("InventoryService.complete sin contar", () => {
  const inventory = (mode = "ADJUST") => ({
    id: "inv",
    name: "Inventario General",
    mode,
    warehouse: { id: "w-general", name: "General" },
    items: [item("carne", 8)],
    entries: [
      {
        productId: "carne",
        state: "RAW",
        createdAt: new Date("2026-12-22T09:00:00Z"),
      },
      {
        productId: "carne",
        state: "RAW",
        createdAt: new Date("2026-12-22T09:30:00Z"),
      },
    ],
  });
  const stockBefore = {
    "carne@w-general": 20,
    "lomo@w-general": 146.79,
    "lomo@w-cong": 25,
  };

  it("lo pone a 0 solo en ese almacén si se pide", async () => {
    const { prisma, stock, movements } = makePrisma({
      inventory: inventory(),
      stock: stockBefore,
    });
    const result = await new InventoryService(prisma).complete(
      "t1",
      "inv",
      true,
    );
    expect(stock).toEqual({
      "carne@w-general": 8,
      "lomo@w-general": 0,
      "lomo@w-cong": 25,
    });
    expect(result.data).toMatchObject({ zeroed: 1, changed: 2 });
    expect(movements).toContainEqual(
      expect.objectContaining({
        productId: "lomo",
        type: "ADJUSTMENT",
        quantity: -146.79,
      }),
    );
  });

  it("si no se pide, no lo toca", async () => {
    const { prisma, stock } = makePrisma({
      inventory: inventory(),
      stock: stockBefore,
    });
    await new InventoryService(prisma).complete("t1", "inv");
    expect(stock["lomo@w-general"]).toBe(146.79);
  });

  it("no vale en un reparto", async () => {
    const { prisma, stock } = makePrisma({
      inventory: inventory("DISTRIBUTE"),
      stock: stockBefore,
    });
    await expect(
      new InventoryService(prisma).complete("t1", "inv", true),
    ).rejects.toThrow("ajuste");
    expect(stock).toEqual(stockBefore);
  });

  it("guarda la hora del último recuento de cada artículo", async () => {
    const { prisma, itemUpdates } = makePrisma({
      inventory: inventory(),
      stock: stockBefore,
    });
    await new InventoryService(prisma).complete("t1", "inv");
    expect(itemUpdates[0].data.countedAt).toEqual(
      new Date("2026-12-22T09:30:00Z"),
    );
  });
});

describe("InventoryService.complete con valor", () => {
  it("ajuste: sucio y limpio se fijan por separado y el valor queda guardado", async () => {
    const { prisma, stock, movements, itemUpdates } = makePrisma({
      inventory: {
        id: "inv",
        name: "Inventario Congelador",
        mode: "ADJUST",
        warehouse: { id: "w-cong", name: "Congelador" },
        items: [item("chipiron", 3), item("chipiron", 8, "CLEAN")],
      },
      stock: { "chipiron@w-cong": 5 },
      products: [chipiron],
    });

    const result = await new InventoryService(prisma).complete("t1", "inv");

    expect(stock).toEqual({
      "chipiron@w-cong": 3,
      "chipiron@w-cong#CLEAN": 8,
    });
    expect(result.data.totalValue).toBe(117);
    expect(itemUpdates.map((u) => u.data.value)).toEqual([27, 90]);
    expect(prisma.inventory.update).toHaveBeenCalledWith({
      where: { id: "inv" },
      data: { totalValue: 117 },
    });
    expect(movements).toEqual([
      expect.objectContaining({ quantity: -2, state: "RAW" }),
      expect.objectContaining({ quantity: 8, state: "CLEAN" }),
    ]);
  });

  it("reparto: lo contado limpio sale del sucio de General si allí no hay limpio", async () => {
    const { prisma, stock } = makePrisma({
      inventory: {
        id: "inv",
        name: "Reparto Congelador",
        mode: "DISTRIBUTE",
        warehouse: { id: "w-cong", name: "Congelador" },
        items: [item("chipiron", 8, "CLEAN")],
      },
      stock: { "chipiron@w-general": 20 },
      products: [chipiron],
    });

    const result = await new InventoryService(prisma).complete("t1", "inv");

    // 8 kg limpios con 20 % de merma salieron de 10 kg sucios.
    expect(stock).toEqual({
      "chipiron@w-general": 10,
      "chipiron@w-cong#CLEAN": 8,
    });
    expect(result.data.cleanFromRaw).toEqual(["chipiron"]);
  });

  it("reparto: si General tiene limpio, sale del limpio", async () => {
    const { prisma, stock } = makePrisma({
      inventory: {
        id: "inv",
        name: "Reparto Congelador",
        mode: "DISTRIBUTE",
        warehouse: { id: "w-cong", name: "Congelador" },
        items: [item("chipiron", 4, "CLEAN")],
      },
      stock: { "chipiron@w-general": 20, "chipiron@w-general#CLEAN": 6 },
      products: [chipiron],
    });

    await new InventoryService(prisma).complete("t1", "inv");

    expect(stock).toEqual({
      "chipiron@w-general": 20,
      "chipiron@w-general#CLEAN": 2,
      "chipiron@w-cong#CLEAN": 4,
    });
  });
});

describe("InventoryService.findOne", () => {
  it("ordena por balda del almacén y pone el nombre de quien contó", async () => {
    const prisma: any = {
      inventory: {
        findFirst: jest.fn(async () => ({
          id: "inv",
          tenantId: "t1",
          warehouseId: "w-barra",
          mode: "ADJUST",
          status: "PENDING",
          items: [{ productId: "cola", state: "RAW", actualQuantity: 36 }],
          entries: [
            {
              id: "e1",
              productId: "cola",
              state: "RAW",
              userId: "ana",
              boxes: 1,
              loose: 0,
              quantity: 24,
              createdAt: new Date(),
            },
            {
              id: "e2",
              productId: "cola",
              state: "RAW",
              userId: "luis",
              boxes: null,
              loose: 12,
              quantity: 12,
              createdAt: new Date(),
            },
          ],
        })),
      },
      warehouse: {
        findFirst: jest.fn(async () => ({ id: "w-barra", name: "Barra" })),
      },
      stock: {
        findMany: jest.fn(async () => [
          {
            productId: "agua",
            warehouseId: "w-barra",
            state: "RAW",
            quantity: 5,
          },
          {
            productId: "vino",
            warehouseId: "w-barra",
            state: "RAW",
            quantity: 3,
          },
          {
            productId: "cola",
            warehouseId: "w-barra",
            state: "RAW",
            quantity: 30,
          },
        ]),
      },
      product: {
        findMany: jest.fn(async () =>
          ["agua", "cola", "vino"].map((id) => ({
            id,
            name: id,
            referenceUnit: "ud",
            purchaseFormat: "",
            storedClean: false,
            purchasePrice: 0,
            unitSize: 1,
            discountPercentage: 0,
            wastePercentage: 0,
          })),
        ),
      },
      productShelf: {
        findMany: jest.fn(async () => [
          { productId: "vino", shelf: 1 },
          { productId: "cola", shelf: 2 },
        ]),
      },
      user: {
        findMany: jest.fn(async () => [
          { id: "ana", name: "Ana" },
          { id: "luis", name: "Luis" },
        ]),
      },
    };

    const detail = await new InventoryService(prisma).findOne("t1", "inv");

    expect(detail.lines.map((l) => [l.productId, l.shelf])).toEqual([
      ["vino", 1],
      ["cola", 2],
      ["agua", null],
    ]);
    const cola = detail.lines.find((l) => l.productId === "cola")!;
    expect(cola.counts[0].counted).toBe(36);
    expect(cola.counts[0].entries.map((e) => [e.userName, e.quantity])).toEqual(
      [
        ["Ana", 24],
        ["Luis", 12],
      ],
    );
    expect(prisma.productShelf.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tenantId: "t1", warehouseId: "w-barra" },
      }),
    );
  });
});

describe("InventoryService.create", () => {
  it("no permite repartir hacia el propio almacén predeterminado", async () => {
    const prisma: any = {
      warehouse: {
        findFirst: jest.fn(async () => ({
          id: "w-general",
          name: "General",
          isDefault: true,
        })),
      },
      inventory: { findFirst: jest.fn(), create: jest.fn() },
    };

    await expect(
      new InventoryService(prisma).create("t1", "u1", {
        warehouseId: "w-general",
        mode: "DISTRIBUTE",
      }),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.inventory.create).not.toHaveBeenCalled();
  });

  it("no abre un segundo inventario en el mismo almacén", async () => {
    const prisma: any = {
      warehouse: {
        findFirst: jest.fn(async () => ({
          id: "w-barra",
          name: "Barra",
          isDefault: false,
        })),
      },
      inventory: {
        findFirst: jest.fn(async () => ({ id: "abierto" })),
        create: jest.fn(),
      },
    };

    await expect(
      new InventoryService(prisma).create("t1", "u1", {
        warehouseId: "w-barra",
      }),
    ).rejects.toThrow("Ya hay un inventario abierto en Barra");
  });

  it("pone nombre por defecto según el modo y guarda quién lo abre", async () => {
    const prisma: any = {
      warehouse: {
        findFirst: jest.fn(async () => ({
          id: "w-barra",
          name: "Barra",
          isDefault: false,
        })),
      },
      inventory: {
        findFirst: jest.fn(async () => null),
        create: jest.fn(async (a: any) => a.data),
      },
    };

    const created = await new InventoryService(prisma).create("t1", "u1", {
      warehouseId: "w-barra",
      mode: "DISTRIBUTE",
    });

    expect(created.name).toMatch(/^Reparto Barra /);
    expect(created.createdBy).toBe("u1");
    expect(created.mode).toBe("DISTRIBUTE");
  });
});
