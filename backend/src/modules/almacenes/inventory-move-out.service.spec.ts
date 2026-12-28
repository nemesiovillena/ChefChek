import { InventoryMoveOutService } from "./inventory-move-out.service";

/** Prisma en memoria con stock por (producto, almacén), solo en sucio. */
function setup(
  stock: Record<string, number>,
  opts: { fromDefault?: boolean; countedId?: string; reserved?: number } = {},
) {
  const movements: any[] = [];
  const entries: any[] = [];
  const homes: any[] = [];
  const from = opts.fromDefault
    ? { id: "gen", name: "General", isDefault: true }
    : { id: "cong", name: "Congelador 1", isDefault: false };
  const warehouses = [
    { id: "gen", name: "General", isDefault: true },
    { id: "cong", name: "Congelador 1", isDefault: false },
    { id: "cam", name: "Cámara", isDefault: false },
  ];
  const key = (w: any) => `${w.productId}@${w.warehouseId}`;
  const tx: any = {
    $queryRaw: jest.fn(async () => [{ status: "PENDING" }]),
    inventory: { findFirstOrThrow: jest.fn(async () => ({ warehouse: from })) },
    warehouse: {
      findFirst: jest.fn(async ({ where }: any) =>
        warehouses.find((w) =>
          where.isDefault ? w.isDefault : w.id === where.id,
        ),
      ),
    },
    product: {
      findMany: jest.fn(async ({ where }: any) =>
        where.id.in
          .filter((id: string) => id !== "ajeno")
          .map((id: string) => ({ id, name: id, referenceUnit: "unidad" })),
      ),
      updateMany: jest.fn(async (a: any) => homes.push(a.data)),
    },
    stock: {
      findMany: jest.fn(async ({ where }: any) =>
        Object.entries(stock)
          .map(([id, quantity]) => ({ id, quantity, ids: id.split("@") }))
          .filter(
            ({ ids, quantity }) =>
              where.productId.in.includes(ids[0]) &&
              ids[1] === where.warehouseId &&
              quantity !== 0,
          )
          .map(({ id, quantity, ids }) => ({
            id,
            quantity,
            productId: ids[0],
            state: "RAW",
            reservedStock: opts.reserved ?? 0,
          })),
      ),
      findFirst: jest.fn(async ({ where }: any) =>
        key(where) in stock ? { id: key(where) } : null,
      ),
      update: jest.fn(async ({ where, data }: any) => {
        stock[where.id] +=
          (data.quantity.increment ?? 0) - (data.quantity.decrement ?? 0);
      }),
      create: jest.fn(async ({ data }: any) => {
        stock[key(data)] = data.quantity;
      }),
    },
    stockMovement: {
      create: jest.fn(async ({ data }: any) => movements.push(data)),
    },
    inventoryItem: {
      findFirst: jest.fn(async () =>
        opts.countedId ? { productId: opts.countedId } : null,
      ),
      upsert: jest.fn(),
    },
    inventoryCountEntry: {
      create: jest.fn(async ({ data }: any) => entries.push(data)),
      aggregate: jest.fn(async () => ({
        _sum: { quantity: 0 },
        _count: { _all: 1 },
      })),
    },
  };
  const prisma: any = { $transaction: (fn: any) => fn(tx) };
  const moveOut = (dto: any) =>
    new InventoryMoveOutService(prisma).moveOut("t1", "u1", "inv", dto);
  return { moveOut, stock, movements, entries, homes };
}

describe("InventoryMoveOutService", () => {
  it("guarda el sitio nuevo y lleva allí lo vendido sin constar", async () => {
    const t = setup({ "pal@cong": -18, "pal@cam": 20 });
    await t.moveOut({ productIds: ["pal"], warehouseId: "cam" });
    expect(t.homes).toEqual([
      { storageWarehouseId: "cam", storageUndecided: false },
    ]);
    expect(t.stock).toEqual({ "pal@cong": 0, "pal@cam": 2 });
    expect(t.movements).toMatchObject([
      { type: "EXIT", warehouseId: "cam", quantity: 18 },
      { type: "ENTRANCE", warehouseId: "cong", quantity: 18 },
    ]);
  });

  it("sin saber dónde va queda sin sitio y el negativo pasa al predeterminado", async () => {
    const t = setup({ "pal@cong": -18, "pal@gen": 99 });
    await t.moveOut({ productIds: ["pal"], warehouseId: null });
    expect(t.homes).toEqual([
      { storageWarehouseId: null, storageUndecided: true },
    ]);
    expect(t.stock).toEqual({ "pal@cong": 0, "pal@gen": 81 });
  });

  it("no toca las existencias si no se dice qué hacer con ellas", async () => {
    const t = setup({ "pavo@cong": 3 });
    expect(
      await t.moveOut({ productIds: ["pavo", "otro"], warehouseId: "cam" }),
    ).toEqual({ moved: 2, kept: 1 });
    expect(t.stock).toEqual({ "pavo@cong": 3 });
    expect(t.movements).toEqual([]);
  });

  it("traspasa las existencias, o las apunta a 0, si se pide", async () => {
    const move = setup({ "pavo@cong": 3 });
    await move.moveOut({
      productIds: ["pavo"],
      warehouseId: "cam",
      leftover: "MOVE",
    });
    expect(move.stock).toEqual({ "pavo@cong": 0, "pavo@cam": 3 });

    const zero = setup({ "pavo@cong": 3 });
    await zero.moveOut({
      productIds: ["pavo"],
      warehouseId: null,
      leftover: "ZERO",
    });
    expect(zero.entries).toMatchObject([{ productId: "pavo", quantity: 0 }]);
    // El stock cambia al cerrar el inventario, no ahora.
    expect(zero.stock).toEqual({ "pavo@cong": 3 });
  });

  it("en el predeterminado solo cambia el sitio: lo de ahí está por repartir", async () => {
    const t = setup({ "pavo@gen": 40 }, { fromDefault: true });
    await t.moveOut({
      productIds: ["pavo"],
      warehouseId: "cam",
      leftover: "MOVE",
    });
    expect(t.stock).toEqual({ "pavo@gen": 40 });
    await expect(
      t.moveOut({ productIds: ["pavo"], warehouseId: null }),
    ).rejects.toThrow("elige a qué almacén va");
  });

  it("rechaza lo ya contado, lo reservado, lo ajeno y el mismo almacén", async () => {
    await expect(
      setup({}, { countedId: "pal" }).moveOut({
        productIds: ["pal"],
        warehouseId: "cam",
      }),
    ).rejects.toThrow("ya está contado aquí");
    await expect(
      setup({ "pal@cong": 3 }, { reserved: 1 }).moveOut({
        productIds: ["pal"],
        warehouseId: "cam",
        leftover: "MOVE",
      }),
    ).rejects.toThrow("reservadas");
    await expect(
      setup({}).moveOut({ productIds: ["ajeno"], warehouseId: "cam" }),
    ).rejects.toThrow("Artículo no encontrado");
    await expect(
      setup({}).moveOut({ productIds: ["pal"], warehouseId: "cong" }),
    ).rejects.toThrow("distinto");
    await expect(
      setup({}).moveOut({ productIds: ["pal"], leftover: "MOVE" }),
    ).rejects.toThrow("elegir un almacén");
  });
});
