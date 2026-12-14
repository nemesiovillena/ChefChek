'use client';

import { useState } from 'react';
import { ArrowLeft, Loader2, Search } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { useConfirm } from '@/contexts/confirm.context';
import { useNotification } from '@/components/notification-system';
import { resolveErrorMessage } from '@/hooks/use-api';
import { MODE_LABEL, useInventory, type InventoryLine } from '@/hooks/use-inventory';
import { formatEuro } from '@/lib/utils';
import type { StockState } from '@/lib/stock-state';
import ProductCombobox from '@/app/dashboard/recipes/components/product-combobox';
import InventoryCountLine from './inventory-count-line';

const isCounted = (line: InventoryLine) => line.counts.some((c) => c.counted !== null);

/**
 * Recuento de un inventario: una fila por artículo con lo que figura, un
 * campo para lo contado (sucio y limpio por separado) y su valor. Se guarda
 * al salir del campo. Al cerrar se aplica todo de una vez (ajuste o reparto
 * desde General) y el valor queda fijo.
 */
export default function InventoryCount({ inventoryId, onBack }: { inventoryId: string; onBack: () => void }) {
  const { inventory, isLoading, setCount, complete, discard } = useInventory(inventoryId);
  const confirm = useConfirm();
  const addNotification = useNotification();
  const [search, setSearch] = useState('');
  const [onlyPending, setOnlyPending] = useState(false);
  const [extra, setExtra] = useState<InventoryLine[]>([]);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  if (isLoading || !inventory) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const open = inventory.status === 'PENDING';
  const distribute = inventory.mode === 'DISTRIBUTE';
  const sourceName = inventory.sourceWarehouse?.name ?? 'General';
  const known = new Set(inventory.lines.map((l) => l.productId));
  const allLines = [...extra.filter((l) => !known.has(l.productId)), ...inventory.lines];
  const term = search.trim().toLowerCase();
  const lines = allLines.filter(
    (l) =>
      (!term || l.productName.toLowerCase().includes(term)) &&
      (open ? !onlyPending || !isCounted(l) : isCounted(l)),
  );

  const save = async (line: InventoryLine, state: StockState, quantity: number | null) => {
    setSavingKey(`${line.productId}:${state}`);
    try {
      await setCount.mutateAsync({
        productId: line.productId,
        state,
        countedQuantity: quantity,
        unit: line.unit || undefined,
      });
    } catch (err) {
      addNotification({ type: 'error', title: 'No se guardó el recuento', message: resolveErrorMessage(err, '') });
    } finally {
      setSavingKey(null);
    }
  };

  const handleComplete = async () => {
    const ok = await confirm({
      title: `Cerrar «${inventory.name}»`,
      description: distribute
        ? `Las ${inventory.countedCount} cantidades contadas se traspasan desde ${sourceName} a ${inventory.warehouse.name}. Lo que no hayas contado no se toca.`
        : `El stock de ${inventory.warehouse.name} pasa a ser lo contado en ${inventory.countedCount} artículos, registrando cada diferencia como ajuste. Lo que no hayas contado no se toca.`,
      confirmText: 'Cerrar y aplicar',
      variant: 'warning',
    });
    if (!ok) return;
    try {
      const result = await complete.mutateAsync();
      addNotification({
        type: 'success',
        title: 'Inventario cerrado',
        message:
          `Valor: ${formatEuro(result.totalValue)}. ${result.changed} cantidades actualizadas.` +
          (result.cleanFromRaw.length > 0
            ? ` ${result.cleanFromRaw.length} artículos contados limpios se han descontado del sucio de ${sourceName}, porque allí no figuraba limpio.`
            : '') +
          (result.sourceBelowZero.length > 0
            ? ` ${result.sourceBelowZero.length} han quedado en negativo en ${sourceName}: se contó más de lo que figuraba. Corrígelo con un inventario de ${sourceName}.`
            : ''),
      });
    } catch (err) {
      addNotification({ type: 'error', title: 'No se pudo cerrar', message: resolveErrorMessage(err, '') });
    }
  };

  const handleDiscard = async () => {
    const ok = await confirm({
      title: 'Descartar inventario',
      description: 'Se borra el recuento hecho hasta ahora. El stock no cambia.',
      confirmText: 'Descartar',
      variant: 'destructive',
    });
    if (!ok) return;
    await discard.mutateAsync();
    onBack();
  };

  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="flex items-center gap-2 text-sm text-text-muted">
        <ArrowLeft className="h-4 w-4" /> Inventarios
      </button>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-bold">{inventory.name}</h2>
          <Badge variant={open ? 'default' : 'secondary'}>{open ? 'Abierto' : 'Cerrado'}</Badge>
        </div>
        <p className="mt-1 text-sm text-text-muted">
          {MODE_LABEL[inventory.mode]}
          {distribute ? ` · de ${sourceName} a ${inventory.warehouse.name}` : ` · ${inventory.warehouse.name}`}
        </p>
      </div>

      {/* Arriba y no fijo abajo: en móvil el pie lo tapan el menú y el asistente. */}
      <div className="space-y-3 rounded-lg border border-line p-3">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-xs text-text-muted">{open ? 'Valor de lo contado' : 'Valor del inventario'}</p>
            <p className="text-2xl font-bold">
              {open
                ? formatEuro(inventory.countedValue)
                : inventory.totalValue !== null
                  ? formatEuro(inventory.totalValue)
                  : 'Sin valorar'}
            </p>
            {!open && inventory.totalValue === null && (
              <p className="text-xs text-text-muted">Se cerró antes de que los inventarios guardaran precios.</p>
            )}
          </div>
          <div className="text-right">
            <p className="text-xs text-text-muted">Contados</p>
            <p className="text-sm font-semibold">
              {inventory.countedCount}
              {open && ` de ${allLines.length}`}
            </p>
          </div>
        </div>
        {open && (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={handleDiscard} disabled={discard.isPending}>
              Descartar
            </Button>
            <Button onClick={handleComplete} disabled={inventory.countedCount === 0 || complete.isPending}>
              {complete.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Cerrar inventario
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-48">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar artículo"
            className="pl-9 text-base sm:text-sm"
          />
        </div>
        {open && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} />
            Solo sin contar
          </label>
        )}
      </div>

      {open && (
        <div>
          <p className="mb-1 text-xs text-text-muted">¿Falta un artículo? Añádelo:</p>
          <ProductCombobox
            value=""
            onSelect={(p) =>
              setExtra((prev) => [
                {
                  productId: p.id,
                  productName: p.name,
                  unit: p.referenceUnit ?? '',
                  purchaseFormat: '',
                  formatSize: 1,
                  wastePercentage: 0,
                  // El precio llega del servidor al guardar lo contado.
                  counts: (p.storedClean ? (['RAW', 'CLEAN'] as const) : (['RAW'] as const)).map((state) => ({
                    state,
                    unitCost: null,
                    systemQuantity: 0,
                    sourceQuantity: 0,
                    counted: null,
                    difference: null,
                    value: null,
                  })),
                },
                ...prev,
              ])
            }
          />
        </div>
      )}

      <Card className="divide-y divide-line">
        {lines.length === 0 && <p className="p-6 text-center text-sm text-text-muted">Nada que mostrar.</p>}
        {lines.map((line) => (
          <InventoryCountLine
            key={line.productId}
            line={line}
            open={open}
            distribute={distribute}
            sourceName={sourceName}
            savingKey={savingKey}
            onSave={save}
          />
        ))}
      </Card>

    </div>
  );
}
