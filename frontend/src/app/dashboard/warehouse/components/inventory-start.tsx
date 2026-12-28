'use client';

import { useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useInventories, type InventoryMode, type InventoryWarehouse } from '@/hooks/use-inventory';
import { useWarehouseArticles, type WarehouseArticle } from '@/hooks/use-storage-places';
import { resolveErrorMessage } from '@/hooks/use-api';
import { quantityText } from '@/lib/inventory-count-units';

/** Un artículo real del almacén con lo que pasaría al cerrar; mejor uno en negativo, que es lo que más extraña. */
function exampleOf(articles: WarehouseArticle[], generalName: string) {
  const rows = articles.flatMap((a) => {
    const general = a.elsewhere.find((s) => s.warehouseName === generalName && s.state === 'RAW')?.quantity ?? 0;
    return general > 0 ? [{ name: a.name, unit: a.unit, here: a.quantity, general }] : [];
  });
  const negative = rows.filter((r) => r.here < 0).sort((a, b) => a.here - b.here)[0];
  if (negative) return { ...negative, counted: 0 };
  const other = rows.find((r) => r.here === 0 && r.general >= 2);
  return other ? { ...other, counted: Math.floor(other.general / 2) } : null;
}

interface Props {
  warehouse: InventoryWarehouse;
  generalName: string;
  onBack: () => void;
  onCreated: (inventoryId: string) => void;
}

/** Antes de contar: qué pasará al cerrar. El tipo lo decide si el almacén ya se ha contado alguna vez. */
export function InventoryStart({ warehouse, generalName, onBack, onCreated }: Props) {
  const { create } = useInventories();
  const { data: articles = [] } = useWarehouseArticles(warehouse.id);
  const neverCounted = !warehouse.isDefault && !warehouse.lastCountedAt;
  const [countedBefore, setCountedBefore] = useState(!neverCounted);
  const [error, setError] = useState<string | null>(null);

  const first = neverCounted && !countedBefore;
  const mode: InventoryMode = first ? 'DISTRIBUTE' : 'ADJUST';
  const example = first ? exampleOf(articles, generalName) : null;

  const start = async () => {
    setError(null);
    try {
      onCreated((await create.mutateAsync({ warehouseId: warehouse.id, mode })).id);
    } catch (err) {
      setError(resolveErrorMessage(err, 'No se pudo abrir el inventario'));
    }
  };

  return (
    <div className="max-w-xl space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-text-muted hover:text-text-default"
      >
        <ArrowLeft aria-hidden className="h-4 w-4" strokeWidth={1.5} /> Inventarios
      </button>
      <h2 className="text-2xl font-bold">Contar {warehouse.name}</h2>
      <p className="text-base">
        Cuenta lo que ves. Al cerrar, {warehouse.name} se queda con lo que has contado.{' '}
        {first
          ? `Como es la primera vez, la diferencia se resta de ${generalName}, donde figura lo comprado.`
          : 'Los demás almacenes no cambian.'}
      </p>

      {example && (
        <div className="rounded-lg border border-line p-4">
          <p className="font-medium">Ejemplo: {example.name}</p>
          <p className="mt-1 text-sm text-text-muted">
            {example.counted === 0
              ? 'Si no queda nada y apuntas 0:'
              : `Si cuentas ${quantityText(example.counted, example.unit)}:`}
          </p>
          <table className="mt-2 w-full text-sm tabular-nums">
            <thead>
              <tr className="text-text-muted">
                <th scope="col" className="py-2 text-left font-normal">
                  Almacén
                </th>
                <th scope="col" className="py-2 text-right font-normal">
                  Ahora
                </th>
                <th scope="col" className="py-2 text-right font-normal">
                  Al cerrar
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft border-t border-line-soft">
              {[
                { name: warehouse.name, now: example.here, after: example.counted },
                {
                  name: generalName,
                  now: example.general,
                  after: example.general - (example.counted - example.here),
                },
              ].map((r) => (
                <tr key={r.name}>
                  <th scope="row" className="py-2 pr-2 text-left font-medium">
                    {r.name}
                  </th>
                  <td className="py-2 text-right">{quantityText(r.now, example.unit)}</td>
                  <td className="py-2 pl-2 text-right font-semibold">{quantityText(r.after, example.unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {first && (
        <p className="text-sm text-text-muted">{generalName} se corrige cuando lo cuentes, al final.</p>
      )}

      {error && (
        <p role="alert" className="text-sm text-error">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button className="h-11 px-5" onClick={start} disabled={create.isPending}>
          {create.isPending && <Loader2 aria-hidden className="mr-2 h-4 w-4 animate-spin" />}
          Empezar a contar
        </Button>
        {neverCounted && (
          <Button variant="ghost" className="h-11" onClick={() => setCountedBefore((v) => !v)}>
            {countedBefore ? 'Es la primera vez que lo cuento' : 'Ya lo había contado antes'}
          </Button>
        )}
      </div>
    </div>
  );
}
