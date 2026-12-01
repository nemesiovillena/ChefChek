import {
  convertReceivedToOrderUnit,
  deriveWeightPerUnit,
  isBilledPerFormat,
} from "./reception-unit-conversion.util";

describe("convertReceivedToOrderUnit", () => {
  const base = {
    receivedUnitPrice: 5,
    expectedPrice: null as number | null,
    unitsPerFormat: 1,
    avgUnitWeight: null as number | null,
  };

  it("misma magnitud: kg→kg identidad", () => {
    const r = convertReceivedToOrderUnit({
      ...base,
      orderUnit: "kilo",
      receivedQuantity: 7.4,
      receivedUnit: "kg",
    })!;
    expect(r.quantity).toBeCloseTo(7.4);
    expect(r.price).toBeCloseTo(5);
    expect(r.sourceUnit).toBeNull();
    expect(r.crossCategory).toBe(false);
  });

  it("misma magnitud: g→kg convierte cantidad y precio sin invertir factores", () => {
    const r = convertReceivedToOrderUnit({
      ...base,
      orderUnit: "kg",
      receivedQuantity: 7400, // g
      receivedUnit: "g",
      receivedUnitPrice: 0.005, // €/g = 5 €/kg
    })!;
    expect(r.quantity).toBeCloseTo(7.4);
    expect(r.price).toBeCloseTo(5); // 0.005 €/g × 1000 g/kg
  });

  it("pedido ud + albarán kg con peso aprendido → convierte y no reaprende", () => {
    const r = convertReceivedToOrderUnit({
      ...base,
      orderUnit: "ud",
      receivedQuantity: 7.4,
      receivedUnit: "kg",
      avgUnitWeight: 0.37,
    })!;
    expect(r.quantity).toBeCloseTo(20);
    expect(r.price).toBeCloseTo(1.85); // 5 €/kg × 0,37 kg/ud
    expect(r.sourceQuantity).toBeCloseTo(7.4);
    expect(r.sourceUnit).toBe("kg");
    expect(r.crossCategory).toBe(true);
    expect(r.learnedWeightPerUnit).toBeNull();
  });

  it("pedido ud + albarán kg sin peso → aprende del ratio de precios en el mismo cruce", () => {
    const r = convertReceivedToOrderUnit({
      ...base,
      orderUnit: "ud",
      receivedQuantity: 7.4,
      receivedUnit: "kg",
      expectedPrice: 1.85, // €/ud ÷ 5 €/kg = 0,37 kg/ud
    })!;
    expect(r.learnedWeightPerUnit).toBeCloseTo(0.37);
    expect(r.quantity).toBeCloseTo(20);
    expect(r.price).toBeCloseTo(1.85);
  });

  it("barril pedido en litros con precio por barril → no aprende el descuento como volumen", () => {
    expect(
      convertReceivedToOrderUnit({
        ...base,
        orderUnit: "litro",
        receivedQuantity: 4,
        receivedUnit: "ud",
        receivedUnitPrice: 57.4,
        expectedPrice: 135.22,
        unitSize: 30,
      }),
    ).toBeNull();
  });

  it("ratio de precios implausible → null (comportamiento histórico)", () => {
    const r = convertReceivedToOrderUnit({
      ...base,
      orderUnit: "ud",
      receivedQuantity: 7.4,
      receivedUnit: "kg",
      expectedPrice: 500, // 100 kg/ud: no es fiable
    });
    expect(r).toBeNull();
  });

  it("pedido kg + albarán ud (inverso) con peso aprendido", () => {
    const r = convertReceivedToOrderUnit({
      ...base,
      orderUnit: "kilo",
      receivedQuantity: 20,
      receivedUnit: "ud",
      receivedUnitPrice: 1.85,
      avgUnitWeight: 0.37,
    })!;
    expect(r.quantity).toBeCloseTo(7.4);
    expect(r.price).toBeCloseTo(5); // 1,85 €/ud ÷ 0,37 kg/ud
    expect(r.crossCategory).toBe(true);
  });

  it("unidad de albarán irreconocible → null", () => {
    const r = convertReceivedToOrderUnit({
      ...base,
      orderUnit: "ud",
      receivedQuantity: 20,
      receivedUnit: "Caja 6und",
    });
    expect(r).toBeNull();
  });

  it("unidad de pedido caja + albarán kg con peso → baja a formatos", () => {
    const r = convertReceivedToOrderUnit({
      ...base,
      orderUnit: "Caja 10x1ud",
      receivedQuantity: 74,
      receivedUnit: "kg",
      unitsPerFormat: 10,
      avgUnitWeight: 0.37,
    })!;
    // 74 kg ÷ 0,37 = 200 ud ÷ 10 ud/caja = 20 cajas
    expect(r.quantity).toBeCloseTo(20);
    expect(r.price).toBeCloseTo(18.5); // 5 €/kg × 0,37 × 10
  });

  it("pedido en caja + albarán en ud → null aunque haya peso medio (lo decide el precio)", () => {
    const r = convertReceivedToOrderUnit({
      ...base,
      orderUnit: "Caja",
      receivedQuantity: 2,
      receivedUnit: "ud",
      unitsPerFormat: 24,
      avgUnitWeight: 0.26,
    });
    expect(r).toBeNull();
  });

  it("peso↔volumen no convertible → null", () => {
    const r = convertReceivedToOrderUnit({
      ...base,
      orderUnit: "kg",
      receivedQuantity: 2,
      receivedUnit: "l",
      avgUnitWeight: 0.37,
    });
    expect(r).toBeNull();
  });
});

describe("deriveWeightPerUnit", () => {
  it("€/ud ÷ €/kg = kg/ud dentro del rango plausible", () => {
    expect(deriveWeightPerUnit(1.85, 5)).toBeCloseTo(0.37);
  });

  it("fuera de rango o sin precios → null", () => {
    expect(deriveWeightPerUnit(null, 5)).toBeNull();
    expect(deriveWeightPerUnit(1.85, 0)).toBeNull();
    expect(deriveWeightPerUnit(500, 5)).toBeNull();
    expect(deriveWeightPerUnit(0.001, 5)).toBeNull();
  });
});

describe("isBilledPerFormat", () => {
  const pan = {
    pendingQuantity: 2,
    expectedPrice: 18.04 as number | null,
    unitsPerFormat: 24,
  };

  it("cantidad igual a las cajas pedidas → factura por caja", () => {
    // Pan C/24U: el papel dice "2" a 18,04 € neto.
    expect(
      isBilledPerFormat({
        ...pan,
        receivedQuantity: 2,
        receivedUnitPrice: 18.04,
      }),
    ).toBe(true);
  });

  it("cantidad en uds sueltas → factura por ud", () => {
    expect(
      isBilledPerFormat({
        ...pan,
        receivedQuantity: 48,
        receivedUnitPrice: 0.75,
      }),
    ).toBe(false);
  });

  it("la cantidad manda sobre un precio esperado guardado por ud", () => {
    // Salmón 15×180 g: 1 caja pedida a 3,55 € (precio por ud en la ficha);
    // el papel dice 15 ud a 3,55 €. Por precio parecería caja; son uds.
    expect(
      isBilledPerFormat({
        receivedQuantity: 15,
        pendingQuantity: 1,
        receivedUnitPrice: 3.55,
        expectedPrice: 3.55,
        unitsPerFormat: 15,
      }),
    ).toBe(false);
  });

  it("empate por cantidad → desempata el precio", () => {
    // 4 cajas de 4 pedidas, llegan "4": 4 cajas o 1 caja quedan a la misma
    // distancia de lo pendiente (2); el precio por caja decide.
    expect(
      isBilledPerFormat({
        receivedQuantity: 4,
        pendingQuantity: 2,
        receivedUnitPrice: 10,
        expectedPrice: 10,
        unitsPerFormat: 4,
      }),
    ).toBe(true);
  });

  it("sin formato o sin pistas → suposición histórica (uds)", () => {
    expect(
      isBilledPerFormat({
        ...pan,
        unitsPerFormat: 1,
        receivedQuantity: 2,
        receivedUnitPrice: 18.04,
      }),
    ).toBe(false);
    expect(
      isBilledPerFormat({
        receivedQuantity: 2,
        pendingQuantity: 0,
        receivedUnitPrice: 18.04,
        expectedPrice: null,
        unitsPerFormat: 24,
      }),
    ).toBe(false);
  });
});
