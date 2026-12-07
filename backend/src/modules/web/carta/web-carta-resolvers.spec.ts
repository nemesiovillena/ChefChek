import {
  priceDiffersFromPos,
  publishablePrices,
  resolveAllergens,
  resolvePrice,
} from "./web-carta-resolvers";

const pos = (
  mesas: number | undefined,
  extra: Partial<{
    byWeight: boolean;
    hidden: boolean;
    inCatalog: boolean;
  }> = {},
) => ({
  prices: mesas === undefined ? {} : { mesas, terraza: (mesas ?? 0) + 0.1 },
  byWeight: false,
  hidden: false,
  inCatalog: true,
  ...extra,
});

describe("resolvePrice", () => {
  it("sin precio en ChefChek sale el de mesas del TPV, y cambia cuando cambia el TPV", () => {
    expect(resolvePrice(null, pos(12.5))).toMatchObject({
      amount: 12.5,
      source: "tpv",
    });
    expect(resolvePrice(null, pos(13))).toMatchObject({
      amount: 13,
      source: "tpv",
    });
  });

  it("el precio escrito en ChefChek manda y se avisa si no coincide con el TPV", () => {
    const p = resolvePrice(14, pos(12.5));
    expect(p).toMatchObject({
      amount: 14,
      source: "chefchek",
      posAmount: 12.5,
    });
    expect(priceDiffersFromPos(p)).toBe(true);
    expect(priceDiffersFromPos(resolvePrice(12.5, pos(12.5)))).toBe(false);
  });

  it("un precio 0 del TPV (platos de menú, precio libre) es «sin precio»", () => {
    expect(resolvePrice(null, pos(0))).toMatchObject({
      amount: null,
      source: null,
    });
  });

  it("sin TPV vale el de ChefChek; sin ninguno, sin precio", () => {
    expect(resolvePrice(9, null)).toMatchObject({
      amount: 9,
      source: "chefchek",
      available: true,
    });
    expect(resolvePrice(null, null)).toMatchObject({
      amount: null,
      source: null,
    });
  });

  it("marca el precio por kilo y la baja u ocultación del TPV", () => {
    expect(resolvePrice(null, pos(200, { byWeight: true })).byWeight).toBe(
      true,
    );
    expect(resolvePrice(null, pos(10, { inCatalog: false })).available).toBe(
      false,
    );
    expect(resolvePrice(10, pos(10, { hidden: true })).available).toBe(false);
  });
});

describe("publishablePrices", () => {
  const line = (available: boolean) => ({
    resolved: { ...resolvePrice(1, null), available },
  });

  it("quita los precios de productos de baja y oculta el plato si no queda ninguno", () => {
    expect(publishablePrices([line(true), line(false)])).toHaveLength(1);
    expect(publishablePrices([line(false)])).toBeNull();
  });

  it("un plato sin precios se publica sin precio", () => {
    expect(publishablePrices([])).toEqual([]);
  });
});

describe("resolveAllergens", () => {
  const base = {
    recipeAllergens: null,
    posAllergens: null,
    manualAllergens: [] as number[],
    allergensReviewed: false,
  };

  it("la receta del plato manda sobre todo lo demás", () => {
    expect(
      resolveAllergens({
        ...base,
        recipeAllergens: [7, 1, 7],
        posAllergens: [3],
        manualAllergens: [4],
      }),
    ).toEqual({
      ids: [1, 7],
      source: "receta",
      known: true,
    });
  });

  it("sin receta, la del plato del TPV; sin ninguna, los marcados a mano", () => {
    expect(resolveAllergens({ ...base, posAllergens: [3] })).toMatchObject({
      ids: [3],
      source: "tpv",
    });
    expect(resolveAllergens({ ...base, manualAllergens: [4] })).toMatchObject({
      ids: [4],
      source: "manual",
      known: true,
    });
  });

  it("distingue «sin alérgenos» revisado de «sin revisar»", () => {
    expect(resolveAllergens({ ...base, allergensReviewed: true })).toEqual({
      ids: [],
      source: "manual",
      known: true,
    });
    expect(resolveAllergens(base)).toEqual({
      ids: [],
      source: null,
      known: false,
    });
  });
});
