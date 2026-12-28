import { ConflictException } from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import { CuinerStockService } from "./cuiner-stock.service";
import { StorageWarehouseService } from "../almacenes/storage-warehouse.service";

const line = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  tenantId: "t1",
  idVentasCab: 100,
  linea: Number(id.replace(/\D/g, "")) || 0,
  fecha: new Date("2026-10-04T00:00:00.000Z"),
  createdAt: new Date("2026-10-04T15:00:00.000Z"),
  tipo: "P",
  producto: "00002",
  unidades: 2,
  anulada: false,
  status: "PENDIENTE",
  ...over,
});

function makePrisma(opts: {
  lines?: ReturnType<typeof line>[];
  warehouseId?: string | null;
  claimedCount?: number;
  existingStock?: boolean;
  extraMaps?: Record<string, unknown>[];
  /** Almacenes marcados para vender primero, en su orden. */
  sellFirst?: string[];
  /** Stock positivo del agua en esos almacenes. */
  waterStocks?: { warehouseId: string; quantity: number }[];
  /** Líneas de inventarios cerrados. */
  counts?: Record<string, unknown>[];
  /** Almacenes contados enteros. */
  fullCounts?: { warehouseId: string; completedAt: Date }[];
  /** Inventario a medio contar. */
  openCount?: string;
  /** Platos contados ya hechos. */
  made?: Record<string, unknown>[];
}) {
  const lines = opts.lines ?? [
    line("l1"), // hamburguesa ×2 → receta
    line("l2", { producto: "00099", unidades: 3 }), // agua ×3 → artículo directo
    line("l3", { producto: "00500", unidades: 1 }), // sin enlazar
    line("l4", { unidades: -1 }), // ticket de anulación de una hamburguesa
  ];
  const prisma = {
    warehouse: {
      findFirst: jest.fn(async () => ({ id: "w-general" })),
      findMany: jest.fn(async () =>
        (opts.sellFirst ?? []).map((id) => ({ id })),
      ),
      create: jest.fn(),
    },
    inventory: {
      findMany: jest.fn(async () => opts.fullCounts ?? []),
      findFirst: jest.fn(async () =>
        opts.openCount ? { name: opts.openCount } : null,
      ),
    },
    inventoryRecipeEntry: {
      findMany: jest.fn(async () => opts.made ?? []),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    inventoryItem: { findMany: jest.fn(async () => opts.counts ?? []) },
    cuinerConfig: {
      update: jest.fn(async () => ({})),
      findUnique: jest.fn(async () => ({
        tenantId: "t1",
        warehouseId: opts.warehouseId === undefined ? "w1" : opts.warehouseId,
      })),
    },
    cuinerSaleLine: {
      count: jest.fn(async () => lines.length),
      findMany: jest.fn(async () => lines),
      updateMany: jest.fn(
        async (args: { where: { id?: { in: string[] } } }) => ({
          count:
            opts.claimedCount !== undefined && args.where.id
              ? opts.claimedCount
              : (args.where.id?.in.length ?? 0),
        }),
      ),
    },
    cuinerDishMap: {
      findMany: jest.fn(async () => [
        { tipo: "P", producto: "00002", recipeId: "burger", productId: null },
        { tipo: "P", producto: "00099", recipeId: null, productId: "agua" },
        ...(opts.extraMaps ?? []),
      ]),
    },
    cuinerDish: {
      findMany: jest.fn(async () => [
        { tipo: "P", producto: "00500", nombre: "TARTA DE QUESO" },
      ]),
    },
    servingMeasure: {
      findMany: jest.fn(async () => [
        { id: "m-cana", quantity: 20, unit: "cl" },
      ]),
    },
    recipe: {
      findMany: jest.fn(async () => [
        {
          id: "burger",
          name: "Hamburguesa",
          portions: 1,
          portionSize: 300,
          ingredients: [{ productId: "carne", quantity: 200, unit: "g" }],
          subRecipes: [],
        },
      ]),
    },
    product: {
      findMany: jest.fn(async () => [
        {
          id: "carne",
          name: "Carne picada",
          referenceUnit: "kilo",
          unitSize: 1,
          tracksInventory: true,
          purchaseFormat: "Kilo",
        },
        {
          id: "agua",
          name: "Agua 50 cl",
          referenceUnit: "unidad",
          unitSize: 24,
          tracksInventory: true,
          purchaseFormat: "Caja 24 ud",
        },
      ]),
    },
    stockMovement: {
      create: jest.fn(async (args: { data: object }) => ({
        id: `mov-${prisma.stockMovement.create.mock.calls.length}`,
        ...args.data,
      })),
    },
    stock: {
      findMany: jest.fn(async (args: { where: { productId: string } }) =>
        args.where.productId === "agua" ? [...(opts.waterStocks ?? [])] : [],
      ),
      findFirst: jest.fn(async () =>
        opts.existingStock === false ? null : { id: "s1" },
      ),
      update: jest.fn(async () => ({})),
      create: jest.fn(async () => ({})),
    },
    cuinerMenuDishShare: { findMany: jest.fn(async () => [] as object[]) },
    $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
  };
  return prisma;
}

const resolveForProducts = jest.fn(async () => new Map());

const serviceWith = (prisma: ReturnType<typeof makePrisma>) =>
  new CuinerStockService(
    prisma as unknown as PrismaService,
    { resolveForProducts } as unknown as StorageWarehouseService,
  );

describe("CuinerStockService.preview", () => {
  it("calcula el consumo neto por artículo y lista lo que falta enlazar", async () => {
    const preview = await serviceWith(makePrisma({})).preview("t1");
    expect(preview.linesToApply).toBe(3);
    expect(preview.linesUnmapped).toBe(1);
    // 2 hamburguesas − 1 anulada = 1 → 200 g de carne; 3 aguas de una caja de 24.
    expect(
      preview.consumption.map((c) => [
        c.productId,
        Math.round(c.formats * 1e4) / 1e4,
      ]),
    ).toEqual([
      ["carne", 0.2],
      ["agua", 0.125],
    ]);
    expect(preview.unmappedDishes).toEqual([
      { tipo: "P", producto: "00500", nombre: "TARTA DE QUESO", unidades: 1 },
    ]);
  });
});

describe("CuinerStockService.preview (medidas de servicio)", () => {
  it("una caña descuenta 20 cl del barril, no un litro", async () => {
    const prisma = makePrisma({
      lines: [line("l1", { producto: "00777", unidades: 150 })],
    });
    prisma.cuinerDishMap.findMany.mockResolvedValueOnce([
      {
        tipo: "P",
        producto: "00777",
        recipeId: null,
        productId: "barril",
        servingMeasureId: "m-cana",
      } as never,
    ]);
    prisma.product.findMany.mockResolvedValueOnce([
      {
        id: "barril",
        name: "Barril 30 L",
        referenceUnit: "litro",
        unitSize: 30,
        tracksInventory: true,
        purchaseFormat: "",
      },
    ]);
    const preview = await serviceWith(prisma).preview("t1");
    expect(preview.consumption).toHaveLength(1);
    expect(preview.consumption[0].formats).toBeCloseTo(1, 10);
  });
});

describe("CuinerStockService.preview (avisos)", () => {
  it("avisa del artículo que se compra en caja de 24 pero cuenta la caja como 1", async () => {
    const prisma = makePrisma({ lines: [line("l2", { producto: "00099" })] });
    prisma.product.findMany.mockResolvedValueOnce([
      {
        id: "agua",
        name: "COCACOLA ZER VR35 C24.",
        referenceUnit: "unidad",
        unitSize: 1,
        tracksInventory: true,
        purchaseFormat: "Caja 24 u",
      },
    ]);
    const preview = await serviceWith(prisma).preview("t1");
    expect(preview.warnings).toEqual([
      "«COCACOLA ZER VR35 C24.» se compra en «Caja 24 u» pero cuenta ese formato como 1 unidad: revisa sus unidades por formato antes de aplicar",
    ]);
  });

  it("no avisa cuando las unidades por formato son correctas", async () => {
    const preview = await serviceWith(makePrisma({})).preview("t1");
    expect(preview.warnings).toEqual([]);
  });
});

describe("CuinerStockService.apply", () => {
  it("sin almacén elegido descuenta del almacén predeterminado", async () => {
    const prisma = makePrisma({ warehouseId: null, lines: [line("l1")] });
    await serviceWith(prisma).apply("t1");
    expect(prisma.stock.findFirst).toHaveBeenCalledWith({
      where: {
        tenantId: "t1",
        productId: "carne",
        warehouseId: "w-general",
        state: "RAW",
      },
    });
    expect(prisma.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ warehouseId: "w-general" }),
    });
  });

  it("descuenta cada artículo de donde se guarda", async () => {
    const prisma = makePrisma({});
    resolveForProducts.mockResolvedValueOnce(
      new Map([["carne", { warehouseId: "w-congelador" }]]),
    );
    await serviceWith(prisma).apply("t1");
    const byProduct = Object.fromEntries(
      prisma.stockMovement.create.mock.calls.map(([{ data }]) => {
        const d = data as { productId: string; warehouseId: string };
        return [d.productId, d.warehouseId];
      }),
    );
    expect(byProduct).toEqual({ carne: "w-congelador", agua: "w1" });
  });

  it("descuenta un movimiento por artículo y marca las líneas", async () => {
    const prisma = makePrisma({});
    const result = await serviceWith(prisma).apply("t1");
    expect(result).toEqual({
      applied: 3,
      unmapped: 1,
      ignored: 0,
      movements: 2,
    });

    expect(prisma.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        productId: "carne",
        warehouseId: "w1",
        type: "EXIT",
        quantity: 0.2,
        unit: "kilo",
        reason: "Ventas Cuiner del 2026-10-04",
      }),
    });
    // El plan va en formatos (1/8 de caja de 24); el stock, en unidades.
    expect(prisma.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        productId: "agua",
        quantity: 3,
        unit: "unidad",
        originalQuantity: 0.125,
        originalUnit: "Caja 24 ud",
      }),
    });
    expect(prisma.stock.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: expect.objectContaining({ quantity: { increment: -0.2 } }),
    });
    // Reserva primero las líneas aplicables y deja las demás como SIN_MAPEO.
    expect(prisma.cuinerSaleLine.updateMany).toHaveBeenNthCalledWith(1, {
      where: {
        id: { in: ["l1", "l2", "l4"] },
        tenantId: "t1",
        status: "PENDIENTE",
      },
      data: { status: "APLICADA" },
    });
    expect(prisma.cuinerSaleLine.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: { in: ["l3"] }, tenantId: "t1", status: "PENDIENTE" },
      data: { status: "SIN_MAPEO" },
    });
  });

  it("una devolución neta (más anulaciones que ventas) suma stock", async () => {
    const prisma = makePrisma({ lines: [line("l1", { unidades: -2 })] });
    await serviceWith(prisma).apply("t1");
    expect(prisma.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: "ENTRANCE", quantity: 0.4 }),
    });
  });

  it("crea el stock (puede quedar negativo) si el artículo no tenía", async () => {
    const prisma = makePrisma({ lines: [line("l1")], existingStock: false });
    await serviceWith(prisma).apply("t1");
    expect(prisma.stock.create).toHaveBeenCalledWith({
      data: {
        tenantId: "t1",
        productId: "carne",
        warehouseId: "w1",
        quantity: -0.4,
      },
    });
  });

  it("no aplica dos veces si otra sesión ya reservó las líneas", async () => {
    const prisma = makePrisma({ claimedCount: 1 });
    await expect(serviceWith(prisma).apply("t1")).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(prisma.stockMovement.create).not.toHaveBeenCalled();
  });

  it("sin líneas pendientes no hace nada", async () => {
    const prisma = makePrisma({ lines: [] });
    expect(await serviceWith(prisma).apply("t1")).toEqual({
      applied: 0,
      unmapped: 0,
      ignored: 0,
      movements: 0,
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("CuinerStockService.apply (almacenes que venden primero)", () => {
  const waterMovements = (prisma: ReturnType<typeof makePrisma>) =>
    prisma.stockMovement.create.mock.calls
      .map(([args]) => args.data as Record<string, unknown>)
      .filter((d) => d.productId === "agua")
      .map((d) => [d.type, d.warehouseId, d.quantity]);

  it("mientras las cavas estén vacías descuenta del almacén habitual", async () => {
    const prisma = makePrisma({ sellFirst: ["cava1", "cava2"] });
    await serviceWith(prisma).apply("t1");
    expect(waterMovements(prisma)).toEqual([["EXIT", "w1", 3]]);
  });

  it("gasta las cavas en orden y saca el resto del almacén habitual", async () => {
    const prisma = makePrisma({
      sellFirst: ["cava1", "cava2"],
      waterStocks: [
        { warehouseId: "cava2", quantity: 1 },
        { warehouseId: "cava1", quantity: 1 },
      ],
    });
    await serviceWith(prisma).apply("t1");
    expect(waterMovements(prisma)).toEqual([
      ["EXIT", "cava1", 1],
      ["EXIT", "cava2", 1],
      ["EXIT", "w1", 1],
    ]);
  });

  it("si la cava tiene bastante, no toca el almacén habitual", async () => {
    const prisma = makePrisma({
      sellFirst: ["cava1"],
      waterStocks: [{ warehouseId: "cava1", quantity: 10 }],
    });
    await serviceWith(prisma).apply("t1");
    expect(waterMovements(prisma)).toEqual([["EXIT", "cava1", 3]]);
  });

  it("si el sitio del artículo es una cava vacía, sale del general y no la deja en negativo", async () => {
    resolveForProducts.mockResolvedValueOnce(
      new Map([["agua", { warehouseId: "cava1" }]]),
    );
    const prisma = makePrisma({ sellFirst: ["cava1"] });
    await serviceWith(prisma).apply("t1");
    expect(waterMovements(prisma)).toEqual([["EXIT", "w1", 3]]);
  });

  it("una devolución vuelve al sitio del artículo", async () => {
    const prisma = makePrisma({
      lines: [line("l1", { producto: "00099", unidades: -2 })],
      sellFirst: ["cava1"],
      waterStocks: [{ warehouseId: "cava1", quantity: 5 }],
    });
    await serviceWith(prisma).apply("t1");
    expect(waterMovements(prisma)).toEqual([["ENTRANCE", "w1", 2]]);
  });
});

describe("CuinerStockService (recuentos)", () => {
  const counted = (
    productId: string,
    at: string,
    warehouseId = "w1",
    actualQuantity = 5,
  ) => ({
    productId,
    actualQuantity,
    countedAt: new Date(at),
    inventory: { warehouseId, completedAt: new Date(at) },
  });

  it("no resta lo vendido antes de contar el artículo, y sí lo demás", async () => {
    const preview = await serviceWith(
      makePrisma({ counts: [counted("carne", "2026-10-04T16:00:00Z")] }),
    ).preview("t1");
    expect(preview.consumption.map((c) => c.productId)).toEqual(["agua"]);
    expect(preview.countedProducts).toBe(1);
  });

  it("resta lo vendido después del recuento el mismo día", async () => {
    const preview = await serviceWith(
      makePrisma({ counts: [counted("carne", "2026-10-04T09:00:00Z")] }),
    ).preview("t1");
    expect(preview.consumption.map((c) => c.productId)).toContain("carne");
    expect(preview.countedProducts).toBe(0);
  });

  it("un ticket de un día anterior que llega tarde ya estaba contado", async () => {
    const preview = await serviceWith(
      makePrisma({
        lines: [line("l1", { createdAt: new Date("2026-10-06T10:00:00Z") })],
        counts: [counted("carne", "2026-10-05T09:00:00Z")],
      }),
    ).preview("t1");
    expect(preview.consumption).toEqual([]);
  });

  describe("platos contados ya hechos", () => {
    const COUNT = "2026-10-04T09:00:00Z";
    const made = (quantity: number, over: Record<string, unknown> = {}) => ({
      id: "e1",
      recipeId: "burger",
      quantity,
      usedPortions: 0,
      createdAt: new Date(COUNT),
      inventoryId: "i1",
      inventory: { warehouseId: "w1", completedAt: new Date(COUNT) },
      ...over,
    });
    const meat = (preview: {
      consumption: { productId: string; formats: number }[];
    }) =>
      preview.consumption.find((c) => c.productId === "carne")?.formats ?? 0;
    const counts = [counted("carne", COUNT)];

    it("gasta lo hecho antes que los ingredientes", async () => {
      const prisma = makePrisma({
        lines: [line("l1", { unidades: 5 })],
        made: [made(3)],
        counts,
      });
      const preview = await serviceWith(prisma).preview("t1");
      // 5 vendidas, 3 ya hechas: solo 2 gastan 200 g de carne.
      expect(meat(preview)).toBeCloseTo(0.4);
      expect(preview.madeDishes).toEqual([
        { recipeId: "burger", name: "Hamburguesa", portions: 3 },
      ]);
      await serviceWith(prisma).apply("t1");
      expect(prisma.inventoryRecipeEntry.updateMany).toHaveBeenCalledWith({
        where: { id: "e1", tenantId: "t1" },
        data: { usedPortions: { increment: 3 } },
      });
    });

    it("descuenta lo que ya se vendió en otra pasada", async () => {
      const preview = await serviceWith(
        makePrisma({
          lines: [line("l1", { unidades: 5 })],
          made: [made(3, { usedPortions: 2 })],
          counts,
        }),
      ).preview("t1");
      expect(meat(preview)).toBeCloseTo(0.8);
    });

    it("si el ingrediente no se ha contado, su stock aún lo incluye y se resta", async () => {
      const preview = await serviceWith(
        makePrisma({ lines: [line("l1")], made: [made(10)] }),
      ).preview("t1");
      expect(meat(preview)).toBeCloseTo(0.4);
      expect(preview.madeDishes[0].portions).toBe(2);
    });

    it("lo vendido antes de contar no gasta lo hecho", async () => {
      const preview = await serviceWith(
        makePrisma({
          lines: [line("l1", { createdAt: new Date("2026-10-04T08:00:00Z") })],
          made: [made(10)],
          counts,
        }),
      ).preview("t1");
      expect(preview.madeDishes).toEqual([]);
    });

    it("una devolución repone solo lo que había salido de lo hecho", async () => {
      const preview = await serviceWith(
        makePrisma({
          lines: [line("l1", { unidades: -3 })],
          made: [made(10, { usedPortions: 1 })],
          counts,
        }),
      ).preview("t1");
      expect(preview.madeDishes[0].portions).toBe(-1);
      expect(meat(preview)).toBeCloseTo(-0.4);
    });

    it("vale el último recuento del almacén, y contarlo entero sin el plato lo deja a 0", async () => {
      const later = new Date("2026-10-04T12:00:00Z");
      const recount = made(1, {
        id: "e2",
        inventoryId: "i2",
        createdAt: later,
        inventory: { warehouseId: "w1", completedAt: later },
      });
      const sale = [line("l1", { unidades: 5 })];
      const again = await serviceWith(
        makePrisma({ lines: sale, made: [made(10), recount], counts }),
      ).preview("t1");
      expect(again.madeDishes[0].portions).toBe(1);

      const full = await serviceWith(
        makePrisma({
          lines: sale,
          made: [made(10)],
          counts,
          fullCounts: [{ warehouseId: "w1", completedAt: later }],
        }),
      ).preview("t1");
      expect(full.madeDishes).toEqual([]);
      expect(meat(full)).toBeCloseTo(1);
    });
  });

  it("cierra las líneas ya contadas sin mover stock", async () => {
    const prisma = makePrisma({
      lines: [line("l1")],
      counts: [counted("carne", "2026-10-04T16:00:00Z")],
    });
    const result = await serviceWith(prisma).apply("t1");
    expect(result).toMatchObject({ applied: 1, movements: 0 });
    expect(prisma.stockMovement.create).not.toHaveBeenCalled();
  });

  it("sin sitio decidido, sale de donde se contó por última vez", async () => {
    const prisma = makePrisma({
      lines: [line("l1")],
      counts: [
        counted("carne", "2026-10-03T09:00:00Z", "w-congelador"),
        counted("carne", "2026-10-03T10:00:00Z", "w1", 0),
      ],
    });
    await serviceWith(prisma).apply("t1");
    expect(prisma.stockMovement.create.mock.calls[0][0].data).toMatchObject({
      warehouseId: "w-congelador",
      quantity: 0.4,
    });
  });

  it("quitado de su almacén sin decir dónde va, no sale de donde se contó", async () => {
    const prisma = makePrisma({
      lines: [line("l1")],
      counts: [counted("carne", "2026-10-03T09:00:00Z", "w-congelador", 0)],
    });
    const rows = await prisma.product.findMany();
    prisma.product.findMany = jest.fn(async () =>
      rows.map((p) => ({ ...p, storageUndecided: p.id === "carne" })),
    ) as any;
    await serviceWith(prisma).apply("t1");
    expect(prisma.stockMovement.create.mock.calls[0][0].data).toMatchObject({
      warehouseId: "w1",
    });
  });

  it("contado el almacén entero, lo que ya estaba a 0 tampoco resta lo anterior", async () => {
    const preview = await serviceWith(
      makePrisma({
        fullCounts: [
          { warehouseId: "w1", completedAt: new Date("2026-10-04T16:00:00Z") },
        ],
      }),
    ).preview("t1");
    expect(preview.consumption).toEqual([]);
  });

  it("contar entero otro almacén no toca lo que no se guarda allí", async () => {
    const preview = await serviceWith(
      makePrisma({
        fullCounts: [
          {
            warehouseId: "w-congelador",
            completedAt: new Date("2026-10-04T16:00:00Z"),
          },
        ],
      }),
    ).preview("t1");
    expect(preview.consumption.map((c) => c.productId)).toContain("carne");
    expect(preview.countedProducts).toBe(0);
  });

  it("a medio contar no descuenta ventas", async () => {
    const prisma = makePrisma({ openCount: "Inventario Congelador 1" });
    await expect(serviceWith(prisma).apply("t1")).rejects.toThrow(
      "Inventario Congelador 1",
    );
    expect(prisma.cuinerSaleLine.updateMany).not.toHaveBeenCalled();
  });
});

describe("CuinerStockService.requeueUnmapped", () => {
  it("devuelve a pendiente solo las líneas de platos ya enlazados", async () => {
    const prisma = makePrisma({});
    await serviceWith(prisma).requeueUnmapped("t1");
    expect(prisma.cuinerSaleLine.updateMany).toHaveBeenCalledWith({
      where: {
        tenantId: "t1",
        status: "SIN_MAPEO",
        OR: [
          { tipo: "P", producto: "00002" },
          { tipo: "P", producto: "00099" },
        ],
      },
      data: { status: "PENDIENTE" },
    });
  });
});

describe("CuinerStockService (plato «No descontar»)", () => {
  const opts = {
    lines: [
      line("l1", { producto: "00672", unidades: 1 }), // CALAMARES ROMANA a 0 €
      line("l2", { tipo: "I", producto: "00144", unidades: 1 }), // DOBLE → receta
    ],
    extraMaps: [
      {
        tipo: "P",
        producto: "00672",
        recipeId: null,
        productId: null,
        noStock: true,
      },
      { tipo: "I", producto: "00144", recipeId: "burger", productId: null },
    ],
  };

  it("no descuenta ni lo lista como sin enlazar", async () => {
    const preview = await serviceWith(makePrisma(opts)).preview("t1");
    expect(preview.linesToApply).toBe(1);
    expect(preview.linesUnmapped).toBe(0);
    expect(preview.unmappedDishes).toEqual([]);
    expect(preview.consumption.map((c) => c.productId)).toEqual(["carne"]);
  });

  it("cierra sus líneas como IGNORADA al aplicar", async () => {
    const prisma = makePrisma(opts);
    const res = await serviceWith(prisma).apply("t1");
    expect(res).toMatchObject({ applied: 1, unmapped: 0, ignored: 1 });
    expect(prisma.cuinerSaleLine.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["l1"] }, tenantId: "t1", status: "PENDIENTE" },
      data: { status: "IGNORADA" },
    });
  });
});

describe("CuinerStockService.preview (platos dentro de un menú)", () => {
  const share = {
    menuTipo: "M",
    menuProducto: "00041",
    producto: "00002",
    recipeId: "burger",
    people: 4,
  };
  const menuLine = { ...line("l9", { tipo: "M", producto: "00041" }) };
  const run = async (
    lines: ReturnType<typeof line>[],
    guests: number,
    extraMaps?: Record<string, unknown>[],
  ) => {
    const prisma = makePrisma({ lines, extraMaps });
    prisma.cuinerMenuDishShare.findMany.mockResolvedValue([share]);
    prisma.cuinerSaleLine.findMany
      .mockResolvedValueOnce(lines)
      .mockResolvedValueOnce([{ ...menuLine, unidades: guests }]);
    return serviceWith(prisma).preview("t1");
  };

  it("resta una ración cada 4 comensales, no una por persona", async () => {
    const preview = await run([line("l1", { unidades: 8, base: 0 })], 8);
    expect(preview.consumption[0].formats).toBeCloseTo(0.4, 10);
    expect(preview.linesToApply).toBe(1);
  });

  it("lo pedido con precio en la misma mesa descuenta como en la carta", async () => {
    const preview = await run(
      [
        line("l1", { unidades: 8, base: 0 }),
        line("l2", { unidades: 1, base: 12 }),
      ],
      8,
    );
    expect(preview.consumption[0].formats).toBeCloseTo(0.4 + 0.2, 10);
  });

  it("no reparte más platos que comensales tiene el menú", async () => {
    const preview = await run([line("l1", { unidades: 9, base: 0 })], 8);
    expect(preview.consumption[0].formats).toBeCloseTo(0.4 + 0.2, 10);
  });

  it("descuenta en el menú un plato que en la carta es «No descontar»", async () => {
    const preview = await run([line("l1", { unidades: 8, base: 0 })], 8, [
      { tipo: "P", producto: "00002", noStock: true },
    ]);
    expect(preview.consumption[0].formats).toBeCloseTo(0.4, 10);
  });

  it("una anulación del menú devuelve lo mismo que restó", async () => {
    const preview = await run([line("l1", { unidades: -8, base: 0 })], -8);
    expect(preview.consumption[0].formats).toBeCloseTo(-0.4, 10);
  });
});
