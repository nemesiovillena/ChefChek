import { Test, TestingModule } from "@nestjs/testing";
import { AppModule } from "../../src/app.module";
import { PrismaService } from "../../src/common/services/prisma.service";
import { AlbaranesService } from "../../src/modules/albaranes/albaranes.service";
import { AlbaranReturnService } from "../../src/modules/albaranes/services/albaran-return.service";
import { InventoryService } from "../../src/modules/almacenes/inventory.service";
import { TrashService } from "../../src/modules/trash/trash.service";

/**
 * La cantidad entra en el almacén al marcar «Mercancía recibida» y la
 * confirmación de oficina solo mueve diferencias. Contra Postgres real: lo que
 * importa es la suma final del stock tras cada paso.
 */
describe("E2E - El stock entra al recibir la mercancía", () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let albaranes: AlbaranesService;
  let returns: AlbaranReturnService;
  let inventories: InventoryService;
  let trash: TrashService;
  let tenantId: string;
  let supplierId: string;
  let warehouseId: string;
  let counter = 0;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    albaranes = moduleRef.get(AlbaranesService, { strict: false });
    returns = moduleRef.get(AlbaranReturnService, { strict: false });
    inventories = moduleRef.get(InventoryService, { strict: false });
    trash = moduleRef.get(TrashService, { strict: false });
    const tenant = await prisma.tenant.create({
      data: { name: "Stock al recibir", slug: `e2e-receipt-${Date.now()}` },
    });
    tenantId = tenant.id;
    supplierId = (
      await prisma.supplier.create({ data: { tenantId, name: "Carnes" } })
    ).id;
    warehouseId = (
      await prisma.warehouse.create({
        data: { tenantId, name: "General", isDefault: true } as any,
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.$executeRaw`DELETE FROM tenants WHERE id = ${tenantId}`;
    await prisma.$disconnect();
    await moduleRef.close();
  });

  const newProduct = (over: object = {}) =>
    prisma.product.create({
      data: {
        tenantId,
        name: `Artículo ${++counter}`,
        purchaseFormat: "kilo",
        referenceUnit: "kilo",
        purchasePrice: 10,
        netPrice: 10,
        supplierId,
        ...over,
      } as any,
    });

  const newAlbaran = async (
    lines: { productId: string | null; quantity: number; unit?: string }[],
    over: object = {},
  ) =>
    prisma.albaran.create({
      data: {
        tenantId,
        supplierId,
        warehouseId,
        internalNumber: `ALB-${++counter}`,
        ...over,
        lines: {
          create: lines.map((l, i) => ({
            description: `Línea ${i}`,
            quantity: l.quantity,
            unit: l.unit ?? "kilo",
            unitPrice: 10,
            lineAmount: l.quantity * 10,
            matchedProductId: l.productId,
            lineOrder: i,
          })),
        },
      } as any,
      include: { lines: { orderBy: { lineOrder: "asc" } } },
    });

  const stockOf = async (productId: string) => {
    const rows = await prisma.stock.findMany({
      where: { tenantId, productId },
    });
    return Math.round(rows.reduce((s, r) => s + r.quantity, 0) * 1000) / 1000;
  };
  const receive = (id: string) =>
    albaranes.updateStatus(id, "REVISADO", tenantId);
  const confirm = async (albaran: { id: string; lines: { id: string }[] }) => {
    const lines = await prisma.albaranLine.findMany({
      where: { albaranId: albaran.id, lineStatus: "PENDIENTE" },
    });
    for (const l of lines) {
      await albaranes.setLineStatus(albaran.id, l.id, "CONFIRMADO", tenantId);
    }
    await albaranes.updateStatus(albaran.id, "CONFIRMADO", tenantId);
  };
  const openCount = async (productId: string, quantity: number) => {
    const inventory = await prisma.inventory.create({
      data: {
        tenantId,
        warehouseId,
        name: "Recuento",
        mode: "ADJUST",
        status: "PENDING",
        createdBy: "u",
      } as any,
    });
    await prisma.inventoryItem.create({
      data: {
        inventoryId: inventory.id,
        productId,
        quantity,
        actualQuantity: quantity,
        unit: "kilo",
      },
    });
    await prisma.inventoryCountEntry.create({
      data: {
        tenantId,
        inventoryId: inventory.id,
        productId,
        quantity,
        loose: quantity,
        userId: "u",
      },
    });
    return () => inventories.complete(tenantId, inventory.id);
  };

  it("entra al recibir y la confirmación solo pone el precio", async () => {
    const p = await newProduct();
    const a = await newAlbaran([{ productId: p.id, quantity: 12 }]);
    expect(await stockOf(p.id)).toBe(0);
    await receive(a.id);
    expect(await stockOf(p.id)).toBe(12);
    const offers = () =>
      prisma.productSupplierOffer.count({ where: { productId: p.id } });
    expect(await offers()).toBe(0);
    await confirm(a);
    expect(await stockOf(p.id)).toBe(12);
    expect(await offers()).toBe(1);
  });

  it("si oficina corrige, solo se mueve la diferencia", async () => {
    const [p, q] = [await newProduct(), await newProduct()];
    const a = await newAlbaran([
      { productId: p.id, quantity: 12 },
      { productId: null, quantity: 3 },
    ]);
    await receive(a.id);
    const [l1, l2] = a.lines;
    await albaranes.updateLine(
      a.id,
      l1.id,
      { quantity: "10" } as any,
      tenantId,
    );
    expect(await stockOf(p.id)).toBe(10);
    // La línea sin artículo entra al enlazarla.
    await albaranes.matchLine(a.id, l2.id, q.id, tenantId);
    expect(await stockOf(q.id)).toBe(3);
    // Artículo equivocado: sale de uno y entra en el otro.
    await albaranes.matchLine(a.id, l2.id, p.id, tenantId);
    expect([await stockOf(p.id), await stockOf(q.id)]).toEqual([13, 0]);
    await albaranes.setLineStatus(a.id, l2.id, "RECHAZADO", tenantId);
    expect(await stockOf(p.id)).toBe(10);
    await confirm(a);
    expect(await stockOf(p.id)).toBe(10);
    await albaranes.correctConfirmedLineQuantity(
      a.id,
      l1.id,
      { quantity: "9" } as any,
      tenantId,
    );
    expect(await stockOf(p.id)).toBe(9);
  });

  it("lo recibido antes de contar no se suma otra vez", async () => {
    const p = await newProduct();
    const a = await newAlbaran([{ productId: p.id, quantity: 20 }]);
    await receive(a.id);
    // Al contar ya se habían gastado 5.
    await (
      await openCount(p.id, 15)
    )();
    expect(await stockOf(p.id)).toBe(15);
    await albaranes.updateLine(
      a.id,
      a.lines[0].id,
      { quantity: "18" } as any,
      tenantId,
    );
    await confirm(a);
    expect(await stockOf(p.id)).toBe(15);
  });

  it("lo que llega a medio contar se conserva al cerrar", async () => {
    const p = await newProduct();
    const close = await openCount(p.id, 4);
    const a = await newAlbaran([{ productId: p.id, quantity: 6 }]);
    await receive(a.id);
    await close();
    expect(await stockOf(p.id)).toBe(10);
    await confirm(a);
    expect(await stockOf(p.id)).toBe(10);
  });

  it("los albaranes recibidos antes de esta regla entran al confirmar, salvo lo ya contado", async () => {
    const [p, q] = [await newProduct(), await newProduct()];
    const old = { status: "REVISADO", createdAt: new Date("2026-01-01") };
    const a = await newAlbaran([{ productId: p.id, quantity: 7 }], old);
    const b = await newAlbaran([{ productId: q.id, quantity: 7 }], old);
    await albaranes.updateLine(
      a.id,
      a.lines[0].id,
      { quantity: "8" } as any,
      tenantId,
    );
    expect(await stockOf(p.id)).toBe(0);
    await confirm(a);
    expect(await stockOf(p.id)).toBe(8);
    await (
      await openCount(q.id, 2)
    )();
    await confirm(b);
    expect(await stockOf(q.id)).toBe(2);
  });

  it("cambiar de almacén mueve la mercancía, y no la duplica si ya se contó", async () => {
    const other = await prisma.warehouse.create({
      data: { tenantId, name: "Congelador" } as any,
    });
    const inOther = async (productId: string) =>
      (
        await prisma.stock.findFirst({
          where: { productId, warehouseId: other.id },
        })
      )?.quantity ?? 0;
    const [p, q] = [await newProduct(), await newProduct()];
    const a = await newAlbaran([
      { productId: p.id, quantity: 9 },
      { productId: q.id, quantity: 9 },
    ]);
    await receive(a.id);
    await (
      await openCount(q.id, 9)
    )();
    // Recibir no fija el almacén en la línea: eso significa «elegido a mano».
    const received = await prisma.albaranLine.findUniqueOrThrow({
      where: { id: a.lines[0].id },
    });
    expect(received.warehouseId).toBeNull();
    for (const line of a.lines) {
      await albaranes.updateLine(
        a.id,
        line.id,
        { warehouseId: other.id } as any,
        tenantId,
      );
    }
    expect([await stockOf(p.id), await inOther(p.id)]).toEqual([9, 9]);
    expect([await stockOf(q.id), await inOther(q.id)]).toEqual([9, 0]);
    await confirm(a);
    expect([await stockOf(p.id), await stockOf(q.id)]).toEqual([9, 9]);
  });

  it("borrar un albarán recibido saca su mercancía y recuperarlo la devuelve", async () => {
    const p = await newProduct();
    const a = await newAlbaran([{ productId: p.id, quantity: 5 }]);
    await receive(a.id);
    await albaranes.remove(a.id, tenantId);
    expect(await stockOf(p.id)).toBe(0);
    await trash.restore("albaran", a.id, tenantId);
    expect(await stockOf(p.id)).toBe(5);
  });

  it("una devolución sale al aplicarla y vuelve al deshacerla", async () => {
    const p = await newProduct();
    const a = await newAlbaran([{ productId: p.id, quantity: 10 }]);
    await receive(a.id);
    const ret = await prisma.albaranReturn.create({
      data: {
        tenantId,
        albaranId: a.id,
        description: "Golpeado",
        reason: "Roto",
        reportedByName: "Ana",
      },
    });
    const apply = () =>
      returns.apply(
        a.id,
        ret.id,
        { lineId: a.lines[0].id, quantity: 4, settlement: "IN_ALBARAN" } as any,
        tenantId,
      );
    await apply();
    expect(await stockOf(p.id)).toBe(6);
    await returns.unapply(a.id, ret.id, tenantId);
    expect(await stockOf(p.id)).toBe(10);
    await apply();
    await confirm(a);
    expect(await stockOf(p.id)).toBe(6);
  });

  it("los cargos sin inventario no entran y dos cambios a la vez no duplican", async () => {
    const [cargo, p] = [
      await newProduct({ tracksInventory: false }),
      await newProduct(),
    ];
    const a = await newAlbaran([
      { productId: cargo.id, quantity: 1 },
      { productId: p.id, quantity: 5 },
    ]);
    await receive(a.id);
    await Promise.all(
      ["6", "7", "8"].map((quantity) =>
        albaranes.updateLine(
          a.id,
          a.lines[1].id,
          { quantity } as any,
          tenantId,
        ),
      ),
    );
    const line = await prisma.albaranLine.findUniqueOrThrow({
      where: { id: a.lines[1].id },
    });
    expect(await stockOf(cargo.id)).toBe(0);
    expect(await stockOf(p.id)).toBe(line.quantity);
  });
});
