"use client";

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import {
  MENU_CLASS_INFO,
  simulateMenuEngineeringPrice,
  type MenuEngineeringAnalysis,
  type MenuEngineeringRow,
  type PriceSimulationResult,
} from "../api/gestion-menu-engineering-api";
import { Button } from "@/components/ui/button";
import { formatEuros } from "../gestion-format";

const pct = (n: number) =>
  `${n.toLocaleString("es-ES", { maximumFractionDigits: 1 })} %`;

/** Precio escrito por el usuario: solo vale un número mayor que 0. */
const parsePrice = (text: string): number | null => {
  const n = Number(text.replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
};

interface Props {
  data: MenuEngineeringAnalysis;
}

/**
 * Simulador de precio sobre la matriz: cambia el PVP de un plato y muestra
 * cómo cambian su margen, su cuadrante y el umbral de rentabilidad. Las ventas
 * no cambian y no se guarda nada. Quien lo monta debe fijar `key` según la
 * familia y el periodo, para que el estado no sobreviva a un cambio de filtro.
 */
export function MenuEngineeringPriceSimulator({ data }: Props) {
  const rows = data.matrix.rows;
  const [dishKey, setDishKey] = useState(rows[0]?.key ?? "");
  const [draft, setDraft] = useState(String(rows[0]?.price ?? ""));

  const simulate = useMutation({
    mutationFn: (price: number) =>
      simulateMenuEngineeringPrice({
        from: data.range.from,
        to: data.range.to,
        scope: data.scope,
        group: data.group ?? undefined,
        popularityFactor: data.popularityFactor,
        dishKey,
        price,
      }),
  });

  if (rows.length === 0) return null;
  const dish: MenuEngineeringRow | undefined =
    rows.find((r) => r.key === dishKey) ?? rows[0];
  const price = parsePrice(draft);
  const result = simulate.data;
  const submitted = simulate.variables;

  const chooseDish = (key: string) => {
    const row = rows.find((r) => r.key === key);
    setDishKey(key);
    setDraft(String(row?.price ?? ""));
    simulate.reset();
  };

  return (
    <section
      className="space-y-4 rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container)] p-4"
      aria-labelledby="simulator-title"
    >
      <div>
        <h3
          id="simulator-title"
          className="text-sm font-semibold text-[var(--on-surface)]"
        >
          Simular precio
        </h3>
        <p className="text-xs text-[var(--on-surface-variant)]">
          Simulación: las ventas no cambian. Nada se guarda ni se modifica la
          carta.
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
        <div className="space-y-1">
          <label
            htmlFor="simulator-dish"
            className="text-xs text-[var(--on-surface-variant)]"
          >
            Plato
          </label>
          <select
            id="simulator-dish"
            value={dish.key}
            onChange={(e) => chooseDish(e.target.value)}
            className="w-full rounded-lg border border-[var(--outline-variant)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--on-surface)]"
          >
            {rows.map((r) => (
              <option key={r.key} value={r.key}>
                {r.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label
            htmlFor="simulator-price"
            className="text-xs text-[var(--on-surface-variant)]"
          >
            PVP sin IVA (€)
          </label>
          <input
            id="simulator-price"
            type="number"
            inputMode="decimal"
            min={0.01}
            step={0.05}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              simulate.reset();
            }}
            className="w-full rounded-lg border border-[var(--outline-variant)] bg-[var(--surface)] px-3 py-2 text-sm tabular-nums text-[var(--on-surface)] md:w-36"
          />
        </div>
      </div>

      <input
        type="range"
        aria-label="PVP sin IVA simulado"
        min={0.5}
        max={Math.max(2 * dish.price, 1)}
        step={0.05}
        value={price ?? dish.price}
        onChange={(e) => {
          setDraft(e.target.value);
          simulate.reset();
        }}
        className="w-full accent-[var(--primary)]"
      />

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          disabled={price === null || simulate.isPending}
          onClick={() => price !== null && simulate.mutate(price)}
        >
          {simulate.isPending ? "Calculando…" : "Simular"}
        </Button>
        {price === null && (
          <span className="text-xs text-[var(--on-surface-variant)]">
            Escribe un precio mayor que 0.
          </span>
        )}
        {simulate.isError && (
          <span role="alert" className="text-xs text-[var(--error)]">
            No se pudo simular este precio. Revisa el dato e inténtalo de nuevo.
          </span>
        )}
      </div>

      {result && submitted !== undefined && (
        <SimulationResult
          result={result}
          dish={dish}
          names={namesByKey(rows)}
          simulatedPrice={submitted}
        />
      )}
    </section>
  );
}

function SimulationResult({
  result,
  dish,
  names,
  simulatedPrice,
}: {
  result: PriceSimulationResult;
  dish: MenuEngineeringRow;
  names: Map<string, string>;
  simulatedPrice: number;
}) {
  const { target, averageMargin } = result;
  const costPctAfter =
    simulatedPrice > 0 ? (dish.cost / simulatedPrice) * 100 : null;
  const costPctBefore = dish.costPct;
  const changed = result.items.filter(
    (i) => i.key !== dish.key && i.before.menuClass !== i.after.menuClass,
  );
  const labelOf = (key: string) => names.get(key) ?? key;

  return (
    <div className="space-y-3 text-sm">
      <dl className="grid grid-cols-[auto_1fr_1fr] gap-x-4 gap-y-1 tabular-nums">
        <dt />
        <dd className="text-xs text-[var(--on-surface-variant)]">Antes</dd>
        <dd className="text-xs text-[var(--on-surface-variant)]">Simulado</dd>

        <dt className="text-[var(--on-surface-variant)]">PVP sin IVA</dt>
        <dd>{formatEuros(dish.price)}</dd>
        <dd>{formatEuros(simulatedPrice)}</dd>

        <dt className="text-[var(--on-surface-variant)]">Margen por ración</dt>
        <dd>{formatEuros(target.before.margin)}</dd>
        <dd>{formatEuros(target.after.margin)}</dd>

        <dt className="text-[var(--on-surface-variant)]">% coste</dt>
        <dd>{costPctBefore === null ? "—" : pct(costPctBefore)}</dd>
        <dd>{costPctAfter === null ? "—" : pct(costPctAfter)}</dd>

        <dt className="text-[var(--on-surface-variant)]">Cuadrante</dt>
        <dd>{MENU_CLASS_INFO[target.before.menuClass].label}</dd>
        <dd>{MENU_CLASS_INFO[target.after.menuClass].label}</dd>

        <dt className="text-[var(--on-surface-variant)]">
          Margen medio de la familia
        </dt>
        <dd>{formatEuros(averageMargin.before)}</dd>
        <dd>{formatEuros(averageMargin.after)}</dd>
      </dl>

      {changed.length > 0 ? (
        <p className="text-xs text-[var(--on-surface-variant)]">
          Otros platos que cambiarían de cuadrante por el nuevo margen medio:{" "}
          {changed
            .map(
              (i) =>
                `${labelOf(i.key)} (${MENU_CLASS_INFO[i.before.menuClass].label} → ${MENU_CLASS_INFO[i.after.menuClass].label})`,
            )
            .join(", ")}
          .
        </p>
      ) : (
        <p className="text-xs text-[var(--on-surface-variant)]">
          Ningún otro plato cambia de cuadrante.
        </p>
      )}
    </div>
  );
}

/** El resultado solo trae claves de plato; los nombres vienen de la matriz. */
function namesByKey(rows: MenuEngineeringRow[]): Map<string, string> {
  return new Map(rows.map((r) => [r.key, r.name]));
}
