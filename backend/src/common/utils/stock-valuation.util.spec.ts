import { roundMoney, stockUnitCost } from "./stock-valuation.util";

const chipiron = {
  purchasePrice: 9,
  unitSize: 1,
  discountPercentage: 0,
  wastePercentage: 20,
};

describe("stockUnitCost", () => {
  it("chipirón a 9 €/kg con 20 % de merma: 3 kg sucios 27 €, 8 kg limpios 90 €", () => {
    expect(roundMoney(3 * stockUnitCost(chipiron, "RAW"))).toBe(27);
    expect(roundMoney(8 * stockUnitCost(chipiron, "CLEAN"))).toBe(90);
  });

  it("caja de 24 latas a 14,40 €: 72 latas valen 43,20 €", () => {
    const cocaCola = { purchasePrice: 14.4, unitSize: 24 };
    expect(roundMoney(72 * stockUnitCost(cocaCola, "RAW"))).toBe(43.2);
  });

  it("aplica el descuento fijo del proveedor", () => {
    expect(
      stockUnitCost(
        { purchasePrice: 10, unitSize: 2, discountPercentage: 10 },
        "RAW",
      ),
    ).toBeCloseTo(4.5);
  });
});
