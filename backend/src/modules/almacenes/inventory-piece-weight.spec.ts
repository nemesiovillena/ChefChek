import {
  pieceUnitOf,
  piecesToReference,
  suggestPieceWeight,
} from "./inventory-piece-weight";

const lomo = { referenceUnit: "kilo", wastePercentage: 15 };

describe("piecesToReference", () => {
  it("suma la merma en lo sucio: el stock va en kilos de compra", () => {
    expect(piecesToReference(36, 370, lomo, "RAW")).toBe(15.6706);
  });

  it("no suma la merma en lo limpio", () => {
    expect(piecesToReference(36, 370, lomo, "CLEAN")).toBe(13.32);
  });

  it("convierte a gramos y litros si esa es la unidad del artículo", () => {
    expect(piecesToReference(2, 50, { referenceUnit: "gr" }, "RAW")).toBe(100);
    expect(piecesToReference(4, 250, { referenceUnit: "litro" }, "RAW")).toBe(
      1,
    );
  });

  it("no vale para artículos por unidades", () => {
    expect(pieceUnitOf("unidad")).toBeNull();
    expect(
      piecesToReference(3, 100, { referenceUnit: "unidad" }, "RAW"),
    ).toBeNull();
  });
});

describe("suggestPieceWeight", () => {
  it("toma los gramos por ración de la receta", () => {
    expect(
      suggestPieceWeight(lomo, [{ quantity: 1.48, unit: "kg", portions: 4 }]),
    ).toBe(370);
  });

  it("no propone nada si las recetas usan pesos distintos", () => {
    expect(
      suggestPieceWeight({ ...lomo, avgUnitWeight: 6 }, [
        { quantity: 370, unit: "g", portions: 1 },
        { quantity: 200, unit: "g", portions: 1 },
      ]),
    ).toBeNull();
  });

  it("sin recetas usa el peso medio de la ficha, sin la merma", () => {
    expect(suggestPieceWeight({ ...lomo, avgUnitWeight: 0.4 }, [])).toBe(340);
    expect(suggestPieceWeight(lomo, [])).toBeNull();
  });
});
