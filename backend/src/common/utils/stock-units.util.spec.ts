import { toReferenceQuantity } from "./stock-units.util";

const almendra = {
  referenceUnit: "kilo",
  purchaseFormat: "Bolsa",
  unitsPerFormat: 1,
  referenceUnitSize: 0.5,
  unitSize: 0.5,
  purchasePrice: 5.3,
};

const cocaCola = {
  referenceUnit: "unidad",
  purchaseFormat: "Caja",
  unitsPerFormat: 24,
  referenceUnitSize: 1,
  unitSize: 24,
  purchasePrice: 14.4,
};

const mascarpone = {
  referenceUnit: "kilo",
  purchaseFormat: "Caja 6 und",
  unitsPerFormat: 6,
  referenceUnitSize: 0.5,
  unitSize: 3,
  purchasePrice: 26.77,
};

describe("toReferenceQuantity", () => {
  it("convierte peso a la unidad de referencia", () => {
    expect(toReferenceQuantity(almendra, 500, "gr")).toEqual({
      quantity: 0.5,
      certain: true,
      rule: "measure",
    });
    expect(toReferenceQuantity(almendra, 3, "kg").quantity).toBe(3);
  });

  it("«unidad» de un artículo de kilo es una bolsa entera", () => {
    expect(toReferenceQuantity(almendra, 4, "unidad")).toEqual({
      quantity: 2,
      certain: true,
      rule: "format",
    });
  });

  it("el nombre del formato cuenta como formato", () => {
    expect(toReferenceQuantity(almendra, 4, "bolsa").quantity).toBe(2);
    expect(toReferenceQuantity(mascarpone, 2, "caja").quantity).toBe(6);
  });

  it("caja de 24: el precio de la línea dice si son cajas o latas", () => {
    expect(toReferenceQuantity(cocaCola, 3, "unidad", 14.4)).toEqual({
      quantity: 72,
      certain: true,
      rule: "format",
    });
    expect(toReferenceQuantity(cocaCola, 72, "unidad", 0.6)).toEqual({
      quantity: 72,
      certain: true,
      rule: "single-unit",
    });
  });

  it("tarrinas sueltas de una caja de 6 x 500 g", () => {
    expect(toReferenceQuantity(mascarpone, 6, "unidad", 4.46)).toEqual({
      quantity: 3,
      certain: true,
      rule: "single-unit",
    });
  });

  it("sin precio que lo aclare: formato, pero queda en duda", () => {
    expect(toReferenceQuantity(cocaCola, 3, "unidad")).toEqual({
      quantity: 72,
      certain: false,
      rule: "format",
    });
    expect(toReferenceQuantity(cocaCola, 3, "unidad", 5).certain).toBe(false);
  });

  it("unidad desconocida: formato y en duda", () => {
    expect(toReferenceQuantity(almendra, 2, "manojo")).toEqual({
      quantity: 1,
      certain: false,
      rule: "format",
    });
  });

  it("kilos en un artículo por unidades usan el peso medio", () => {
    const melon = { referenceUnit: "unidad", avgUnitWeight: 1.5 };
    expect(toReferenceQuantity(melon, 6, "kilo")).toEqual({
      quantity: 4,
      certain: true,
      rule: "unit-weight",
    });
    expect(toReferenceQuantity({ referenceUnit: "unidad" }, 6, "kilo")).toEqual(
      { quantity: 6, certain: false, rule: "unconverted" },
    );
  });

  it("litros en un artículo de kilo no se convierten", () => {
    expect(toReferenceQuantity(almendra, 2, "litro")).toEqual({
      quantity: 2,
      certain: false,
      rule: "unconverted",
    });
  });

  it("las devoluciones conservan el signo", () => {
    expect(toReferenceQuantity(almendra, -2, "unidad").quantity).toBe(-1);
    expect(toReferenceQuantity(cocaCola, -1, "unidad", 14.4).quantity).toBe(
      -24,
    );
  });
});
