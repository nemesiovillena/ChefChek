import { WebDishCategory } from "@prisma/client";
import { toPublicCarta } from "./web-carta-public";
import { DishView } from "./web-carta-query.service";
import { resolvePrice } from "./web-carta-resolvers";

const cat = (
  id: string,
  extra: Partial<WebDishCategory> = {},
): WebDishCategory => ({
  id,
  tenantId: "t",
  parentId: null,
  name: id,
  order: 0,
  visible: true,
  translations: {},
  createdAt: new Date(),
  updatedAt: new Date(),
  ...extra,
});

const dish = (
  id: string,
  categoryId: string,
  extra: Partial<DishView> = {},
): DishView => ({
  id,
  categoryId,
  name: id,
  description: null,
  photoUrl: null,
  visible: true,
  order: 0,
  recipeId: null,
  manualAllergens: [],
  allergensReviewed: false,
  translations: {},
  allergens: { ids: [], source: null, known: false },
  prices: [],
  published: true,
  ...extra,
});

const price = (amount: number, available = true) => ({
  id: "p",
  label: null,
  manualPrice: null,
  posProduct: {
    id: "pos-1",
    code: "00679",
    name: "QUISQUILLA",
    family: "MARISCO",
  },
  resolved: { ...resolvePrice(amount, null), available },
  differsFromPos: false,
});

describe("toPublicCarta", () => {
  it("solo publica platos visibles con precio disponible y categorías visibles con contenido", () => {
    const carta = toPublicCarta(
      [cat("Entrantes"), cat("Oculta", { visible: false }), cat("Vacía")],
      [
        dish("Croquetas", "Entrantes", { prices: [price(9)] }),
        dish("Borrador", "Entrantes", { visible: false }),
        dish("De baja", "Entrantes", { prices: [price(5, false)] }),
        dish("En oculta", "Oculta"),
      ],
    );
    expect(carta.map((c) => c.name)).toEqual(["Entrantes"]);
    expect(carta[0].dishes.map((d) => d.name)).toEqual(["Croquetas"]);
  });

  it("ordena los platos de cada categoría alfabéticamente, sin importar el orden manual", () => {
    const carta = toPublicCarta(
      [cat("Postres")],
      [
        dish("Tarta", "Postres", { order: 0, prices: [price(5)] }),
        dish("Ärbol", "Postres", { order: 1, prices: [price(4)] }),
        dish("Flan", "Postres", { order: 2, prices: [price(3)] }),
      ],
    );
    expect(carta[0].dishes.map((d) => d.name)).toEqual([
      "Ärbol",
      "Flan",
      "Tarta",
    ]);
  });

  it("agrupa subcategorías dentro de su categoría", () => {
    const carta = toPublicCarta(
      [cat("Vinos"), cat("Tintos", { parentId: "Vinos" })],
      [dish("Rioja", "Tintos")],
    );
    expect(carta[0].subcategories[0].dishes[0].name).toBe("Rioja");
  });

  it("no expone ids, códigos del TPV ni alérgenos sin revisar", () => {
    const [c] = toPublicCarta(
      [cat("Entrantes")],
      [dish("Croquetas", "Entrantes", { prices: [price(9)] })],
    );
    const json = JSON.stringify(c);
    expect(json).not.toMatch(/"id"|00679|QUISQUILLA|posProduct|cost|margin/i);
    expect(c.dishes[0].allergens).toBeNull();
    expect(c.dishes[0].prices).toEqual([
      { label: null, amount: 9, byWeight: false },
    ]);
  });
});
