import { BadRequestException } from "@nestjs/common";
import { InventoryService } from "./inventory.service";

/**
 * Prisma en memoria mínimo: stock por (producto, almacén) y registro de
 * movimientos, suficiente para comprobar el efecto real de cerrar inventarios.
 */
function makePrisma(opts: {
  inventory: any;
  stock: Record<string, number>; // clave `${productId}@${warehouseId}`
  claimed?: number;
}) {
  const stock = { ...opts.stock };
  const movements: any[] = [];
  const key = (w: any) => `${w.productId}@${w.warehouseId}`;
  const prisma: any = {
    inventory: {
      findFirst: jest.fn(async () => opts.inventory),
      updateMany: jest.fn(async () => ({ count: opts.claimed ?? 1 })),
      create: jest.fn(async (a: any) => a.data),
      deleteMany: jest.fn(async () => ({ count: 1 })),
    },
    inventoryItem: { update: jest.fn() },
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
  prisma.$transaction = jest.fn((fn: any) => fn(prisma));
  return { prisma, stock, movements };
}

const item = (productId: string, actualQuantity: number) => ({
  id: `i-${productId}`,
  productId,
  actualQuantity,
  unit: "ud",
});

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
        }),
        expect.objectContaining({
          productId: "carne",
          warehouseId: "w-cong",
          type: "ENTRANCE",
          quantity: 8,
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
