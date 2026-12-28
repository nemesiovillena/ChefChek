'use client';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { isBelowZero, type InventoryLine } from '@/hooks/use-inventory';
import { quantityText } from '@/lib/inventory-count-units';

const SHOWN = 5;

interface Props {
  warehouseName: string;
  lines: InventoryLine[];
  /** Qué hará el cierre con lo que sí se ha contado. */
  summary: string;
  onCount: () => void;
  onCloseAnyway: () => void;
  onClose: () => void;
}

/** Aviso al cerrar: hay artículos de los que ha salido más de lo que constaba y nadie los ha contado. */
export function InventoryNegativesDialog({ warehouseName, lines, summary, onCount, onCloseAnyway, onClose }: Props) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-8">
            {lines.length === 1 ? 'Queda 1 por aclarar' : `Quedan ${lines.length} por aclarar`}
          </DialogTitle>
          <DialogDescription>
            Ha salido más de lo que constaba en {warehouseName} y no se han contado. Si cierras así, seguirán en negativo.
          </DialogDescription>
        </DialogHeader>
        <ul className="divide-y divide-[var(--outline-variant)] border-y border-[var(--outline-variant)] text-sm">
          {lines.slice(0, SHOWN).map((l) => (
            <li key={l.productId} className="py-2">
              <span className="block font-medium">{l.productName}</span>
              <span className="text-[var(--on-surface-variant)]">
                Sin constar:{' '}
                {l.counts
                  .filter((c) => isBelowZero(c.systemQuantity))
                  .map((c) => quantityText(-c.systemQuantity, l.unit || 'ud'))
                  .join(' y ')}
              </span>
            </li>
          ))}
        </ul>
        {lines.length > SHOWN && <p className="text-sm">Y {lines.length - SHOWN} más.</p>}
        <p className="text-sm text-[var(--on-surface-variant)]">{summary}</p>
        <DialogFooter>
          <Button variant="outline" className="min-h-[44px]" onClick={onCloseAnyway}>
            Cerrar de todas formas
          </Button>
          <Button className="min-h-[44px]" onClick={onCount}>
            Contar los que faltan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
