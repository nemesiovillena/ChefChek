import { agreedFieldsAfterFormatEdit } from "./agreed-price.util";

const offer = (over = {}) => ({
  agreedPrice: 13.2667,
  agreedKeptAtPrice: null,
  purchasePrice: 9.95,
  unitSize: 0.75,
  referenceUnit: "litro",
  ...over,
});

describe("agreedFieldsAfterFormatEdit", () => {
  it("de litros a botellas: el pactado pasa a ser por botella", () => {
    expect(
      agreedFieldsAfterFormatEdit(offer(), {
        purchasePrice: 9.95,
        unitSize: 1,
        referenceUnit: "unidad",
      }),
    ).toEqual({ agreedPrice: 9.95 });
  });

  it("corrige una caja apuntada como 1 unidad", () => {
    expect(
      agreedFieldsAfterFormatEdit(
        offer({
          agreedPrice: 34.08,
          agreedKeptAtPrice: 24,
          purchasePrice: 34.08,
          unitSize: 1,
          referenceUnit: "unidad",
        }),
        { purchasePrice: 34.08, unitSize: 24, referenceUnit: "ud" },
      ),
    ).toEqual({ agreedPrice: 1.42, agreedKeptAtPrice: 1 });
  });

  it("otra caja con otro precio: el pactado por kilo sigue valiendo", () => {
    expect(
      agreedFieldsAfterFormatEdit(
        offer({
          agreedPrice: 2,
          purchasePrice: 12,
          unitSize: 6,
          referenceUnit: "kg",
        }),
        { purchasePrice: 24, unitSize: 12, referenceUnit: "kilo" },
      ),
    ).toEqual({});
  });

  it("sin pacto o sin cambio de contenido no toca nada", () => {
    const after = { purchasePrice: 9.95, unitSize: 1, referenceUnit: "unidad" };
    expect(
      agreedFieldsAfterFormatEdit(offer({ agreedPrice: null }), after),
    ).toEqual({});
    expect(agreedFieldsAfterFormatEdit(offer({ unitSize: 1 }), after)).toEqual(
      {},
    );
  });
});
