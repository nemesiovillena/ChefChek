'use client';

import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/contexts/confirm.context';
import { useInventoryWarehouses, type InventoryWarehouse } from '@/hooks/use-inventory';
import { formatShortDate, plural } from '@/lib/utils';

interface Props {
  onStart: (warehouseId: string) => void;
  onContinue: (inventoryId: string) => void;
}

/** Qué almacenes faltan por contar. El predeterminado va el último: los demás se llevan lo suyo de él. */
export function InventoryWarehouseList({ onStart, onContinue }: Props) {
  const { warehouses, isLoading, isError, refetch } = useInventoryWarehouses();
  const confirm = useConfirm();

  if (isLoading) {
    return (
      <div role="status" className="flex items-center gap-2 py-8 text-sm text-text-muted">
        <Loader2 aria-hidden className="h-5 w-5 animate-spin" />
        Cargando almacenes
      </div>
    );
  }
  if (isError) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-error">No se pudieron cargar los almacenes.</p>
        <Button variant="outline" className="min-h-[44px]" onClick={() => refetch()}>
          Reintentar
        </Button>
      </div>
    );
  }

  const general = warehouses.find((w) => w.isDefault);
  const pending = warehouses.filter((w) => !w.isDefault && !w.lastCountedAt);
  const firstRound = !!general && !general.lastCountedAt && warehouses.length > 1;

  const start = async (w: InventoryWarehouse) => {
    if (w.openInventory) return onContinue(w.openInventory.id);
    if (w.isDefault && firstRound && pending.length > 0) {
      const ok = await confirm({
        title: `Contar ${w.name} antes de tiempo`,
        description: `Aún no has contado ${pending.map((p) => p.name).join(', ')}. En ${w.name} todavía figura lo que guardas en esos almacenes. Si puedes, cuéntalos antes.`,
        confirmText: 'Contar de todas formas',
        variant: 'warning',
      });
      if (!ok) return;
    }
    onStart(w.id);
  };

  const noteOf = (w: InventoryWarehouse) => {
    if (w.openInventory) return `A medias: ${plural(w.openInventory.counted, 'contado', 'contados')}`;
    if (w.isDefault && firstRound) {
      return pending.length > 0 ? `El último. Antes ${pending.length === 1 ? 'queda' : 'quedan'} ${pending.length} por contar.` : 'Ya solo queda este.';
    }
    return w.lastCountedAt ? `Contado el ${formatShortDate(w.lastCountedAt)}` : 'Sin contar';
  };

  return (
    <div className="max-w-2xl space-y-3">
      {firstRound && (
        <p className="text-sm text-text-muted">
          Haz primero los almacenes pequeños y deja {general.name} para el final.
        </p>
      )}
      <ul className="divide-y divide-line-soft border-y border-line-soft">
        {warehouses.map((w) => (
          <li key={w.id} className="flex items-center justify-between gap-3 py-3">
            <span className="min-w-0">
              <span className="block break-words font-medium">{w.name}</span>
              <span className="block text-sm text-text-muted">{noteOf(w)}</span>
            </span>
            <Button
              variant={w.openInventory ? 'default' : 'outline'}
              className="h-11 shrink-0"
              aria-label={`${w.openInventory ? 'Seguir contando' : 'Contar'} ${w.name}`}
              onClick={() => start(w)}
            >
              {w.openInventory ? 'Seguir' : 'Contar'}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
