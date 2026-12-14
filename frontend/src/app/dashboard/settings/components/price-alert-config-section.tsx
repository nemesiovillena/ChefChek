'use client';

import { useState, type FormEvent } from 'react';
import { BellRing } from 'lucide-react';
import { useCostingConfig, useUpdateCostingConfig } from '@/hooks/use-costing-config';

const MIN_PERCENTAGE = 1;
const MAX_PERCENTAGE = 100;

/** Porcentaje de cambio de precio a partir del cual avisan los albaranes. */
export function PriceAlertConfigSection() {
  const { data, isError, refetch } = useCostingConfig();

  return (
    <section
      aria-labelledby="avisos-precio-titulo"
      className="bg-surface-raised shadow rounded-lg mb-6 p-6"
    >
      <div className="flex items-center gap-2 mb-4">
        <BellRing className="h-5 w-5 text-primary" strokeWidth={1.5} aria-hidden="true" />
        <h2 id="avisos-precio-titulo" className="text-xl font-semibold">
          Avisos de precio
        </h2>
      </div>
      <p className="text-sm text-text-muted mb-4">
        Al confirmar un albarán, ChefChek avisa si un precio sube o baja más de este porcentaje. En
        portes, punto verde y otros artículos sin stock, compara solo con lo que ya cobraba ese
        proveedor.
      </p>
      {data ? (
        <PriceAlertForm
          key={data.priceChangeAlertPercentage}
          initialPercentage={data.priceChangeAlertPercentage}
        />
      ) : isError ? (
        <p role="alert" className="text-sm text-text-default">
          No se ha podido leer el porcentaje.{' '}
          <button type="button" onClick={() => refetch()} className="text-primary underline">
            Volver a intentarlo
          </button>
        </p>
      ) : (
        <p className="text-sm text-text-muted">Cargando el porcentaje…</p>
      )}
    </section>
  );
}

function PriceAlertForm({ initialPercentage }: { initialPercentage: number }) {
  const updateConfig = useUpdateCostingConfig();
  const [percentage, setPercentage] = useState(String(initialPercentage));
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const value = Number(percentage.replace(',', '.'));
    if (!percentage.trim() || !(value >= MIN_PERCENTAGE && value <= MAX_PERCENTAGE)) {
      setError(`Escribe un número entre ${MIN_PERCENTAGE} y ${MAX_PERCENTAGE}.`);
      return;
    }
    setError(null);
    try {
      await updateConfig.mutateAsync({ priceChangeAlertPercentage: value });
    } catch {
      setError('No se ha guardado. Comprueba la conexión y vuelve a intentarlo.');
    }
  };

  const unchanged = percentage === String(initialPercentage);

  return (
    <form onSubmit={handleSubmit} noValidate>
      <label
        htmlFor="price-alert-percentage"
        className="block text-sm font-medium text-text-default mb-1"
      >
        Avisar si el precio cambia más de (%)
      </label>
      <div className="flex items-center gap-3">
        <input
          id="price-alert-percentage"
          type="text"
          inputMode="decimal"
          value={percentage}
          onChange={(e) => {
            setPercentage(e.target.value);
            setError(null);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby="price-alert-status"
          className="w-32 min-h-11 px-3 py-2 border border-line rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <button
          type="submit"
          disabled={updateConfig.isPending || unchanged}
          className="min-h-11 px-4 py-2 rounded-md text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
        >
          {updateConfig.isPending ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
      <p id="price-alert-status" aria-live="polite" className={`mt-2 text-sm ${error ? 'text-error' : 'text-text-muted'}`}>
        {error ?? `Ahora avisa si cambia más del ${String(initialPercentage).replace('.', ',')} %.`}
      </p>
    </form>
  );
}
