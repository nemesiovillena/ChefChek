import { expectedPricePerOrderedUnit } from "./ordered-unit-cost.util";

describe("expectedPricePerOrderedUnit", () => {
  it("usa lo pagado por caja cuando la ficha guarda el precio del bote", () => {
    expect(
      expectedPricePerOrderedUnit("Caja", 4.9, [
        { quantity: 1, amount: 29.4 },
        { quantity: 2, amount: 58.8 },
      ]),
    ).toBe(29.4);
  });

  it("deja la ficha si se parece a lo pagado: está más al día", () => {
    expect(
      expectedPricePerOrderedUnit("Caja", 34.5, [{ quantity: 3, amount: 100 }]),
    ).toBe(34.5);
  });

  it("una entrega rara no cambia el precio", () => {
    expect(
      expectedPricePerOrderedUnit("Saco", 0.88, [
        { quantity: 3, amount: 3 },
        { quantity: 1, amount: 22 },
        { quantity: 3, amount: 66 },
      ]),
    ).toBe(22);
  });

  it("solo mira las cinco entregas más recientes", () => {
    const recent = Array.from({ length: 5 }, () => ({
      quantity: 1,
      amount: 20,
    }));
    const old = Array.from({ length: 9 }, () => ({ quantity: 1, amount: 90 }));
    expect(expectedPricePerOrderedUnit("Pieza", 2, [...recent, ...old])).toBe(
      20,
    );
  });

  it("lo pedido en kilos o litros se queda con la ficha", () => {
    expect(
      expectedPricePerOrderedUnit("kilo", 0.88, [{ quantity: 1, amount: 8.8 }]),
    ).toBe(0.88);
  });

  it("sin entregas válidas usa la ficha, o nada si no hay", () => {
    expect(
      expectedPricePerOrderedUnit("Caja", 5, [{ quantity: 1, amount: -29 }]),
    ).toBe(5);
    expect(expectedPricePerOrderedUnit("Caja", null, [])).toBeNull();
  });
});
