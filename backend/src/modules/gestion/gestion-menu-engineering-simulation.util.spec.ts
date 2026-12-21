import {
  PriceSimulationError,
  simulatePriceChange,
} from "./gestion-menu-engineering-simulation.util";
import { classifyMenu } from "./gestion-menu-engineering.util";

/** Familia de prueba: 4 platos, umbral de popularidad 25 %. */
const FAMILY = [
  { key: "costilla", cost: 4.5, price: 15, units: 80 },
  { key: "ensalada", cost: 1.2, price: 4, units: 70 },
  { key: "solomillo", cost: 9, price: 22, units: 30 },
  { key: "pasta", cost: 3, price: 8, units: 20 },
];

describe("simulatePriceChange", () => {
  it("sin cambio de precio, la clasificación es la actual", () => {
    const sim = simulatePriceChange(FAMILY, "solomillo", 22);
    const current = classifyMenu(FAMILY);
    expect(sim.target.before).toEqual(sim.target.after);
    for (const row of sim.items) {
      expect(row.after.menuClass).toBe(row.before.menuClass);
    }
    expect(sim.averageMargin.after).toBeCloseTo(current.averageMargin, 10);
  });

  it("subir el PVP sube el margen y baja el % de coste del plato", () => {
    const sim = simulatePriceChange(FAMILY, "solomillo", 24);
    expect(sim.target.before.margin).toBeCloseTo(13);
    expect(sim.target.after.margin).toBeCloseTo(15);
  });

  it("el cambio de precio de un plato mueve el umbral de rentabilidad de la familia", () => {
    const sim = simulatePriceChange(FAMILY, "solomillo", 40);
    expect(sim.averageMargin.after).toBeGreaterThan(sim.averageMargin.before);
  });

  it("un precio que cruza el margen medio cambia el cuadrante", () => {
    // Solomillo vende 15 % (bajo el 25 % de la familia de 4 platos). Con PVP
    // 10 su margen (1 €) queda por debajo de la media ponderada (5,83 €): perro.
    // Con PVP 60 (51 €) supera la media: puzzle, sin cambiar su popularidad.
    const low = simulatePriceChange(FAMILY, "solomillo", 10).target.after;
    const high = simulatePriceChange(FAMILY, "solomillo", 60).target.after;
    expect(low.profitable).toBe(false);
    expect(high.profitable).toBe(true);
    expect(low.menuClass).toBe("perro");
    expect(high.menuClass).toBe("puzzle");
  });

  it("rechaza un precio no positivo", () => {
    expect(() => simulatePriceChange(FAMILY, "solomillo", 0)).toThrow(
      PriceSimulationError,
    );
    expect(() => simulatePriceChange(FAMILY, "solomillo", NaN)).toThrow(
      PriceSimulationError,
    );
  });

  it("rechaza un plato que no está en la familia", () => {
    expect(() => simulatePriceChange(FAMILY, "inexistente", 10)).toThrow(
      PriceSimulationError,
    );
  });

  it("no modifica la entrada", () => {
    const copy = JSON.parse(JSON.stringify(FAMILY));
    simulatePriceChange(FAMILY, "solomillo", 50);
    expect(FAMILY).toEqual(copy);
  });
});
