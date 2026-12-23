'use client';

import { useState } from 'react';
import { ClipboardList, Loader2, Plus } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { resolveErrorMessage } from '@/hooks/use-api';
import { formatEuro } from '@/lib/utils';
import { MODE_LABEL, type InventorySummary, useInventories, type InventoryMode } from '@/hooks/use-inventory';
import type { WarehouseResponse } from '@/hooks/use-warehouse';
import InventoryCount from './inventory-count';

const MODE_HELP: Record<InventoryMode, string> = {
  DISTRIBUTE:
    'Para la puesta en marcha: cuentas lo que hay en este almacén y, al cerrar, esas cantidades se traen desde el almacén predeterminado. Lo que no cuentes se queda donde está.',
  ADJUST:
    'Recuento normal: al cerrar, el stock de este almacén pasa a ser lo contado y cada diferencia queda registrada como ajuste.',
};

/** Artículos y platos elaborados contados. */
const countedOf = (inv: InventorySummary) => inv._count.items + (inv._count.recipes ?? 0);

/** Inventarios físicos: abrir uno (ajuste o reparto), seguir contando y cerrarlo. */
export default function InventoryTab({
  warehouses,
  countWarehouseId = '',
  countProductId = null,
}: {
  warehouses: WarehouseResponse[];
  /** Almacén que se quiere contar al llegar desde su lista de artículos. */
  countWarehouseId?: string;
  /** Artículo que se ha tocado en esa lista: se abre su recuento. */
  countProductId?: string | null;
}) {
  const { inventories, isLoading, create } = useInventories();
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);
  const [showNew, setShowNew] = useState(!!countWarehouseId);
  const [warehouseId, setWarehouseId] = useState(countWarehouseId);
  const [mode, setMode] = useState<InventoryMode | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeWarehouses = warehouses.filter((w) => w.isActive);
  const selected = activeWarehouses.find((w) => w.id === warehouseId);
  const openInventory = inventories.find((i) => i.status === 'PENDING' && i.warehouse.id === warehouseId);
  // Un almacén que ya tiene existencias se ajusta; el reparto es para el primer
  // recuento. Repartir hacia el propio predeterminado no tiene sentido.
  const suggestedMode: InventoryMode = selected && selected.productsWithStock > 0 ? 'ADJUST' : 'DISTRIBUTE';
  const effectiveMode: InventoryMode = selected?.isDefault ? 'ADJUST' : (mode ?? suggestedMode);

  // Desde la lista de un almacén con el inventario a medias se sigue contando
  // directamente; al salir (openId a null) ya no se vuelve a abrir solo.
  const currentId = openId === undefined && countWarehouseId ? openInventory?.id : openId;
  if (currentId) {
    return (
      <InventoryCount
        inventoryId={currentId}
        startProductId={countProductId}
        onBack={() => {
          setOpenId(null);
          setShowNew(false);
        }}
      />
    );
  }
  if (isLoading && countWarehouseId && openId === undefined) {
    return (
      <Loader2 aria-label="Cargando inventarios" className="mx-auto my-12 h-8 w-8 animate-spin text-muted-foreground" />
    );
  }

  const handleCreate = async () => {
    if (!warehouseId) return;
    if (openInventory) {
      setOpenId(openInventory.id);
      return;
    }
    setError(null);
    try {
      const inv = await create.mutateAsync({ warehouseId, mode: effectiveMode });
      setShowNew(false);
      setWarehouseId('');
      setOpenId(inv.id);
    } catch (err) {
      setError(resolveErrorMessage(err, 'No se pudo abrir el inventario'));
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold">Inventarios</h2>
        <Button onClick={() => setShowNew(true)}>
          <Plus className="mr-2 h-4 w-4" />
          Nuevo inventario
        </Button>
      </div>

      {showNew && (
        <Card className="p-6 space-y-4">
          <div>
            <Label>Almacén que vas a contar</Label>
            <Select
              value={warehouseId}
              onValueChange={(v) => {
                setWarehouseId(v ?? '');
                setMode(null);
              }}
            >
              <SelectTrigger className="w-full text-base sm:text-sm">
                <SelectValue placeholder="Elegir almacén">
                  {(v: string) => activeWarehouses.find((w) => w.id === v)?.name ?? 'Elegir almacén'}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {activeWarehouses.map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name}
                    {w.isDefault ? ' (predeterminado)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {openInventory ? (
            <p className="text-sm text-text-muted">
              Ya hay un inventario a medias en {openInventory.warehouse.name}, con {countedOf(openInventory)} contados.
            </p>
          ) : (
            <div>
              <Label>Tipo</Label>
              <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-2">
                {(['DISTRIBUTE', 'ADJUST'] as InventoryMode[]).map((m) => {
                  const disabled = m === 'DISTRIBUTE' && !!selected?.isDefault;
                  const active = effectiveMode === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      disabled={disabled}
                      onClick={() => setMode(m)}
                      className={`rounded-lg border p-3 text-left transition-colors ${
                        active ? 'border-primary bg-primary/10' : 'border-line hover:bg-surface-sunken'
                      } ${disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
                    >
                      <p className="text-sm font-medium">{MODE_LABEL[m]}</p>
                      <p className="mt-1 text-xs text-text-muted">{MODE_HELP[m]}</p>
                    </button>
                  );
                })}
              </div>
              {selected?.isDefault && (
                <p className="mt-1 text-xs text-text-muted">
                  El almacén predeterminado solo admite ajuste: el reparto trae el stock desde él.
                </p>
              )}
            </div>
          )}
          {error && <p className="text-sm text-error">{error}</p>}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setShowNew(false)}>
              Cancelar
            </Button>
            <Button onClick={handleCreate} disabled={!warehouseId || isLoading || create.isPending}>
              {create.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {openInventory ? 'Seguir contando' : 'Empezar a contar'}
            </Button>
          </div>
        </Card>
      )}

      {isLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : inventories.length === 0 ? (
        <Card className="p-12 text-center">
          <ClipboardList className="mx-auto h-10 w-10 text-text-muted" />
          <p className="mt-3 text-sm text-text-muted">Todavía no hay inventarios.</p>
        </Card>
      ) : (
        <div className="space-y-2">
          {inventories.map((inv) => (
            <button
              key={inv.id}
              type="button"
              onClick={() => setOpenId(inv.id)}
              className="w-full rounded-lg border border-line p-4 text-left hover:bg-surface-sunken transition-colors"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{inv.name}</span>
                <Badge variant={inv.status === 'PENDING' ? 'default' : 'secondary'}>
                  {inv.status === 'PENDING' ? 'Abierto' : 'Cerrado'}
                </Badge>
              </div>
              <p className="mt-1 text-sm text-text-muted">
                {inv.warehouse.name} · {MODE_LABEL[inv.mode]} · {countedOf(inv)} contados ·{' '}
                {new Date(inv.completedAt ?? inv.createdAt).toLocaleDateString('es-ES')}
              </p>
              {inv.totalValue !== null && <p className="mt-1 text-sm font-semibold">{formatEuro(inv.totalValue)}</p>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
