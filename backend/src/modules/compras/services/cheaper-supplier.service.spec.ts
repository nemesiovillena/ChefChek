import { Test } from "@nestjs/testing";
import { PrismaService } from "../../../common/services/prisma.service";
import { CheaperSupplierService } from "./cheaper-supplier.service";

describe("CheaperSupplierService", () => {
  let service: CheaperSupplierService;
  const prismaMock = {
    productSupplierOffer: { findMany: jest.fn() },
    albaranLine: { findMany: jest.fn() },
  };

  const own = (purchasePrice: number, unitSize = 1) => ({
    productId: "queso",
    purchasePrice,
    unitSize,
    product: { referenceUnit: "kilo" },
  });
  const other = (supplierId: string, purchasePrice: number, unitSize = 1) => ({
    productId: "queso",
    supplierId,
    purchasePrice,
    unitSize,
    supplier: { name: supplierId },
  });
  const offers = (mine: unknown[], others: unknown[]) =>
    prismaMock.productSupplierOffer.findMany
      .mockResolvedValueOnce(mine)
      .mockResolvedValueOnce(others);

  beforeEach(async () => {
    jest.resetAllMocks();
    prismaMock.albaranLine.findMany.mockResolvedValue([]);
    const module = await Test.createTestingModule({
      providers: [
        CheaperSupplierService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();
    service = module.get(CheaperSupplierService);
  });

  it("compara por kilo: el bote de 2 kg a 11,59 gana a 6,95 €/kg", async () => {
    offers([own(6.95)], [other("jet", 11.59, 2)]);
    const date = new Date("2026-10-15");
    prismaMock.albaranLine.findMany.mockResolvedValue([
      { matchedProductId: "queso", albaran: { supplierId: "jet", date } },
    ]);
    expect(await service.findCheaper("t1", "nicolas")).toEqual([
      {
        productId: "queso",
        supplierId: "jet",
        supplierName: "jet",
        referenceUnit: "kilo",
        ownPrice: 6.95,
        otherPrice: 5.795,
        kind: "CHEAPER",
        lastPurchaseAt: date,
      },
    ]);
  });

  it("no avisa si este proveedor ya es el más barato o la diferencia no llega a un céntimo", async () => {
    offers([own(5.8)], [other("a", 6.95), other("b", 5.795)]);
    expect(await service.findCheaper("t1", "jet")).toEqual([]);
    expect(prismaMock.albaranLine.findMany).not.toHaveBeenCalled();
  });

  it("con más de un 40 % de diferencia pide revisar el formato", async () => {
    offers([own(6.95)], [other("frutas", 2.05)]);
    const [row] = await service.findCheaper("t1", "nicolas");
    expect(row).toMatchObject({ kind: "CHECK_FORMAT", supplierId: "frutas" });
  });

  it("justo en el 40 % todavía lo recomienda", async () => {
    offers([own(10)], [other("a", 6)]);
    const [row] = await service.findCheaper("t1", "nicolas");
    expect(row.kind).toBe("CHEAPER");
  });

  it("recomienda el precio creíble antes que uno dudoso más bajo", async () => {
    offers([own(8.95)], [other("dudoso", 1), other("creible", 6.39)]);
    const [row] = await service.findCheaper("t1", "jet");
    expect(row).toMatchObject({ kind: "CHEAPER", supplierId: "creible" });
  });

  it("limita los otros proveedores a los de la persona y nunca incluye el propio", async () => {
    offers([own(6.95)], []);
    await service.findCheaper("t1", "nicolas", ["nicolas", "jet"]);
    expect(
      prismaMock.productSupplierOffer.findMany.mock.calls[1][0].where,
    ).toMatchObject({
      tenantId: "t1",
      supplierId: { not: "nicolas", in: ["nicolas", "jet"] },
    });
  });
});
