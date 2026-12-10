'use client';

import { useState } from 'react';
import { ArrowLeft, Check, Loader2, Search } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { useConfirm } from '@/contexts/confirm.context';
import { useNotification } from '@/components/notification-system';
import { resolveErrorMessage } from '@/hooks/use-api';
import { MODE_LABEL, useInventory, type InventoryLine } from '@/hooks/use-inventory';
import ProductCombobox from '@/app/dashboard/recipes/components/product-combobox';
import { formatQuantity } from '@/lib/utils';

const fmt = formatQuantity;
const parseQty = (raw: string) => {
  const t = raw.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : undefined; // undefined = no válido
};

/**
 * Recuento de un inventario: una fila por artículo con lo que figura y un
 * campo para lo contado, que se guarda al salir del campo. Al cerrar se aplica
 * todo de una vez (ajuste o reparto desde General).
 */
export default function InventoryCount({ inventoryId, onBack }: { inventoryId: string; onBack: () => void }) {
  const { inventory, isLoading, setCount, complete, discard } = useInventory(inventoryId);
  const confirm = useConfirm();
  const addNotification = useNotification();
  const [search, setSearch] = useState('');
  const [onlyPending, setOnlyPending] = useState(false);
  const [extra, setExtra] = useState<InventoryLine[]>([]);
  const [savingId, setSavingId] = useState<string | null>(null);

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
      (open ? !onlyPending || l.counted === null : l.counted !== null),
  );

  const save = async (line: InventoryLine, raw: string) => {
    const value = parseQty(raw);
    if (value === undefined || value === line.counted) return;
    setSavingId(line.productId);
    try {
      await setCount.mutateAsync({ productId: line.productId, countedQuantity: value, unit: line.unit || undefined });
    } catch (err) {
      addNotification({ type: 'error', title: 'No se guardó el recuento', message: resolveErrorMessage(err, '') });
    } finally {
      setSavingId(null);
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
          `${result.changed} artículos actualizados.` +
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
      {open && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-3">
          <span className="text-sm">
            <span className="font-semibold">{inventory.countedCount}</span> contados de {allLines.length}
          </span>
          <div className="flex gap-2">
            <Button variant="outline" onClick={handleDiscard} disabled={discard.isPending}>
              Descartar
            </Button>
            <Button onClick={handleComplete} disabled={inventory.countedCount === 0 || complete.isPending}>
              {complete.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Cerrar inventario
            </Button>
          </div>
        </div>
      )}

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
                  systemQuantity: 0,
                  sourceQuantity: 0,
                  counted: null,
                  difference: null,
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
          <div key={line.productId} className="flex items-center gap-3 p-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium" title={line.productName}>
                {line.productName}
              </p>
              <p className="text-xs text-text-muted">
                {open
                  ? distribute
                    ? `En ${sourceName}: ${fmt(line.sourceQuantity)} · aquí: ${fmt(line.systemQuantity)}`
                    : `Figura: ${fmt(line.systemQuantity)}`
                  : line.difference !== null && line.difference !== 0
                    ? `Diferencia ${line.difference > 0 ? '+' : ''}${fmt(line.difference)}`
                    : 'Sin diferencia'}
              </p>
            </div>
            {open ? (
              <div className="flex items-center gap-1">
                <Input
                  // key: si cambia lo guardado, el campo se reinicia con ese valor.
                  key={`${line.productId}-${line.counted ?? ''}`}
                  defaultValue={line.counted ?? ''}
                  inputMode="decimal"
                  aria-label={`Contado de ${line.productName}`}
                  onBlur={(e) => save(line, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                  className="w-20 text-right text-base sm:text-sm"
                />
                <span className="w-10 truncate text-xs text-text-muted">{line.unit}</span>
                <span className="w-4">
                  {savingId === line.productId ? (
                    <Loader2 className="h-4 w-4 animate-spin text-text-muted" />
                  ) : line.counted !== null ? (
                    <Check className="h-4 w-4 text-emerald-500" />
                  ) : null}
                </span>
              </div>
            ) : (
              <span className="text-sm font-mono">
                {fmt(line.counted ?? 0)} {line.unit}
              </span>
            )}
          </div>
        ))}
      </Card>

    </div>
  );
}
