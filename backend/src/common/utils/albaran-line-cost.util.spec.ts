import { resolveAlbaranLineCost } from "./albaran-line-cost.util";

describe("resolveAlbaranLineCost", () => {
  const barrel = {
    applyDiscountToCost: true,
    quantity: 2,
    unitPrice: 135.22,
    totalPrice: 114.8 as number | null,
    discountPercentage: 0,
  };

  it("usa el neto del papel cuando la línea trae descuento", () => {
    expect(resolveAlbaranLineCost(barrel)).toBeCloseTo(57.4);
  });

  it("acepta un descuento alto pero real (70 %)", () => {
    expect(
      resolveAlbaranLineCost({
        ...barrel,
        quantity: 5,
        unitPrice: 10.14,
        totalPrice: 15.26,
      }),
    ).toBeCloseTo(3.052);
  });

  it("acepta 2 unidades al 50 %, aunque el neto coincida con la tarifa de una", () => {
    expect(
      resolveAlbaranLineCost({
        ...barrel,
        quantity: 2,
        unitPrice: 39.81,
        totalPrice: 39.81,
      }),
    ).toBeCloseTo(19.905);
  });

  it.each([
    ["la opción está desmarcada", { applyDiscountToCost: false }],
    ["el papel no trae neto", { totalPrice: null }],
    ["el artículo tiene descuento fijo", { discountPercentage: 17.93 }],
    ["la cantidad es negativa", { quantity: -2, totalPrice: -114.8 }],
    ["el neto es mayor que cantidad × precio", { totalPrice: 1622.64 }],
    ["el neto solo difiere por redondeo", { totalPrice: 270.437 }],
  ])("mantiene el precio unitario si %s", (_case, override) => {
    expect(resolveAlbaranLineCost({ ...barrel, ...override })).toBe(135.22);
  });

  it("mantiene €/kg si la cantidad viene en gramos", () => {
    expect(
      resolveAlbaranLineCost({
        ...barrel,
        quantity: 530,
        unitPrice: 220,
        totalPrice: 116.6,
      }),
    ).toBe(220);
  });

  it("devuelve el regalo o abono tal cual, nunca la tarifa", () => {
    expect(resolveAlbaranLineCost({ ...barrel, totalPrice: 0 })).toBe(0);
    expect(resolveAlbaranLineCost({ ...barrel, totalPrice: -10 })).toBe(-5);
  });
});
