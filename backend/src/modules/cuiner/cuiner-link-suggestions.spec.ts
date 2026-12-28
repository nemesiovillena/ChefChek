import {
  LinkCatalog,
  LinkDish,
  LinkedDish,
  suggestLink,
} from "./cuiner-link-suggestions";

const measure = (
  id: string,
  name: string,
  quantity: number,
  keywords: string[],
  unit = "cl",
) => ({ id, name, quantity, unit, keywords });

const product = (
  id: string,
  name: string,
  avgUnitWeight: number | null = null,
  referenceUnit = "unidad",
) => ({ id, name, referenceUnit, avgUnitWeight, categoryName: null });

const link = (nombre: string, to: Partial<LinkedDish>): LinkedDish => ({
  nombre,
  recipeId: null,
  productId: null,
  servingMeasureId: null,
  noStock: false,
  ...to,
});

const catalog = (extra: Partial<LinkCatalog> = {}): LinkCatalog => ({
  recipes: [],
  products: [],
  linked: [],
  measures: [
    measure("chupito", "Chupito", 4, ["CHUPITO"]),
    measure("piedra", "Piedra", 5, ["PIEDRA"]),
    measure("licor", "Copa licor", 5, ["COPA"]),
    measure("vino", "Copa vino", 15, ["COPA"]),
    measure("combi", "Combinado", 6, ["COMBI", "COMBINADO"]),
    measure("cana", "Caña", 20, ["CAÑA"]),
    measure("doble", "Caña doble", 40, ["CAÑA DOBLE"]),
    measure("cafe", "Café", 7, ["CAFE", "AMERICANO"], "g"),
  ],
  ...extra,
});

const dish = (
  nombre: string,
  familia: string | null = null,
  tipo = "P",
): LinkDish => ({ tipo, producto: "00001", nombre, familia, sold: 10 });

const nameOf = (s: ReturnType<typeof suggestLink>) =>
  s.target && s.target.kind !== "none" ? s.target.name : s.target?.kind;
const measureOf = (s: ReturnType<typeof suggestLink>) =>
  s.target?.kind === "product" ? s.target.servingMeasure?.id : undefined;

describe("suggestLink: bebidas", () => {
  const herbero = product("p1", "HERBERO DOBLON 25º 70cl", 0.7);

  it("propone la marca con la medida del nombre", () => {
    const s = suggestLink(
      dish("HERBERO CHUPITO", "BEBIDAS ALCOHOL-LICORES-CHUPITOS L"),
      catalog({ products: [herbero] }),
    );
    expect([s.group, nameOf(s), measureOf(s)]).toEqual([
      "clear",
      herbero.name,
      "chupito",
    ]);
  });

  it("la copa es de vino o de licor según el artículo", () => {
    const cat = catalog({
      products: [
        product("v", "Verdejo cyatho", 0.75),
        product("b", "Brandy terry", 1),
      ],
    });
    expect(
      measureOf(suggestLink(dish("CYATHO COPA", "VINOS-COPA VINOS"), cat)),
    ).toBe("vino");
    expect(
      measureOf(suggestLink(dish("TERRY COPA", "BEBIDAS ALCOHOL-BRANDY"), cat)),
    ).toBe("licor");
  });

  it("sin medida en el nombre usa la subfamilia, y la botella va entera", () => {
    const cat = catalog({ products: [product("t", "Tarima hill", 0.75)] });
    expect(
      measureOf(suggestLink(dish("TARIMA HILL", "VINOS-COPA VINOS"), cat)),
    ).toBe("vino");
    const bottle = suggestLink(dish("TARIMA HILL", "VINOS-VINO TINTO"), cat);
    expect([bottle.group, measureOf(bottle)]).toEqual(["clear", undefined]);
  });

  it("el refresco de un combinado sale entero", () => {
    const s = suggestLink(
      dish("SCHWEPPES TONICA", "REFRESCOS COMBINADOS", "I"),
      catalog({ products: [product("t", "Schweppes tonica 200", 0.2)] }),
    );
    expect([s.group, measureOf(s)]).toEqual(["clear", undefined]);
  });

  it("un licor sin medida nunca gasta la botella entera sin preguntar", () => {
    const s = suggestLink(
      dish("MARTINI BLANCO", "BEBIDAS ALCOHOL-VERMUT- FINOS"),
      catalog({ products: [product("m", "Martini blanco 1l", 1)] }),
    );
    expect([s.group, s.needsMeasure]).toEqual(["doubt", true]);
  });

  it("no confunde la 0,0 ni el sin gluten con la normal", () => {
    const cat = catalog({
      products: [
        product("n", "Cerveza mahou 5e", 0.33),
        product("c", "Cerveza mahou 0.0", 0.33),
        product("g", "Cerveza mahou sin gluten", 0.33),
      ],
    });
    const f = "CERVEZAS AGUAS";
    expect(nameOf(suggestLink(dish("MAHOU 1/3", f), cat))).toBe(
      "Cerveza mahou 5e",
    );
    expect(nameOf(suggestLink(dish("MAHOU 00", f), cat))).toBe(
      "Cerveza mahou 0.0",
    );
    expect(nameOf(suggestLink(dish("MAHOU SIN GLUTEN", f), cat))).toBe(
      "Cerveza mahou sin gluten",
    );
  });

  it("no propone el vino blanco para el tinto de la misma marca", () => {
    const s = suggestLink(
      dish("VINALOPO JOVEN", "VINOS-VINO TINTO"),
      catalog({ products: [product("b", "Vinalopó joven blanco", 0.75)] }),
    );
    expect(s.target).toBeNull();
  });

  it("la caña doble sale del barril de la caña; otra marca, no", () => {
    const cat = catalog({
      products: [product("k", "Barril 30L", null, "litro")],
      linked: [link("CAÑA", { productId: "k", servingMeasureId: "cana" })],
    });
    const s = suggestLink(dish("CAÑA DOBLE", "CERVEZAS AGUAS"), cat);
    expect([s.group, nameOf(s), measureOf(s)]).toEqual([
      "clear",
      "Barril 30L",
      "doble",
    ]);
    const other = dish("1866 COPA", "BEBIDAS ALCOHOL-BRANDY");
    expect(suggestLink(other, cat).target).toBeNull();
  });

  it("aprende de otro plato enlazado de la misma marca", () => {
    const s = suggestLink(
      dish("LIMONCHELLO PIEDRA", "BEBIDAS ALCOHOL-LICORES"),
      catalog({
        products: [product("vm", "VILLA MASSA", 0.7)],
        linked: [link("LIMONCHELLO CHUPITO", { productId: "vm" })],
      }),
    );
    expect([s.group, nameOf(s), measureOf(s)]).toEqual([
      "clear",
      "VILLA MASSA",
      "piedra",
    ]);
  });

  it("pregunta si una botella pequeña sale entera", () => {
    const s = suggestLink(
      dish("TINTO VERANO COPA", "VINOS-COPA VINOS"),
      catalog({ products: [product("tv", "Tinto verano", 0.275)] }),
    );
    expect(s.group).toBe("doubt");
    expect(s.reason).toContain("27,5 cl");
  });
});

describe("suggestLink: cocina", () => {
  it("propone la receta que empieza como el plato", () => {
    const s = suggestLink(
      dish("ALCACHOFAS CON FOIE"),
      catalog({
        recipes: [{ id: "r", name: "Alcachofas con foie y reducción de PX" }],
      }),
    );
    expect([s.group, s.target?.kind]).toEqual(["clear", "recipe"]);
  });

  it("no propone una receta que solo lleva el plato como guarnición", () => {
    const s = suggestLink(
      dish("HUEVO FRITO", null, "I"),
      catalog({ recipes: [{ id: "r", name: "Jamón con huevo frito" }] }),
    );
    expect(s.target).toBeNull();
  });

  it("respeta el tamaño de la ración", () => {
    const cat = catalog({
      recipes: [
        { id: "d", name: "Jamón ibérico de bellota (doble)" },
        { id: "r", name: "Jamón ibérico de bellota (ración)" },
      ],
    });
    const s = suggestLink(dish("RACION JAMON IBERICO", null, "I"), cat);
    expect([s.group, nameOf(s)]).toEqual([
      "clear",
      "Jamón ibérico de bellota (ración)",
    ]);
    expect(suggestLink(dish("JAMON IBERICO"), cat).group).toBe("doubt");
  });

  it("un montadito no gasta la ración", () => {
    const s = suggestLink(
      dish("JAMON IBERICO MONT", "MONTADITOS"),
      catalog({ recipes: [{ id: "r", name: "Jamón ibérico" }] }),
    );
    expect(s.target).toBeNull();
  });

  it("una elaboración para varias ventas se mira antes", () => {
    const s = suggestLink(
      dish("TOMATE FRITO"),
      catalog({ recipes: [{ id: "r", name: "Tomate frito 2kg" }] }),
    );
    expect(s.group).toBe("doubt");
  });

  it("un artículo que se pesa pide cuánto sale", () => {
    const s = suggestLink(
      dish("MELON"),
      catalog({ products: [product("m", "Melón", null, "kilo")] }),
    );
    expect([s.group, s.needsMeasure]).toEqual(["doubt", true]);
  });

  it("las notas de cocina no descuentan y el menú se deja sin propuesta", () => {
    expect(suggestLink(dish("SIN SALSA", null, "I"), catalog())).toMatchObject({
      group: "clear",
      target: { kind: "none" },
    });
    expect(suggestLink(dish("MENU DEL DIA", null, "M"), catalog()).group).toBe(
      "none",
    );
  });

  it("copia el enlace de otro plato con el mismo nombre", () => {
    const s = suggestLink(
      dish("LASAÑA", null, "I"),
      catalog({
        recipes: [{ id: "r", name: "Lasaña de verdura y carne" }],
        linked: [link("LASAÑA", { recipeId: "r" })],
      }),
    );
    expect([s.group, nameOf(s)]).toEqual([
      "clear",
      "Lasaña de verdura y carne",
    ]);
  });
});
