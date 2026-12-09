import {
  headerFromLines,
  multiPhotoTotalsFromLines,
  paperTotalFollowsLines,
} from "./albaran-paper-total-follows-lines";

// Trufas Alonso 14149: la IA leyó 723,30 por 223,30, dedujo 1,315 kg y
// calculó el total con el 10 %: 795,63. El papel real era 0,406 kg.
const trufasOcr = {
  total_amount: 795.63,
  products: [
    { quantity: 1.315, unit_price: 550, vat_percent: 10, total_price: 723.3 },
  ],
};

describe("paperTotalFollowsLines", () => {
  it("sigue a las líneas si el total es la suma de las líneas leídas", () => {
    expect(
      paperTotalFollowsLines({
        total: 795.63,
        vatTotal: 0,
        ocrRawData: trufasOcr,
        // Ya corregida la cantidad, sin que el total se moviera.
        lines: [
          {
            quantity: 0.406,
            unitPrice: 550,
            vatPercent: 10,
            totalPrice: 723.3,
          },
        ],
      }),
    ).toBe("total");
  });

  it("no toca un total del papel que no sale de las líneas (dto. al pie)", () => {
    expect(
      paperTotalFollowsLines({
        total: 90,
        vatTotal: 0,
        ocrRawData: {
          total_amount: 90,
          products: [{ quantity: 10, unit_price: 10, vat_percent: 0 }],
        },
        lines: [{ quantity: 10, unitPrice: 10, vatPercent: 0 }],
      }),
    ).toBeNull();
  });

  it("papel que solo suma importes sin IVA: sigue como base", () => {
    expect(
      paperTotalFollowsLines({
        total: 100,
        vatTotal: 0,
        lines: [{ quantity: 10, unitPrice: 10, vatPercent: 4 }],
      }),
    ).toBe("base");
  });

  it("deja fuera abonos y albaranes sin total", () => {
    expect(
      paperTotalFollowsLines({
        total: 10,
        lines: [{ quantity: -1, unitPrice: 10, vatPercent: 0 }],
      }),
    ).toBeNull();
    expect(paperTotalFollowsLines({ total: 0, lines: [] })).toBeNull();
  });
});

describe("headerFromLines", () => {
  const lines = [
    { quantity: 0.406, unitPrice: 550, vatPercent: 10, totalPrice: 223.3 },
    { quantity: 1, unitPrice: 5, vatPercent: 10, lineStatus: "RECHAZADO" },
  ];

  it("con IVA", () => {
    expect(headerFromLines(lines, "total")).toEqual({
      grossAmount: 223.3,
      base: 223.3,
      vatTotal: 22.33,
      total: 245.63,
    });
  });

  it("solo base", () => {
    expect(headerFromLines(lines, "base")).toEqual({
      grossAmount: 223.3,
      base: 223.3,
      vatTotal: 0,
      total: 223.3,
    });
  });
});

describe("multiPhotoTotalsFromLines", () => {
  // Frutas Candela 13007: albarán impreso y una nota a mano del mismo pedido.
  // La nota no trae total y la IA puso la suma de sus dos líneas (17,95).
  const impreso = {
    total_amount: 20.8,
    products: [{ quantity: 10, unit_price: 2, vat_percent: 4 }],
  };
  const notaAMano = {
    total_amount: 17.95,
    products: [
      { quantity: 1, unit_price: 3.9, vat_percent: 4 },
      { quantity: 5, unit_price: 2.81, vat_percent: 4 },
    ],
  };

  it("suma las líneas de todas las fotos si ninguna trae un pie propio", () => {
    expect(multiPhotoTotalsFromLines([impreso, notaAMano])).toEqual({
      gross_amount: 37.95,
      tax_base: 37.95,
      vat_total: 1.52,
      total_amount: 39.47,
    });
  });

  it("cuenta igual una foto sin total", () => {
    expect(
      multiPhotoTotalsFromLines([impreso, { ...notaAMano, total_amount: null }])
        ?.total_amount,
    ).toBe(39.47);
  });

  it("deja mandar el pie de un albarán de varias hojas (Makro)", () => {
    expect(
      multiPhotoTotalsFromLines([
        { total_amount: 61.88, products: [{ quantity: 12, unit_price: 3.18 }] },
        {
          total_amount: 426.1,
          products: [{ quantity: 10.5, unit_price: 23.49 }],
        },
      ]),
    ).toBeNull();
  });

  it("no aplica con una sola foto", () => {
    expect(multiPhotoTotalsFromLines([impreso])).toBeNull();
  });
});
