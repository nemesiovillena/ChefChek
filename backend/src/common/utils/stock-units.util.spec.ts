import { toFormatPrice, toReferenceQuantity } from "./stock-units.util";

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
      needsBasis: true,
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

describe("toReferenceQuantity con la «ud» elegida por el usuario", () => {
  it("SINGLE: latas sueltas aunque el precio no lo aclare", () => {
    expect(toReferenceQuantity(cocaCola, 3, "unidad", 5, "SINGLE")).toEqual({
      quantity: 3,
      certain: true,
      rule: "single-unit",
    });
  });

  it("FORMAT: cajas enteras", () => {
    expect(toReferenceQuantity(cocaCola, 3, "unidad", 5, "FORMAT")).toEqual({
      quantity: 72,
      certain: true,
      rule: "format",
    });
  });
});

// Caja de 3 garrafas de 5 L, precio de la caja 34,50 € (2,30 €/L).
const aceiteCaja = {
  referenceUnit: "litro",
  purchaseFormat: "Caja 3x5 l",
  unitsPerFormat: 3,
  referenceUnitSize: 5,
  unitSize: 15,
  purchasePrice: 34.5,
};

describe("toFormatPrice", () => {
  it("facturado por litro: precio de la caja", () => {
    expect(toFormatPrice(aceiteCaja, 30, "l", 2.3, 2.231)).toEqual({
      price: 33.465,
      certain: true,
      needsBasis: false,
    });
  });

  it("«ud» con precio de garrafa: precio de la caja", () => {
    const r = toFormatPrice(aceiteCaja, 18, "ud", 11.5, 11.5);
    expect(r.price).toBeCloseTo(34.5, 4);
    expect(r.certain).toBe(true);
  });

  it("«ud» con precio de caja: se queda como está", () => {
    expect(toFormatPrice(aceiteCaja, 6, "ud", 34, 34).price).toBe(34);
  });

  it("«ud» con precio que no se parece a nada: pide elegir", () => {
    const r = toFormatPrice(aceiteCaja, 6, "ud", 20, 20);
    expect(r.needsBasis).toBe(true);
    expect(r.certain).toBe(false);
  });

  it("«ud» elegida como garrafa: precio de la caja", () => {
    expect(toFormatPrice(aceiteCaja, 6, "ud", 20, 20, "SINGLE").price).toBe(60);
  });

  it("garrafa de 5 L facturada por ud (formato de 1): sin cambio", () => {
    const garrafa = {
      ...aceiteCaja,
      purchaseFormat: "Garrafa 5 l",
      unitsPerFormat: 1,
      unitSize: 5,
      purchasePrice: 8.082,
    };
    expect(toFormatPrice(garrafa, 30, "ud", 8.98, 8.082).price).toBe(8.082);
  });

  it("artículo por kilo de formato 1 facturado por kilo: sin cambio", () => {
    const kilo = { ...almendra, referenceUnitSize: 1, unitSize: 1 };
    expect(toFormatPrice(kilo, 3.2, "kg", 4.1, 4.1).price).toBe(4.1);
  });

  it("gramos en un artículo de bolsa de 0,5 kg", () => {
    // 500 g a 0,0106 €/g = 10,6 €/kg → bolsa de 0,5 kg = 5,30 €.
    expect(toFormatPrice(almendra, 500, "g", 0.0106, 0.0106).price).toBe(5.3);
  });

  it("unidades que no se pueden convertir: el precio de la línea", () => {
    expect(toFormatPrice(almendra, 2, "litro", 3, 3)).toEqual({
      price: 3,
      certain: false,
      needsBasis: false,
    });
  });

  it("caja con descuento: el coste neto dice que es la caja", () => {
    // Cerveza: tarifa 32,75 €/caja, neto 21,94 €; la ficha guarda el neto.
    const cerveza = { ...cocaCola, purchasePrice: 21.945 };
    const r = toFormatPrice(cerveza, 2, "ud", 32.75, 21.945);
    expect(r).toEqual({ price: 21.945, certain: true, needsBasis: false });
  });

  it("gramos con precio por kilo («530 gr × 220»): el precio ya es por kilo", () => {
    const trufa = { ...almendra, referenceUnitSize: 1, unitSize: 1 };
    // 530 × 220 = 116.600 frente a 116,60 € del papel: unidades distintas.
    expect(toFormatPrice(trufa, 530, "gr", 220, 220, null, 116.6).price).toBe(
      220,
    );
  });

  it("gramos con precio por gramo que cuadran con el importe: se convierten", () => {
    expect(
      toFormatPrice(almendra, 500, "g", 0.0106, 0.0106, null, 5.3).price,
    ).toBe(5.3);
  });

  it("cantidad 0 no divide por cero", () => {
    expect(toFormatPrice(aceiteCaja, 0, "l", 2.3, 2.3).price).toBe(34.5);
  });
});
