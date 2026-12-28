'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { formatEuro } from '@/lib/utils';
import { MODE_LABEL, type InventorySummary, useInventories, useInventoryWarehouses } from '@/hooks/use-inventory';
import InventoryCount from './inventory-count';
import { InventoryStart } from './inventory-start';
import { InventoryWarehouseList } from './inventory-warehouse-list';

/** Artículos y platos elaborados contados. */
const countedOf = (inv: InventorySummary) => inv._count.items + (inv._count.recipes ?? 0);

/** Inventarios físicos: qué almacenes faltan, contar uno y los ya cerrados. */
export default function InventoryTab({
  countWarehouseId = '',
  countProductId = null,
}: {
  /** Almacén que se quiere contar al llegar desde su lista de artículos. */
  countWarehouseId?: string;
  /** Artículo que se ha tocado en esa lista: se abre su recuento. */
  countProductId?: string | null;
}) {
  const { inventories, isLoading, isError } = useInventories();
  const status = useInventoryWarehouses();
  const [openId, setOpenId] = useState<string | null | undefined>(undefined);
  const [startId, setStartId] = useState(countWarehouseId);

  const starting = status.warehouses.find((w) => w.id === startId);
  // Con un inventario a medias en ese almacén se sigue contando directamente.
  const currentId = openId ?? starting?.openInventory?.id;
  if (currentId) {
    return (
      <InventoryCount
        inventoryId={currentId}
        startProductId={countProductId}
        onBack={() => {
          setOpenId(null);
          setStartId('');
        }}
      />
    );
  }
  if (startId && status.isLoading) {
    return (
      <Loader2 aria-label="Cargando inventarios" className="mx-auto my-12 h-8 w-8 animate-spin text-muted-foreground" />
    );
  }
  if (starting) {
    return (
      <InventoryStart
        warehouse={starting}
        generalName={status.warehouses.find((w) => w.isDefault)?.name ?? 'General'}
        onBack={() => setStartId('')}
        onCreated={setOpenId}
      />
    );
  }

  const closed = inventories.filter((i) => i.status === 'COMPLETED');
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h2 className="text-2xl font-bold">Inventarios</h2>
        <InventoryWarehouseList onStart={setStartId} onContinue={setOpenId} />
      </section>

      <section className="max-w-2xl space-y-3">
        <h3 className="text-lg font-semibold">Cerrados</h3>
        {isLoading ? (
          <div role="status" className="flex items-center gap-2 text-sm text-text-muted">
            <Loader2 aria-hidden className="h-5 w-5 animate-spin" /> Cargando inventarios
          </div>
        ) : isError ? (
          <p className="text-sm text-error">No se pudieron cargar los inventarios. Recarga la página.</p>
        ) : closed.length === 0 ? (
          <p className="text-sm text-text-muted">Cuando cierres un inventario, aquí verás su valor.</p>
        ) : (
          closed.map((inv) => (
            <button
              key={inv.id}
              type="button"
              onClick={() => setOpenId(inv.id)}
              className="w-full cursor-pointer rounded-lg border border-line p-4 text-left hover:bg-surface-sunken transition-colors"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{inv.name}</span>
                <Badge variant="secondary">Cerrado</Badge>
              </div>
              <p className="mt-1 text-sm text-text-muted">
                {inv.warehouse.name} · {MODE_LABEL[inv.mode]} · {countedOf(inv)} contados ·{' '}
                {new Date(inv.completedAt ?? inv.createdAt).toLocaleDateString('es-ES')}
              </p>
              {inv.totalValue !== null && <p className="mt-1 text-sm font-semibold">{formatEuro(inv.totalValue)}</p>}
            </button>
          ))
        )}
      </section>
    </div>
  );
}
