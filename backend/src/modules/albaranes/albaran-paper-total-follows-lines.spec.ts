import {
  headerFromLines,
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
