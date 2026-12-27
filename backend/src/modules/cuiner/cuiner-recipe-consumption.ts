import {
  getUnitMeta,
  getUnitToReferenceFactor,
  wasteYieldFactor,
} from "../../common/utils/product-costing.util";

/**
 * Consumo de stock que provoca vender platos: descompone recetas (con sus
 * sub-recetas) hasta artículos y lo expresa en FORMATOS DE COMPRA, la misma
 * unidad en la que el albarán suma stock (Stock.quantity += cantidad de la
 * línea). Función pura: el servicio carga los datos y escribe los movimientos.
 *
 * Reglas, espejo del escandallo (RecipesService.calculateSubRecipeCost):
 *  - Una venta = una ración → fracción de la receta = 1 / raciones.
 *  - Sub-receta en raciones/porciones → fracción = cantidad / raciones.
 *  - Sub-receta en kg/L/cl/g/ml/ud → cantidad en unidad de rendimiento
 *    (kg y L ×1000, cl ×10) / rendimiento total (raciones × peso ración).
 *  - Ingrediente → cantidad × factor a la unidad de referencia del artículo
 *    (getUnitToReferenceFactor) / unitSize = formatos de compra. La cantidad
 *    de la receta es peso neto: se divide por (1 − merma) para descontar lo
 *    que realmente sale del almacén.
 */

export interface ConsumptionProduct {
  id: string;
  name: string;
  referenceUnit: string;
  unitSize: number;
  tracksInventory: boolean;
  /** kg o L de una pieza (zamburiña 0,04; botella 0,75): pasa de unidades a peso o litros. */
  avgUnitWeight?: number | null;
  /** Merma (%) del artículo: la receta lleva peso neto, el stock baja en bruto. */
  wastePercentage?: number | null;
}

export interface ConsumptionRecipe {
  id: string;
  name: string;
  portions: number;
  portionSize: number;
  ingredients: { productId: string; quantity: number; unit: string }[];
  subRecipes: { subRecipeId: string; quantity: number; unit: string }[];
}

/** Ingrediente que iba dentro de un plato contado ya hecho. */
export interface MadeConsumption {
  productId: string;
  formats: number;
  dishCountedAt: Date;
}

/** Profundidad máxima de anidamiento: corta ciclos y datos corruptos. */
const MAX_DEPTH = 6;

const PORTION_UNITS = new Set([
  "ración",
  "raciones",
  "racion",
  "porción",
  "porciones",
  "porcion",
]);
const TO_YIELD_UNIT: Record<string, number> = { kg: 1000, l: 1000, cl: 10 };

/** Fracción de la sub-receta completa que consume una línea de sub-receta. */
export function subRecipeFraction(
  quantity: number,
  unit: string,
  sub: Pick<ConsumptionRecipe, "portions" | "portionSize">,
): number {
  const normalized = (unit || "").trim().toLowerCase();
  if (PORTION_UNITS.has(normalized)) {
    return sub.portions > 0 ? quantity / sub.portions : quantity;
  }
  const totalYield = sub.portions * sub.portionSize;
  if (!(totalYield > 0)) {
    return 0;
  }
  return (quantity * (TO_YIELD_UNIT[normalized] ?? 1)) / totalYield;
}

/**
 * Formatos de compra de cada artículo que consume vender `servings` raciones
 * de la receta. Los artículos sin control de stock (tracksInventory=false) o
 * desconocidos se ignoran. Las sub-recetas inexistentes se anotan en `missing`.
 * `takeMade` dice qué raciones de una receta (o sub-receta) ya estaban hechas:
 * sus ingredientes van aparte, en `made`.
 */
export function explodeRecipe(
  recipeId: string,
  servings: number,
  recipes: Map<string, ConsumptionRecipe>,
  products: Map<string, ConsumptionProduct>,
  takeMade?: (
    recipeId: string,
    portions: number,
  ) => { portions: number; countedAt: Date }[],
): {
  formats: Map<string, number>;
  missing: string[];
  made: MadeConsumption[];
} {
  const formats = new Map<string, number>();
  const missing: string[] = [];
  const made: MadeConsumption[] = [];

  const walk = (
    id: string,
    wanted: number,
    depth: number,
    dishCountedAt: Date | null = null,
  ) => {
    const recipe = recipes.get(id);
    if (!recipe) {
      missing.push(id);
      return;
    }
    if (depth > MAX_DEPTH) {
      missing.push(`${recipe.name} (anidamiento > ${MAX_DEPTH})`);
      return;
    }
    let fraction = wanted;
    // Dentro de un plato ya hecho, sus sub-recetas también lo están.
    if (takeMade && !dishCountedAt) {
      const perRecipe = recipe.portions > 0 ? recipe.portions : 1;
      for (const part of takeMade(id, wanted * perRecipe)) {
        fraction -= part.portions / perRecipe;
        walk(id, part.portions / perRecipe, depth, part.countedAt);
      }
      if (Math.abs(fraction) < 1e-9) {
        return;
      }
    }
    for (const ing of recipe.ingredients) {
      const product = products.get(ing.productId);
      if (!product || !product.tracksInventory) {
        continue;
      }
      const refQty =
        (ing.quantity *
          fraction *
          getUnitToReferenceFactor(
            ing.unit,
            product.referenceUnit,
            product.avgUnitWeight,
          )) /
        wasteYieldFactor(product.wastePercentage);
      const unitSize = product.unitSize > 0 ? product.unitSize : 1;
      const qty = refQty / unitSize;
      if (dishCountedAt) {
        made.push({ productId: product.id, formats: qty, dishCountedAt });
      } else {
        formats.set(product.id, (formats.get(product.id) ?? 0) + qty);
      }
    }
    for (const sub of recipe.subRecipes) {
      const subRecipe = recipes.get(sub.subRecipeId);
      if (!subRecipe) {
        missing.push(sub.subRecipeId);
        continue;
      }
      walk(
        sub.subRecipeId,
        fraction * subRecipeFraction(sub.quantity, sub.unit, subRecipe),
        depth + 1,
        dishCountedAt,
      );
    }
  };

  const root = recipes.get(recipeId);
  const portions = root && root.portions > 0 ? root.portions : 1;
  walk(recipeId, servings / portions, 0);
  return { formats, missing, made };
}

/** Medida de servicio: lo que sale del artículo en cada venta (4 cl, 20 cl…). */
export interface ConsumptionMeasure {
  quantity: number;
  unit: string;
}

/**
 * Cantidad, en la unidad de referencia del artículo, que sale en una venta
 * con esa medida. Misma magnitud: conversión directa (4 cl → 0,04 L). Medida
 * en unidades sobre un artículo en kilos o litros: piezas × peso medio por
 * pieza del artículo. Medida en cl o litros sobre un artículo en unidades:
 * la parte de la botella que sale, según sus litros. Devuelve null si no se puede convertir (magnitudes
 * distintas sin peso medio): nunca se inventa 1 kilo por pieza.
 */
export function measureToReferenceQuantity(
  measure: ConsumptionMeasure,
  product: Pick<ConsumptionProduct, "referenceUnit" | "avgUnitWeight">,
): number | null {
  const m = getUnitMeta(measure.unit);
  const ref = getUnitMeta(product.referenceUnit);
  if (!m || !ref) {
    return null;
  }
  if (m.category === ref.category) {
    return (
      measure.quantity *
      getUnitToReferenceFactor(measure.unit, product.referenceUnit)
    );
  }
  const weight = product.avgUnitWeight ?? 0;
  if (m.category === "volumen" && ref.category === "unidad" && weight > 0) {
    return (
      measure.quantity *
      getUnitToReferenceFactor(measure.unit, product.referenceUnit, weight)
    );
  }
  if (m.category === "unidad" && ref.category !== "unidad" && weight > 0) {
    const base = ref.category === "peso" ? "kg" : "l";
    return (
      measure.quantity *
      m.toBase *
      weight *
      getUnitToReferenceFactor(base, product.referenceUnit)
    );
  }
  return null;
}

/**
 * Formatos que consume vender `units` unidades de un artículo de venta
 * directa. Sin medida, 1 unidad vendida = 1 ud de referencia (botellín,
 * lata). Con medida, cada venta consume esa cantidad pasada a la unidad de
 * referencia del artículo (chupito 4 cl de una botella en litros = 0,04 L;
 * una zamburiña de un artículo en kilos = su peso medio). Si la medida no se
 * puede convertir no descuenta nada (el servicio avisa).
 */
export function directProductFormats(
  units: number,
  product: ConsumptionProduct,
  measure?: ConsumptionMeasure | null,
): number {
  const unitSize = product.unitSize > 0 ? product.unitSize : 1;
  const perSale = measure
    ? (measureToReferenceQuantity(measure, product) ?? 0)
    : getUnitToReferenceFactor("ud", product.referenceUnit);
  return (units * perSale) / unitSize;
}
