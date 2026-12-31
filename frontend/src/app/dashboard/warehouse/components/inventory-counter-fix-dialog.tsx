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
import { useRecountPortions, type PortionCounter } from '@/hooks/use-raciones';
import { formatQuantity } from '@/lib/utils';
import { parseQty, portionsText } from '@/lib/inventory-count-units';

export interface CounterMismatch {
  counter: PortionCounter;
  /** Raciones contadas en cada almacén, empezando por el del inventario. */
  counted: { warehouse: string; quantity: number }[];
  /** Hay recuentos de antes: desde entonces se ha podido vender alguna. */
  hasOlderCounts: boolean;
}

/**
 * Lo contado no coincide con el contador de platos. El contador suma todos los
 * sitios y el inventario solo cuenta uno, así que la cifra se propone y la
 * persona la confirma: nunca se corrige sola.
 */
export function InventoryCounterFixDialog({ mismatch, onClose }: { mismatch: CounterMismatch; onClose: () => void }) {
  const { counter, counted, hasOlderCounts } = mismatch;
  const recount = useRecountPortions();
  const addNotification = useNotification();
  const proposed = Math.round(counted.reduce((sum, c) => sum + c.quantity, 0) * 100) / 100;
  const [raw, setRaw] = useState(String(proposed).replace('.', ','));
  const actual = parseQty(raw);
  const valid = typeof actual === 'number' && actual !== counter.available;
  // Los que se cargan en el TPV no se pueden corregir desde ChefChek.
  const onlyInCuiner = counter.loadSource === 'TPV';

  const submit = async () => {
    if (!valid || recount.isPending) return;
    try {
      await recount.mutateAsync({ id: counter.id, actual, reason: `Inventario de ${counted[0].warehouse}` });
      addNotification({
        type: 'success',
        title: 'Contador corregido',
        message: `${counter.name}: ${portionsText(actual)}.`,
      });
      onClose();
    } catch (err) {
      addNotification({ type: 'error', title: 'No se corrigió el contador', message: resolveErrorMessage(err, '') });
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !recount.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-8">
            {onlyInCuiner ? 'El contador no coincide' : '¿Corregir el contador de platos?'}
          </DialogTitle>
          <DialogDescription>{counter.name}. El recuento ya está apuntado en el inventario.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <dl className="divide-y divide-[var(--outline-variant)] rounded-lg border border-[var(--outline-variant)] text-sm">
            <Row label="El contador marca" value={counter.available} />
            {counted.map((c, i) => (
              <Row key={i} label={`Contado en ${c.warehouse}`} value={c.quantity} />
            ))}
          </dl>

          {onlyInCuiner ? (
            <p className="text-sm">Este plato se carga en el Contador de platos de Cuiner. Corrígelo allí.</p>
          ) : (
            <>
              <label className="block text-sm">
                <span className="text-[var(--on-surface-variant)]">Raciones que hay en total</span>
                <input
                  autoFocus
                  inputMode="decimal"
                  value={raw}
                  onChange={(e) => setRaw(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => e.key === 'Enter' && submit()}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-base"
                />
              </label>
              {actual === undefined && (
                <p role="alert" className="text-sm text-error">
                  Escribe solo números.
                </p>
              )}
              <div className="space-y-1 text-sm text-[var(--on-surface-variant)]">
                <p>El contador suma todos los sitios. Si hay más en otro congelador o cámara, añádelas.</p>
                {hasOlderCounts && <p>Si se ha vendido alguna después de contarla, réstala.</p>}
                {counter.loadSource === 'BOTH' && <p>Se cambia también en Cuiner.</p>}
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          {onlyInCuiner ? (
            <Button className="min-h-[44px]" onClick={onClose}>Entendido</Button>
          ) : (
            <>
              <Button variant="ghost" className="min-h-[44px]" onClick={onClose} disabled={recount.isPending}>
                Dejarlo como está
              </Button>
              <Button className="min-h-[44px]" onClick={submit} disabled={!valid || recount.isPending}>
                {recount.isPending && <Loader2 aria-hidden className="mr-2 h-4 w-4 animate-spin" />}
                {typeof actual === 'number' ? `Corregir a ${formatQuantity(actual)}` : 'Corregir'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2">
      <dt className="min-w-0 text-[var(--on-surface-variant)]">{label}</dt>
      <dd className="shrink-0 font-semibold tabular-nums">{formatQuantity(value)}</dd>
    </div>
  );
}
