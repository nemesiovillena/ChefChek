import { ALREADY_IN_STOCK_UNIT } from "../../common/utils/stock-units.util";
import {
  StockUnitReviewService,
  unitsInFormatName,
} from "./stock-unit-review.service";

const almendra = {
  id: "almendra",
  name: "Almendra laminada bolsa 500 g",
  referenceUnit: "kilo",
  purchaseFormat: "Bolsa",
  unitsPerFormat: 1,
  referenceUnitSize: 0.5,
  unitSize: 0.5,
  avgUnitWeight: null,
  purchasePrice: 5.3,
};

const cerveza = {
  id: "cerveza",
  name: "Cerveza sin gluten 24/3",
  referenceUnit: "unidad",
  purchaseFormat: "Caja",
  unitsPerFormat: 24,
  referenceUnitSize: 1,
  unitSize: 24,
  avgUnitWeight: null,
  purchasePrice: 21,
};

const stockRow = (id: string, quantity: number, extra: any = {}) => ({
  id,
  warehouseId: "w1",
  quantity,
  unitsReviewedAt: null,
  warehouse: { name: "General" },
  ...extra,
});

const mv = (productId: string, quantity: number, unit: string, extra = {}) => ({
  productId,
  reason: null,
  warehouseId: "w1",
  type: "ENTRANCE",
  quantity,
  unit,
  originalQuantity: null,
  originalUnit: null,
  unitUncertain: false,
  createdAt: new Date("2026-11-01"),
  ...extra,
});

function makePrisma(
  products: any[],
  movements: any[],
  inventories: any[] = [],
  albaranLines: any[] = [],
) {
  return {
    product: { findMany: jest.fn(async () => products) },
    stockMovement: { findMany: jest.fn(async () => movements) },
    inventory: { findMany: jest.fn(async () => inventories) },
    albaranLine: { findMany: jest.fn(async () => albaranLines) },
  } as any;
}

describe("StockUnitReviewService.list", () => {
  it("propone pasar «4 unidad» de bolsa de 0,5 kg a 2 kg", async () => {
    const prisma = makePrisma(
      [{ ...almendra, stocks: [stockRow("s1", 4)] }],
      [mv("almendra", 4, "unidad")],
    );
    const [item] = await new StockUnitReviewService(prisma).list("t1");
    expect(item.rows).toEqual([
      {
        stockId: "s1",
        warehouseName: "General",
        quantity: 4,
        proposal: 2,
        options: [],
      },
    ]);
    expect(item.reasons[0]).toContain("«4 unidad»");
  });

  it("solo corrige lo dudoso: 3 kg + 4 bolsas = 7 → 5 kg", async () => {
    const prisma = makePrisma(
      [{ ...almendra, stocks: [stockRow("s1", 7)] }],
      [mv("almendra", 3, "kilo"), mv("almendra", 4, "unidad")],
    );
    const [item] = await new StockUnitReviewService(prisma).list("t1");
    expect(item.rows[0].proposal).toBe(5);
  });

  it("no lista lo que ya está en la unidad de referencia", async () => {
    const prisma = makePrisma(
      [{ ...almendra, stocks: [stockRow("s1", 3)] }],
      [mv("almendra", 3, "kilo")],
    );
    expect(await new StockUnitReviewService(prisma).list("t1")).toEqual([]);
  });

  it("caja de 24 sin saber si eran cajas o botellines: ofrece las dos cuentas", async () => {
    const prisma = makePrisma(
      [{ ...cerveza, stocks: [stockRow("s1", 48)] }],
      [mv("cerveza", 48, "unidad")],
    );
    const [item] = await new StockUnitReviewService(prisma).list("t1");
    expect(item.rows[0]).toMatchObject({
      proposal: null,
      options: [
        { label: "Eran «Caja» de 24", quantity: 1152 },
        { label: "Eran unidades sueltas", quantity: 48 },
      ],
    });
  });

  it("el precio de la línea del albarán aclara si eran cajas o botellines", async () => {
    const albaranId = "cmv9a33vu05mcvju5v9p9zqc8";
    const scenario = (quantity: number, unitPrice: number) =>
      makePrisma(
        [{ ...cerveza, stocks: [stockRow("s1", quantity)] }],
        [
          mv("cerveza", quantity, "unidad", {
            reason: `Entrada desde albarán ALB-0177 (${albaranId})`,
          }),
        ],
        [],
        [{ albaranId, matchedProductId: "cerveza", quantity, unitPrice }],
      );

    // 21 € es lo que vale la caja: 2 cajas son 48 ud.
    const [item] = await new StockUnitReviewService(scenario(2, 21)).list("t1");
    expect(item.rows[0]).toMatchObject({ proposal: 48, options: [] });

    // 0,90 € es un botellín suelto: 48 ya son 48 ud, nada que revisar.
    expect(
      await new StockUnitReviewService(scenario(48, 0.9)).list("t1"),
    ).toEqual([]);
  });

  it("artículo por unidades con tamaño de unidad 0,125: primero la ficha", async () => {
    const prisma = makePrisma(
      [
        {
          ...cerveza,
          referenceUnitSize: 0.125,
          unitsPerFormat: 6,
          unitSize: 0.75,
          stocks: [stockRow("s1", 12)],
        },
      ],
      [mv("cerveza", 12, "unidad")],
    );
    const [item] = await new StockUnitReviewService(prisma).list("t1");
    expect(item.reasons.some((r) => r.startsWith("Va por unidades"))).toBe(
      true,
    );
    expect(item.rows[0]).toMatchObject({ proposal: null, options: [] });
  });

  it("lo anterior a un inventario o a la revisión ya no cuenta", async () => {
    const prisma = makePrisma(
      [
        {
          ...almendra,
          stocks: [
            stockRow("s1", 2, { unitsReviewedAt: new Date("2026-11-10") }),
          ],
        },
      ],
      [mv("almendra", 4, "unidad")],
    );
    expect(await new StockUnitReviewService(prisma).list("t1")).toEqual([]);

    const afterInventory = makePrisma(
      [{ ...almendra, stocks: [stockRow("s1", 2)] }],
      [mv("almendra", 4, "unidad")],
      [
        {
          warehouseId: "w1",
          completedAt: new Date("2026-11-10"),
          items: [{ productId: "almendra" }],
        },
      ],
    );
    expect(await new StockUnitReviewService(afterInventory).list("t1")).toEqual(
      [],
    );
  });

  it("un movimiento nuevo que quedó en duda vuelve a sacar el artículo", async () => {
    const prisma = makePrisma(
      [
        {
          ...cerveza,
          stocks: [
            stockRow("s1", 72, { unitsReviewedAt: new Date("2026-11-10") }),
          ],
        },
      ],
      [
        mv("cerveza", 72, "unidad", {
          originalQuantity: 3,
          originalUnit: "unidad",
          unitUncertain: true,
          createdAt: new Date("2026-12-09"),
        }),
      ],
    );
    const [item] = await new StockUnitReviewService(prisma).list("t1");
    expect(item.rows[0].options).toEqual([
      { label: "Eran «Caja» de 24", quantity: 72 },
      { label: "Eran unidades sueltas", quantity: 3 },
    ]);
  });

  it("avisa del formato «Caja 24» contado como 1 unidad", async () => {
    const prisma = makePrisma(
      [
        {
          ...cerveza,
          purchaseFormat: "Caja 24 u",
          unitsPerFormat: 1,
          unitSize: 1,
          stocks: [stockRow("s1", 5)],
        },
      ],
      [mv("cerveza", 5, "unidad")],
    );
    const [item] = await new StockUnitReviewService(prisma).list("t1");
    expect(item.reasons).toContain(
      "El formato «Caja 24 u» cuenta como 1 unidad: corrige en la ficha cuántas unidades lleva y vuelve aquí",
    );
    // Con la ficha mal no se propone nada: primero hay que corregirla.
    expect(item.rows[0]).toMatchObject({ proposal: null, options: [] });
  });
});

describe("unitsInFormatName", () => {
  it.each([
    ["Caja 24 u", 24],
    ["Caja 24", 24],
    ["CAJA 100 SOBRES", 100],
    ["Caja 5x30 und", 150],
    ["Caja 5x1 kg", 5],
    ["Caja 6x1,6 kg", 6],
    ["Caja 12x1", 12],
    ["SACO 5KG", null],
    ["Caja 4,5 kg", null],
    ["Caja 1 kg", null],
    ["Bolsa", null],
    [null, null],
  ])("%s → %s", (format, expected) => {
    expect(unitsInFormatName(format)).toBe(expected);
  });
});

describe("StockUnitReviewService.list: falsas alarmas", () => {
  const list = (...args: Parameters<typeof makePrisma>) =>
    new StockUnitReviewService(makePrisma(...args)).list("t1");
  const caja12 = {
    ...cerveza,
    purchaseFormat: "Caja 12 und",
    unitsPerFormat: 1,
    unitSize: 1,
    purchasePrice: 4.48,
  };

  it("caja de 12 comprada de 12 en 12: la ficha está bien", async () => {
    expect(
      await list(
        [{ ...caja12, stocks: [stockRow("s1", 36)] }],
        [mv("cerveza", 24, "unidad"), mv("cerveza", 12, "unidad")],
      ),
    ).toEqual([]);
  });

  it("caja de 12 de la que entra 1: la ficha está mal", async () => {
    const [item] = await list(
      [{ ...caja12, stocks: [stockRow("s1", 1)] }],
      [mv("cerveza", 1, "unidad")],
    );
    expect(item.reasons[0]).toContain("cuenta como 1 unidad");
  });

  it("artículo de kilo con el tamaño sin poner: sigue pidiendo la ficha", async () => {
    const [item] = await list(
      [
        {
          ...almendra,
          purchaseFormat: "Caja 6 un bolsa 2kg",
          referenceUnitSize: 1,
          unitSize: 1,
          stocks: [stockRow("s1", 6)],
        },
      ],
      [mv("almendra", 6, "unidad")],
    );
    expect(item.reasons[0]).toContain("cuenta como 1 unidad");
  });

  it("lo que entró pesado no depende de la ficha", async () => {
    expect(
      await list(
        [
          {
            ...almendra,
            purchaseFormat: "Caja 5x1 kg",
            referenceUnitSize: 1,
            unitSize: 1,
            stocks: [stockRow("s1", 5)],
          },
        ],
        [mv("almendra", 5, "kilo")],
      ),
    ).toEqual([]);
  });

  it("tras contarlo en un inventario, la ficha deja de avisar", async () => {
    expect(
      await list(
        [{ ...caja12, stocks: [stockRow("s1", 7)] }],
        [
          mv("cerveza", 1, "unidad"),
          // El ajuste del propio recuento se guarda justo después del cierre.
          mv("cerveza", 6, "unidad", {
            type: "ADJUSTMENT",
            originalQuantity: 6,
            originalUnit: ALREADY_IN_STOCK_UNIT,
            createdAt: new Date("2026-11-10T00:00:01"),
          }),
        ],
        [
          {
            warehouseId: "w1",
            completedAt: new Date("2026-11-10"),
            items: [{ productId: "cerveza" }],
          },
        ],
      ),
    ).toEqual([]);
  });

  const albaranId = "cmv9a33vu05mcvju5v9p9zqc8";
  const reason = `Entrada desde albarán ALB-0177 (${albaranId})`;

  it("compara el precio con el descuento aplicado", async () => {
    // Tarifa 32,75 €, neto 21 €: es la caja de la ficha.
    const [item] = await list(
      [{ ...cerveza, stocks: [stockRow("s1", 2)] }],
      [mv("cerveza", 2, "unidad", { reason })],
      [],
      [
        {
          albaranId,
          matchedProductId: "cerveza",
          quantity: 2,
          unitPrice: 32.75,
          totalPrice: 42,
        },
      ],
    );
    expect(item.rows[0]).toMatchObject({ proposal: 48, options: [] });
  });

  it("si tarifa y neto se contradicen, lo deja en duda", async () => {
    // Paquete de 2 a 10 €: la tarifa parece el paquete y el neto, una unidad.
    const [item] = await list(
      [
        {
          ...cerveza,
          unitsPerFormat: 2,
          unitSize: 2,
          purchasePrice: 10,
          stocks: [stockRow("s1", 1)],
        },
      ],
      [mv("cerveza", 1, "unidad", { reason })],
      [],
      [
        {
          albaranId,
          matchedProductId: "cerveza",
          quantity: 1,
          unitPrice: 10,
          totalPrice: 5,
        },
      ],
    );
    expect(item.rows[0].options).toHaveLength(2);
  });

  it("entrada dudosa que el precio confirma tal como está: no avisa", async () => {
    expect(
      await list(
        [{ ...cerveza, stocks: [stockRow("s1", 48)] }],
        [
          mv("cerveza", 48, "unidad", {
            reason,
            originalQuantity: 2,
            originalUnit: "ud",
            unitUncertain: true,
          }),
        ],
        [],
        [
          {
            albaranId,
            matchedProductId: "cerveza",
            quantity: 2,
            unitPrice: 32.75,
            totalPrice: 42,
          },
        ],
      ),
    ).toEqual([]);
  });

  it("los ajustes de un inventario o traspaso no se vuelven a convertir", async () => {
    expect(
      await list(
        [{ ...cerveza, stocks: [stockRow("s1", 30)] }],
        [
          mv("cerveza", 5, "unidad", {
            type: "ADJUSTMENT",
            originalQuantity: 5,
            originalUnit: ALREADY_IN_STOCK_UNIT,
          }),
        ],
      ),
    ).toEqual([]);
  });
});

describe("StockUnitReviewService.confirm", () => {
  it("fija la cantidad, apunta el ajuste con la de antes y marca la fila revisada", async () => {
    const tx: any = {
      stock: {
        findFirst: jest.fn(async () => ({
          id: "s1",
          quantity: 4,
          warehouseId: "w1",
        })),
        update: jest.fn(),
      },
      stockMovement: { create: jest.fn() },
    };
    const prisma: any = {
      product: {
        findFirst: jest.fn(async () => ({
          id: "almendra",
          referenceUnit: "kilo",
        })),
      },
      $transaction: jest.fn((fn: any) => fn(tx)),
    };

    const result = await new StockUnitReviewService(prisma).confirm(
      "t1",
      "almendra",
      { rows: [{ stockId: "s1", quantity: 2 }] },
    );

    expect(result.data.changed).toBe(1);
    expect(tx.stockMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: "ADJUSTMENT",
        quantity: -2,
        originalQuantity: 4,
        reason: "Revisión de unidades: 4 → 2 kilo",
      }),
    });
    expect(tx.stock.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: expect.objectContaining({
        quantity: 2,
        unitsReviewedAt: expect.any(Date),
      }),
    });
  });
});
