import {
  MenuItemInput,
  MenuItemResult,
  classifyMenu,
} from "./gestion-menu-engineering.util";

/**
 * Simulación de precio sobre la matriz: cambia el PVP de un plato y vuelve a
 * clasificar la familia. Las unidades vendidas se mantienen constantes (no se
 * estima la caída de demanda), y el umbral de rentabilidad (margen medio
 * ponderado) se recalcula, así que también puede mover a los demás platos.
 */
export interface PriceSimulation {
  target: { before: MenuItemResult; after: MenuItemResult };
  /** Clases de todos los platos antes y después, por clave. */
  items: { key: string; before: MenuItemResult; after: MenuItemResult }[];
  popularityThreshold: number;
  averageMargin: { before: number; after: number };
}

export class PriceSimulationError extends Error {}

/**
 * Clasifica la familia con el PVP del plato objetivo cambiado. Lanza
 * PriceSimulationError si el plato no está en la familia o el precio no es
 * un número positivo.
 */
export function simulatePriceChange(
  items: MenuItemInput[],
  targetKey: string,
  newPrice: number,
  popularityFactor: number = 1,
): PriceSimulation {
  if (!Number.isFinite(newPrice) || newPrice <= 0) {
    throw new PriceSimulationError("El precio simulado debe ser mayor que 0.");
  }
  const original = items.find((i) => i.key === targetKey);
  if (!original) {
    throw new PriceSimulationError(
      "El plato no está en esta familia con coste.",
    );
  }
  const changed = items.map((i) =>
    i.key === targetKey ? { ...i, price: newPrice } : i,
  );
  const before = classifyMenu(items, popularityFactor);
  const after = classifyMenu(changed, popularityFactor);
  const beforeByKey = new Map(before.items.map((i) => [i.key, i]));
  const afterByKey = new Map(after.items.map((i) => [i.key, i]));

  return {
    target: {
      before: beforeByKey.get(targetKey) as MenuItemResult,
      after: afterByKey.get(targetKey) as MenuItemResult,
    },
    items: items.map((i) => ({
      key: i.key,
      before: beforeByKey.get(i.key) as MenuItemResult,
      after: afterByKey.get(i.key) as MenuItemResult,
    })),
    popularityThreshold: after.popularityThreshold,
    averageMargin: {
      before: before.averageMargin,
      after: after.averageMargin,
    },
  };
}
