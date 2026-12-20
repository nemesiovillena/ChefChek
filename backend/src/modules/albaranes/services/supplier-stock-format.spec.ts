import { toStockEntry } from "../../../common/utils/stock-units.util";
import { withSupplierFormat } from "./supplier-stock-format";

const byKilo = {
  id: "queso",
  referenceUnit: "kilo",
  purchaseFormat: "Bote",
  unitsPerFormat: 1,
  referenceUnitSize: 1,
  unitSize: 1,
  purchasePrice: 6.95,
};
const twoKiloTub = {
  purchaseFormat: "Bote",
  unitsPerFormat: 1,
  referenceUnitSize: 2,
  unitSize: 2,
  purchasePrice: 11.59,
};
const clientWith = (offer: unknown) => ({
  productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(offer) },
});

describe("withSupplierFormat", () => {
  it("un bote de 2 kg suma 2 kg aunque el preferente facture por kilos", async () => {
    const client = clientWith({ ...twoKiloTub, isPreferred: false });
    const product = await withSupplierFormat(client, byKilo, "jet", "t1");
    expect(toStockEntry(product, 1, "ud", 11.95).quantity).toBe(2);
    expect(client.productSupplierOffer.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          productId: "queso",
          supplierId: "jet",
          tenantId: "t1",
          deletedAt: null,
        },
      }),
    );
  });

  it("6 kg facturados como «ud» suman 6 aunque el preferente venda botes de 2 kg", async () => {
    const product = await withSupplierFormat(
      clientWith({ ...byKilo, isPreferred: false }),
      { ...byKilo, ...twoKiloTub },
      "nicolas",
      "t1",
    );
    expect(toStockEntry(product, 6, "ud", 6.95).quantity).toBe(6);
  });

  it("con el proveedor preferente manda la ficha", async () => {
    const product = await withSupplierFormat(
      clientWith({ ...twoKiloTub, isPreferred: true }),
      byKilo,
      "jet",
      "t1",
    );
    expect(product).toBe(byKilo);
  });

  it("sin proveedor o sin oferta suya manda la ficha", async () => {
    const client = clientWith(null);
    expect(await withSupplierFormat(client, byKilo, null, "t1")).toBe(byKilo);
    expect(client.productSupplierOffer.findFirst).not.toHaveBeenCalled();
    expect(await withSupplierFormat(client, byKilo, "otro", "t1")).toBe(byKilo);
  });
});
