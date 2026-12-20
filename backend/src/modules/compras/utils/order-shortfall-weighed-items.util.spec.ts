import {
  isOrderLineCovered,
  isQuantityComparable,
} from "./order-shortfall.util";

const line = (
  quantity: number,
  unit: string | null,
  receivedQuantity: number | null,
  referenceUnit: string | null,
) => ({
  quantity,
  unit,
  receivedQuantity,
  receivedSourceUnit: null,
  product: { referenceUnit },
});

describe("artículos a peso pedidos en piezas, bolsas o cajas", () => {
  it("no compara cantidades si se pide por piezas y se vende a peso", () => {
    expect(isQuantityComparable("Unidades", "kilo")).toBe(false);
    expect(isQuantityComparable("Bolsa", "kilo")).toBe(false);
    expect(isQuantityComparable("Caja", "kilo")).toBe(false);
  });

  it("sí compara si se pide en la misma magnitud o el artículo va por unidades", () => {
    expect(isQuantityComparable("kilo", "kilo")).toBe(true);
    expect(isQuantityComparable("g", "kg")).toBe(true);
    expect(isQuantityComparable("Caja", "unidad")).toBe(true);
    expect(isQuantityComparable("Caja", null)).toBe(true);
  });

  it("60 berenjenas pedidas y 28,5 kg servidos no es una falta", () => {
    expect(isOrderLineCovered(line(60, "Unidades", 28.5, "kilo"))).toBe(true);
  });

  it("2 bolsas pedidas y 10 kg servidos se da por llegado", () => {
    expect(isOrderLineCovered(line(2, "Bolsa", 10, "kilo"))).toBe(true);
  });

  it("si no llega nada sigue faltando", () => {
    expect(isOrderLineCovered(line(60, "Unidades", null, "kilo"))).toBe(false);
    expect(isOrderLineCovered(line(60, "Unidades", 0, "kilo"))).toBe(false);
  });

  it("pedido en kg de un artículo a peso sigue avisando de lo corto", () => {
    expect(isOrderLineCovered(line(10, "kilo", 5, "kilo"))).toBe(false);
    expect(isOrderLineCovered(line(10, "kilo", 9.9, "kilo"))).toBe(true);
  });

  it("artículo por unidades pedido por unidades sigue siendo exacto", () => {
    expect(isOrderLineCovered(line(10, "ud", 8, "unidad"))).toBe(false);
  });
});
