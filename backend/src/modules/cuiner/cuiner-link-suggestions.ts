import {
  levenshteinDistance,
  normalizeProductDescription,
} from "../../common/utils/string-similarity";
import { getUnitMeta } from "../../common/utils/product-costing.util";
import { measureToReferenceQuantity } from "./cuiner-recipe-consumption";

/**
 * Propone con qué receta o artículo enlazar cada plato del TPV sin enlazar.
 * Funciones puras; el servicio carga los datos. «clear» se puede aceptar en
 * bloque, así que ante cualquier duda el plato va a «doubt» con su motivo.
 */

export interface LinkDish {
  tipo: string;
  producto: string;
  nombre: string;
  familia: string | null;
  sold: number;
}

export interface LinkRecipe {
  id: string;
  name: string;
}

export interface LinkProduct {
  id: string;
  name: string;
  referenceUnit: string;
  avgUnitWeight: number | null;
  categoryName: string | null;
}

export interface LinkMeasure {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  keywords: string[];
}

/** Plato ya enlazado: enseña a los que se llaman igual o son de su marca. */
export interface LinkedDish {
  nombre: string;
  recipeId: string | null;
  productId: string | null;
  servingMeasureId: string | null;
  noStock: boolean;
}

export type LinkTarget =
  | { kind: "recipe"; id: string; name: string }
  | {
      kind: "product";
      id: string;
      name: string;
      referenceUnit: string;
      avgUnitWeight: number | null;
      servingMeasure: Omit<LinkMeasure, "keywords"> | null;
    }
  | { kind: "none" };

export interface LinkSuggestion extends LinkDish {
  group: "clear" | "doubt" | "none";
  target: LinkTarget | null;
  /** Por qué hay que mirarlo antes de aceptar. */
  reason: string | null;
  /** Falta decir cuánto sale: aceptarlo tal cual descontaría 1 kilo o 1 litro. */
  needsMeasure: boolean;
}

export interface LinkCatalog {
  recipes: LinkRecipe[];
  products: LinkProduct[];
  measures: LinkMeasure[];
  linked: LinkedDish[];
}

type Proposal = Pick<
  LinkSuggestion,
  "group" | "target" | "reason" | "needsMeasure"
>;

const DRINK_FAMILY =
  /\b(bebidas?|vinos?|cavas?|cervezas?|refrescos|licores|aguas?|cafes?)\b/;
const WINE =
  /\b(vinos?|cavas?|champagne|verdejo|rioja|ribera|albarino|godello|tinto|blanco|rosado|crianza|reserva|moscatel)\b/;
const STOPWORDS = new Set(
  "de del la el los las con sin y a al en para por cl ml gr kg ud cerveza".split(
    " ",
  ),
);
/** Pan y formato pequeño: un montadito de jamón no gasta la ración de jamón. */
const SANDWICH = /\b(mont|montadito|mini|boc|bocata|bocadillo|pan cristal)\b/;
/** Tamaño de la ración: tiene que coincidir, pero no dice qué plato es. */
const SIZES = new Set(["racion", "doble", "media", "tapa", "unidad"]);
/** Receta que sale para muchas ventas: «Salsa verde 1,5 l», «Tiramisú 8 raciones». */
const BATCH = /\d\s*(kg|l|litros?|raciones|botes?)\b/i;
/** Notas de cocina o de sala: avisan de cómo servir, no gastan nada. */
const SERVICE_NOTE =
  /^sin |\baparte$|^(poco|muy) hecho$|^al punto$|^punto |^trinchado$|^con hielo$|^(corto|largo|en vaso)$|^celiaco |^a la (plancha|parrilla)$|^al horno$/;

const wordsOf = (text: string) =>
  normalizeProductDescription(text)
    // «J.B» y «J & B» son la misma marca.
    .replace(/\b([a-z]) ([a-z])\b/g, "$1$2")
    .split(" ")
    .filter((w) => w.length >= 2 && !/\d/.test(w) && !STOPWORDS.has(w));

const singular = (word: string) =>
  word.length > 4 ? word.replace(/(?<=[^aeiou])es$|s$/, "") : word;

/** Igual salvo plural o una errata en palabras largas. */
function sameWord(a: string, b: string): boolean {
  const [x, y] = [singular(a), singular(b)];
  return (
    x === y ||
    (Math.min(x.length, y.length) >= 7 && levenshteinDistance(x, y) <= 1)
  );
}

/** Palabras de `wanted` que están en `name`; «coca cola» casa con «cocacola». */
function hitsIn(wanted: string[], name: string[]): number {
  const has = (word: string) => name.some((n) => sameWord(word, n));
  return wanted.filter(
    (word, i) =>
      has(word) ||
      (i > 0 && has(wanted[i - 1] + word)) ||
      (i < wanted.length - 1 && has(word + wanted[i + 1])) ||
      name.some((n, j) => j > 0 && sameWord(word, name[j - 1] + n)),
  ).length;
}

/** 0,0 y normal son artículos distintos aunque compartan marca. */
const isAlcoholFree = (name: string) =>
  /\b0[.,]?0\b|\bsin\b(?!\s+(gluten|filtrar))/i.test(name);
const isGlutenFree = (name: string) => /sin gluten/i.test(name);
const isZeroSugar = (name: string) => /\bzero?\b/i.test(name);
/** Color del vino, también en abreviatura («BL», «Tl»); null si no lo dice. */
function wineColour(text: string): string | null {
  const name = ` ${normalizeProductDescription(text)} `;
  if (/ (blanco|blanc|bl) /.test(name)) {
    return "blanco";
  }
  if (/ (tinto|tl) /.test(name)) {
    return "tinto";
  }
  return / (rosado|rose) /.test(name) ? "rosado" : null;
}
const sameColour = (dish: LinkDish, product: LinkProduct) => {
  const wanted = wineColour(dish.nombre) ?? wineColour(dish.familia ?? "");
  const colour = wineColour(product.name);
  return !wanted || !colour || wanted === colour;
};
const sameVariant = (a: string, b: string) =>
  [isAlcoholFree, isGlutenFree, isZeroSugar].every((is) => is(a) === is(b));

/** Mayúsculas sin tildes; conserva la Ñ (CAÑA no es CANA). */
const fold = (text: string) =>
  ` ${text
    .toUpperCase()
    .replace(/Ñ/g, "\u0001")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u0001/g, "Ñ")
    .replace(/[^A-ZÑ0-9]+/g, " ")
    .trim()} `;

/** Palabra de medida más larga del texto y las medidas que la tienen. */
function measuresNamed(text: string, measures: LinkMeasure[]) {
  const folded = fold(text);
  let best: { keyword: string; measures: LinkMeasure[] } | null = null;
  for (const measure of measures) {
    for (const raw of measure.keywords) {
      const keyword = fold(raw);
      if (!keyword.trim() || !folded.includes(keyword)) {
        continue;
      }
      if (!best || keyword.length > best.keyword.length) {
        best = { keyword, measures: [measure] };
      } else if (
        keyword.length === best.keyword.length &&
        !best.measures.includes(measure)
      ) {
        best.measures.push(measure);
      }
    }
  }
  return best;
}

/**
 * Medida del plato: la que dice su nombre o, si no dice ninguna, su familia
 * («VINOS-COPA VINOS»). COPA vale para vino y licor: decide el artículo.
 */
function measureFor(
  dish: LinkDish,
  product: LinkProduct,
  measures: LinkMeasure[],
): LinkMeasure | null {
  // Solo la subfamilia: «REFRESCOS COMBINADOS» son refrescos, no copas.
  const family = (dish.familia ?? "")
    .split("-")
    .slice(1)
    .join(" ")
    .replace(/([A-ZÑ]{3,}[AO])S\b/g, "$1");
  const named =
    measuresNamed(dish.nombre, measures) ?? measuresNamed(family, measures);
  if (!named) {
    return null;
  }
  if (named.measures.length === 1) {
    return named.measures[0];
  }
  const wine = WINE.test(
    normalizeProductDescription(
      `${product.name} ${product.categoryName ?? ""} ${dish.nombre} ${family}`,
    ),
  );
  return (
    named.measures.find((m) => /vino/i.test(m.name) === wine) ??
    named.measures[0]
  );
}

/** Nombre del plato sin las palabras de medida: «HERBERO PIEDRA» → «HERBERO». */
function withoutMeasure(nombre: string, measures: LinkMeasure[]): string {
  return measures
    .flatMap((m) => m.keywords.map(fold))
    .filter((k) => k.trim())
    .sort((a, b) => b.length - a.length)
    .reduce((text, k) => text.split(k).join(" "), fold(nombre))
    .trim();
}

const brandWords = (nombre: string, measures: LinkMeasure[]) =>
  wordsOf(withoutMeasure(nombre, measures));

const NOTHING: Proposal = {
  group: "none",
  target: null,
  reason: null,
  needsMeasure: false,
};

function proposeProduct(
  dish: LinkDish,
  product: LinkProduct,
  measures: LinkMeasure[],
  doubt: string | null,
): Proposal {
  const measure = measureFor(dish, product, measures);
  const fits =
    !!measure && measureToReferenceQuantity(measure, product) !== null;
  const target: LinkTarget = {
    kind: "product",
    id: product.id,
    name: product.name,
    referenceUnit: product.referenceUnit,
    avgUnitWeight: product.avgUnitWeight,
    servingMeasure: fits
      ? {
          id: measure.id,
          name: measure.name,
          quantity: measure.quantity,
          unit: measure.unit,
        }
      : null,
  };
  const byUnits = getUnitMeta(product.referenceUnit)?.category === "unidad";
  const family = normalizeProductDescription(dish.familia ?? "");
  const litres = product.avgUnitWeight ?? 0;
  // Un licor nunca sale por botellas: sin medida gastaría una entera por copa.
  const spiritWithoutMeasure =
    !measure && byUnits && litres >= 0.5 && /alcohol|licor/.test(family);
  const served =
    fits && byUnits ? measureToReferenceQuantity(measure, product) : null;
  let reason = doubt;
  if (!fits && !byUnits) {
    reason = `Se cuenta en ${product.referenceUnit || "una unidad sin definir"}: elige cuánto sale en cada venta.`;
  } else if (!fits && measure) {
    reason = `Se vende por ${measure.name.toLowerCase()}, pero en la ficha del artículo no pone cuántos litros lleva cada unidad.`;
  }
  if (spiritWithoutMeasure) {
    reason = "El nombre no dice cuánto se sirve: elige la medida.";
  } else if (served !== null && served > 0.5) {
    reason = `Cada unidad lleva ${(litres * 100).toLocaleString("es-ES")} cl. ¿Sale entera o por copas?`;
  } else if (byUnits && !measure && /^cafe/.test(family)) {
    reason =
      "Comprueba que la ficha del artículo cuente sobres sueltos y no la caja entera.";
  }
  return {
    group: reason ? "doubt" : "clear",
    target,
    reason,
    needsMeasure: spiritWithoutMeasure || (!fits && (!byUnits || !!measure)),
  };
}

/** Enlace copiado de un plato ya enlazado que se llama igual. */
function fromSameName(dish: LinkDish, catalog: LinkCatalog): Proposal | null {
  const name = normalizeProductDescription(dish.nombre);
  const twins = catalog.linked.filter(
    (l) => normalizeProductDescription(l.nombre) === name,
  );
  const twin = twins[0];
  const agree = twins.every(
    (t) =>
      t.recipeId === twin.recipeId &&
      t.productId === twin.productId &&
      t.servingMeasureId === twin.servingMeasureId,
  );
  if (!twin || !agree) {
    return null;
  }
  const clear = { group: "clear" as const, reason: null, needsMeasure: false };
  if (twin.noStock) {
    return { ...clear, target: { kind: "none" } };
  }
  const recipe = catalog.recipes.find((r) => r.id === twin.recipeId);
  if (recipe) {
    return { ...clear, target: { kind: "recipe", ...recipe } };
  }
  const product = catalog.products.find((p) => p.id === twin.productId);
  if (!product) {
    return null;
  }
  const { keywords: _keywords, ...measure } = catalog.measures.find(
    (m) => m.id === twin.servingMeasureId,
  ) ?? { keywords: [], id: "" };
  return {
    ...clear,
    target: {
      kind: "product",
      id: product.id,
      name: product.name,
      referenceUnit: product.referenceUnit,
      avgUnitWeight: product.avgUnitWeight,
      servingMeasure: measure.id
        ? (measure as Omit<LinkMeasure, "keywords">)
        : null,
    },
  };
}

/** Artículo de otro plato de la misma marca: HERBERO CHUPITO enseña HERBERO PIEDRA. */
function fromSameBrand(dish: LinkDish, catalog: LinkCatalog): Proposal | null {
  const key = brandWords(dish.nombre, catalog.measures).join(" ");
  if (!key) {
    return null;
  }
  const ids = new Set(
    catalog.linked
      .filter(
        (l) =>
          l.productId &&
          sameVariant(l.nombre, dish.nombre) &&
          brandWords(l.nombre, catalog.measures).join(" ") === key,
      )
      .map((l) => l.productId),
  );
  const product = catalog.products.find((p) => ids.has(p.id));
  return product && ids.size === 1
    ? proposeProduct(dish, product, catalog.measures, null)
    : null;
}

/**
 * «CAÑA DOBLE» o «JARRA CERVEZA» no dicen marca: salen del mismo barril que
 * otro plato sin marca ya enlazado y servido en la misma unidad.
 */
function fromSameTap(dish: LinkDish, catalog: LinkCatalog): Proposal | null {
  const { measures } = catalog;
  const unitOf = (nombre: string) =>
    measuresNamed(nombre, measures)?.measures[0].unit;
  const unit = unitOf(dish.nombre);
  if (!unit) {
    return null;
  }
  // Aquí cuentan también cifras e iniciales: «1866 COPA» sí dice la marca.
  const brandOf = (nombre: string) =>
    normalizeProductDescription(withoutMeasure(nombre, measures))
      .split(" ")
      .filter((w) => w && !STOPWORDS.has(w));
  const rest = brandOf(dish.nombre);
  const isCoffee = /^cafe/.test(
    normalizeProductDescription(dish.familia ?? ""),
  );
  if (rest.length > 0 && !isCoffee) {
    return null;
  }
  const ids = new Set(
    catalog.linked
      .filter(
        (l) =>
          l.productId &&
          unitOf(l.nombre) === unit &&
          brandOf(l.nombre).length === 0,
      )
      .map((l) => l.productId),
  );
  const product = catalog.products.find((p) => ids.has(p.id));
  return product && ids.size === 1
    ? proposeProduct(
        dish,
        product,
        measures,
        rest.length > 0
          ? "Solo descontaría el café. Para lo demás hace falta una receta."
          : null,
      )
    : null;
}

interface Match<T> {
  item: T;
  hits: number;
  extra: number;
}

/** Los que más palabras del plato contienen y, a igualdad, menos añaden. */
function bestMatches<T extends { name: string }>(
  words: string[],
  items: T[],
): Match<T>[] {
  const matches = items
    .map((item) => {
      const name = wordsOf(item.name);
      const hits = hitsIn(words, name);
      return { item, hits, extra: name.length - hits };
    })
    .filter((m) => m.hits > 0)
    .sort(
      (a, b) =>
        b.hits - a.hits ||
        a.extra - b.extra ||
        a.item.name.localeCompare(b.item.name, "es"),
    );
  return matches.filter((m) => m.hits === matches[0].hits);
}

/** Con una palabra de más se propone para mirar; con dos o más es otro plato. */
const isPartial = (words: string[], hits: number) =>
  hits >= 2 && hits === words.length - 1;

function fromProducts(dish: LinkDish, catalog: LinkCatalog): Proposal | null {
  const words = brandWords(dish.nombre, catalog.measures);
  const options = bestMatches(
    words,
    catalog.products.filter(
      (p) =>
        sameVariant(p.name, dish.nombre) &&
        sameColour(dish, p) &&
        // Una bebida no sale de un artículo que se pesa, salvo el café.
        (!isDrinkFamily(dish.familia) ||
          /^cafe/i.test(dish.familia ?? "") ||
          getUnitMeta(p.referenceUnit)?.category !== "peso"),
    ),
  );
  const best = options[0];
  const complete = !!best && best.hits === words.length;
  if (!best || !(complete || isPartial(words, best.hits))) {
    return null;
  }
  const proposalFor = (product: LinkProduct, doubt: string | null) =>
    proposeProduct(dish, product, catalog.measures, doubt);
  // «EL AGUILA DORADA» sin medida es el botellín, no el barril.
  const ready = options.filter((o) => !proposalFor(o.item, null).needsMeasure);
  const rivals = ready.length > 0 ? ready : options;
  const doubt = !complete
    ? "El nombre no coincide del todo. Comprueba que es este artículo."
    : rivals.length > 1
      ? `Hay ${rivals.length} artículos parecidos. Comprueba que es este.`
      : null;
  return proposalFor(rivals[0].item, doubt);
}

function fromRecipes(dish: LinkDish, catalog: LinkCatalog): Proposal | null {
  const all = wordsOf(dish.nombre);
  const words = all.filter((w) => !SIZES.has(w));
  const sizes = all.filter((w) => SIZES.has(w));
  const core = (name: string) => wordsOf(name).filter((w) => !SIZES.has(w));
  // El plato da nombre a la receta: «HUEVO FRITO» no es el jamón que lo lleva.
  const options = bestMatches(
    words,
    catalog.recipes.filter((r) => hitsIn(core(r.name).slice(0, 1), words) > 0),
  );
  const sized = options.filter(
    (o) => hitsIn(sizes, wordsOf(o.item.name)) === sizes.length,
  );
  const best = sized[0] ?? options[0];
  const complete = !!best && best.hits === words.length;
  if (!best || !(complete || isPartial(words, best.hits))) {
    return null;
  }
  const proposal = (reason: string | null): Proposal => ({
    group: reason ? "doubt" : "clear",
    target: { kind: "recipe", id: best.item.id, name: best.item.name },
    reason,
    needsMeasure: false,
  });
  if (!complete) {
    return proposal(
      "El nombre no coincide del todo. Comprueba que es esta receta.",
    );
  }
  if (BATCH.test(best.item.name)) {
    return proposal(
      "Esta receta sale para varias ventas. Comprueba que una venta gasta una ración.",
    );
  }
  const name = core(best.item.name);
  const equal = name.length === words.length;
  const starts =
    words.length > 1 &&
    hitsIn(name.slice(0, words.length), words) === words.length;
  const rivals = sizes.length > 0 ? sized : options;
  if (sizes.length > 0 && sized.length === 0) {
    return proposal("No hay receta de ese tamaño. Comprueba que sirve esta.");
  }
  if (rivals.length > 1) {
    return proposal(
      `Hay ${rivals.length} recetas parecidas. Comprueba que es esta.`,
    );
  }
  return proposal(
    equal || starts
      ? null
      : "El nombre no coincide del todo. Comprueba que es esta receta.",
  );
}

const isDrinkFamily = (familia: string | null) =>
  DRINK_FAMILY.test(
    normalizeProductDescription((familia ?? "").replace(/-/g, " ")),
  );

export function suggestLink(
  dish: LinkDish,
  catalog: LinkCatalog,
): LinkSuggestion {
  const name = normalizeProductDescription(dish.nombre);
  const isDrink = isDrinkFamily(dish.familia);
  const propose = (): Proposal => {
    const twin = fromSameName(dish, catalog);
    if (twin) {
      return twin;
    }
    if (dish.tipo === "I" && SERVICE_NOTE.test(name)) {
      return {
        group: "clear",
        target: { kind: "none" },
        reason: null,
        needsMeasure: false,
      };
    }
    // Un menú se cobra entero; lo que gasta son sus platos.
    if (dish.tipo === "M" || SANDWICH.test(name)) {
      return NOTHING;
    }
    if (isDrink) {
      return (
        fromSameBrand(dish, catalog) ??
        fromSameTap(dish, catalog) ??
        fromProducts(dish, catalog) ??
        NOTHING
      );
    }
    const recipe = fromRecipes(dish, catalog);
    if (recipe) {
      return recipe;
    }
    const product = fromProducts(dish, catalog);
    return product
      ? {
          ...product,
          group: "doubt",
          reason:
            product.reason ??
            "Es un artículo de compra: cada venta descontaría 1 unidad entera.",
        }
      : NOTHING;
  };
  return { ...dish, ...propose() };
}
