'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useNotification } from '@/components/notification-system';
import { resolveErrorMessage } from '@/hooks/use-api';
import {
  isBelowZero,
  useInventoryWarehouses,
  useMoveOutOfWarehouse,
  type InventoryLine,
  type LeftoverStock,
} from '@/hooks/use-inventory';
import { quantityText } from '@/lib/inventory-count-units';
import { plural } from '@/lib/utils';

const UNKNOWN = 'unknown';

function Option({
  name,
  checked,
  onSelect,
  label,
  help,
}: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  label: string;
  help?: string;
}) {
  return (
    <label
      className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-sm hover:bg-[var(--surface-container-high)] ${
        checked ? 'border-secondary' : 'border-[var(--outline-variant)]'
      }`}
    >
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer" />
      <span>
        <span className="font-medium">{label}</span>
        {help && <span className="block text-[var(--on-surface-variant)]">{help}</span>}
      </span>
    </label>
  );
}

interface Props {
  inventoryId: string;
  warehouse: { id: string; name: string };
  lines: InventoryLine[];
  onClose: () => void;
  onDone: () => void;
}

/** Decir dónde se guardan los artículos marcados, o dejarlos sin sitio hasta saberlo. */
export function InventoryMoveOutDialog({ inventoryId, warehouse, lines, onClose, onDone }: Props) {
  const { warehouses, isLoading, isError, refetch } = useInventoryWarehouses();
  const moveOut = useMoveOutOfWarehouse(inventoryId);
  const addNotification = useNotification();
  const [target, setTarget] = useState<string | null>(null);
  const [leftover, setLeftover] = useState<LeftoverStock>('KEEP');

  const isDefault = warehouses.some((w) => w.id === warehouse.id && w.isDefault);
  const general = warehouses.find((w) => w.isDefault)?.name ?? 'General';
  const targetName = warehouses.find((w) => w.id === target)?.name;
  // En el predeterminado figura lo que está por repartir: cambiar el sitio no lo mueve.
  const withStock = isDefault ? [] : lines.filter((l) => l.counts.some((c) => c.systemQuantity > 0));
  const withNegative = !isDefault && lines.some((l) => l.counts.some((c) => isBelowZero(c.systemQuantity)));

  const choose = (id: string) => {
    setTarget(id);
    if (id === UNKNOWN && leftover === 'MOVE') setLeftover('KEEP');
  };

  const save = async () => {
    if (!target) return;
    try {
      const { moved, kept } = await moveOut.mutateAsync({
        productIds: lines.map((l) => l.productId),
        warehouseId: target === UNKNOWN ? null : target,
        leftover,
      });
      addNotification({
        type: 'success',
        title: targetName ? `Se guardan en ${targetName}` : 'Quedan sin sitio',
        message:
          (targetName
            ? `${plural(moved, 'artículo cambiado', 'artículos cambiados')}.`
            : `${plural(moved, 'artículo', 'artículos')} en Dónde se guarda, en «Artículos sin sitio».`) +
          (kept > 0 ? ` ${kept} ${kept === 1 ? 'sigue' : 'siguen'} aquí porque aún ${kept === 1 ? 'tiene' : 'tienen'} existencias.` : ''),
      });
      onDone();
    } catch (err) {
      addNotification({ type: 'error', title: 'No se pudo cambiar el sitio', message: resolveErrorMessage(err, '') });
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !moveOut.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-8">
            {lines.length === 1 ? '¿Dónde se guarda?' : `¿Dónde se guardan estos ${lines.length}?`}
          </DialogTitle>
          <DialogDescription className="line-clamp-3">{lines.map((l) => l.productName).join(', ')}</DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div role="status" className="flex items-center gap-2 py-6 text-sm">
            <Loader2 aria-hidden className="h-5 w-5 animate-spin" /> Cargando almacenes
          </div>
        ) : isError ? (
          <div className="space-y-3">
            <p className="text-sm text-error">No se pudieron cargar los almacenes.</p>
            <Button variant="outline" className="min-h-[44px]" onClick={() => refetch()}>
              Reintentar
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <fieldset className="space-y-2">
              <legend className="sr-only">Almacén</legend>
              {warehouses
                .filter((w) => w.id !== warehouse.id)
                .map((w) => (
                  <Option key={w.id} name="move-out-target" label={w.name} checked={target === w.id} onSelect={() => choose(w.id)} />
                ))}
              {!isDefault && (
                <Option
                  name="move-out-target"
                  label="No lo sé todavía"
                  help={`Sale de ${warehouse.name} y queda en «Artículos sin sitio». Mientras tanto se cuenta en ${general}.`}
                  checked={target === UNKNOWN}
                  onSelect={() => choose(UNKNOWN)}
                />
              )}
            </fieldset>

            {target && withStock.length > 0 && (
              <fieldset className="space-y-2">
                <legend className="mb-2 text-sm font-medium">
                  {withStock.length === 1 ? 'Uno tiene' : `${withStock.length} tienen`} existencias en {warehouse.name}
                </legend>
                <p className="line-clamp-4 text-sm text-[var(--on-surface-variant)]">
                  {withStock
                    .map(
                      (l) =>
                        `${l.productName}: ${l.counts
                          .filter((c) => c.systemQuantity > 0)
                          .map((c) => quantityText(c.systemQuantity, l.unit || 'ud'))
                          .join(' y ')}`,
                    )
                    .join(' · ')}
                </p>
                {targetName && (
                  <Option
                    name="move-out-leftover"
                    label={`Traspasarlas a ${targetName}`}
                    checked={leftover === 'MOVE'}
                    onSelect={() => setLeftover('MOVE')}
                  />
                )}
                <Option
                  name="move-out-leftover"
                  label="Aquí no queda nada"
                  help="Se apunta 0 en este recuento."
                  checked={leftover === 'ZERO'}
                  onSelect={() => setLeftover('ZERO')}
                />
                <Option
                  name="move-out-leftover"
                  label="Dejarlas por ahora"
                  help="Siguen saliendo en esta lista."
                  checked={leftover === 'KEEP'}
                  onSelect={() => setLeftover('KEEP')}
                />
              </fieldset>
            )}

            {target && (
              <p className="text-sm text-[var(--on-surface-variant)]">
                {targetName
                  ? `Los próximos albaranes y ventas usarán ${targetName}.`
                  : 'Puedes elegir su almacén cuando quieras en Dónde se guarda.'}
                {withNegative && ` Lo que ha salido de ${warehouse.name} sin constar se resta de ${targetName ?? general}.`}
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" className="min-h-[44px]" onClick={onClose} disabled={moveOut.isPending}>
            Cancelar
          </Button>
          <Button className="min-h-[44px]" onClick={save} disabled={!target || moveOut.isPending}>
            {moveOut.isPending && <Loader2 aria-hidden className="mr-2 h-4 w-4 animate-spin" />}
            Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
