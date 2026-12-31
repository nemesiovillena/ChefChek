'use client';

import { useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useConfirm } from '@/contexts/confirm.context';
import { useNotification } from '@/components/notification-system';
import { resolveErrorMessage } from '@/hooks/use-api';
import {
  useInventoryRecipeCandidates,
  useInventoryRecipeEntries,
  type InventoryRecipeEntry,
  type InventoryRecipeLine,
} from '@/hooks/use-inventory';
import { useFetchPortionOverview } from '@/hooks/use-raciones';
import { useSectionAccess } from '@/features/modules/hooks/use-section-access';
import { formatEuro, formatQuantity } from '@/lib/utils';
import { parseQty, portionsText, recipeEntryText } from '@/lib/inventory-count-units';
import type { CounterMismatch } from './inventory-counter-fix-dialog';

export type CountableRecipe = Pick<InventoryRecipeLine, 'recipeId' | 'recipeName' | 'portionGrams' | 'unitCost'>;

const fieldClass =
  'mt-1 min-h-[44px] w-full rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-base';

interface Props {
  inventoryId: string;
  warehouseName: string;
  recipe: CountableRecipe;
  entries: InventoryRecipeEntry[];
  onClose: () => void;
  /** Recién apuntado, el total contado no es lo que marca el contador de platos. */
  onCounterMismatch: (mismatch: CounterMismatch) => void;
}

/**
 * Contar un plato elaborado por raciones o por kilos. Se enseña qué es una
 * ración (gramos y coste) para no apuntar piezas sueltas como raciones.
 */
export function InventoryRecipeDialog({ inventoryId, warehouseName, recipe, entries, onClose, onCounterMismatch }: Props) {
  const { addEntry, deleteEntry } = useInventoryRecipeEntries(inventoryId);
  const { candidates } = useInventoryRecipeCandidates(inventoryId);
  const confirm = useConfirm();
  const addNotification = useNotification();
  const fetchCounters = useFetchPortionOverview();
  const { canSee } = useSectionAccess();
  const [saving, setSaving] = useState(false);
  const [portionsRaw, setPortionsRaw] = useState('');
  const [kilosRaw, setKilosRaw] = useState('');

  const known = candidates.find((c) => c.recipeId === recipe.recipeId);
  const grams = recipe.portionGrams;
  const portions = parseQty(portionsRaw);
  const kilos = grams ? parseQty(kilosRaw) : null;
  const invalid = portions === undefined || kilos === undefined;
  const empty = portions === null && kilos === null;
  const total = invalid ? 0 : (portions ?? 0) + (grams ? ((kilos ?? 0) * 1000) / grams : 0);

  const already = entries.reduce((sum, e) => sum + e.quantity, 0);
  const elsewhere = known?.elsewhere ?? [];
  // El contador suma todos los sitios: se propone lo que falta por apuntar.
  const counterLeft = Math.max(
    0,
    Math.round(((known?.counterPortions ?? 0) - already - elsewhere.reduce((s, e) => s + e.quantity, 0)) * 100) / 100,
  );

  /**
   * Se compara justo al apuntar: más tarde, las ventas ya habrían bajado el
   * contador y saldría una diferencia que no lo es.
   */
  const findMismatch = async (): Promise<CounterMismatch | null> => {
    if (!canSee('raciones.manage') || known?.counterPortions === null) return null;
    // Lo contado ya está guardado: si esto falla, solo se deja de preguntar.
    const overview = await fetchCounters().catch(() => null);
    const counter = overview?.counters?.find((c) => c.active && c.recipeId === recipe.recipeId);
    if (!counter) return null;
    const counted = [{ warehouse: warehouseName, quantity: already + total }, ...elsewhere];
    const difference = Math.abs(counted.reduce((sum, c) => sum + c.quantity, 0) - counter.available);
    // Pesando nunca sale un número redondo de raciones.
    const weighed = !!kilos || entries.some((e) => e.kilos);
    if (difference < (weighed ? 0.5 : 0.01)) return null;
    return { counter, counted, hasOlderCounts: entries.length > 0 || elsewhere.length > 0 };
  };

  const submit = async () => {
    if (invalid || empty || saving) return;
    setSaving(true);
    try {
      await addEntry.mutateAsync({
        recipeId: recipe.recipeId,
        portions: portions ?? undefined,
        kilos: kilos ?? undefined,
      });
      const mismatch = await findMismatch();
      onClose();
      if (mismatch) {
        // Sin aviso: en el móvil taparía los botones, y la pregunta ya lo dice.
        onCounterMismatch(mismatch);
        return;
      }
      addNotification({
        type: 'success',
        title: 'Recuento apuntado',
        message: `${recipe.recipeName}: ${portionsText(total)}, ${formatEuro(total * recipe.unitCost)}.`,
      });
    } catch (err) {
      setSaving(false);
      addNotification({ type: 'error', title: 'No se apuntó el recuento', message: resolveErrorMessage(err, '') });
    }
  };

  const removeEntry = async (entry: InventoryRecipeEntry) => {
    const ok = await confirm({
      title: 'Borrar recuento',
      description: `Se borra el recuento de ${entry.userName} (${recipeEntryText(entry)}). El total pasa a la suma de los demás.`,
      confirmText: 'Borrar',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await deleteEntry.mutateAsync(entry.id);
    } catch (err) {
      addNotification({ type: 'error', title: 'No se borró el recuento', message: resolveErrorMessage(err, '') });
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-8">{recipe.recipeName}</DialogTitle>
          <DialogDescription>
            {warehouseName} · 1 ración{grams ? ` = ${formatQuantity(Math.round(grams))} g` : ''},{' '}
            {formatEuro(recipe.unitCost)}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {known && (known.counterPortions !== null || elsewhere.length > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div>
                {known.counterPortions !== null && (
                  <p>
                    El contador de platos marca{' '}
                    <strong className="tabular-nums">{formatQuantity(known.counterPortions)}</strong>
                    <span className="block text-xs text-[var(--on-surface-variant)]">
                      Es el total de todos los sitios.
                    </span>
                  </p>
                )}
                {elsewhere.map((e) => (
                  <p key={e.warehouse} className="text-xs text-[var(--on-surface-variant)]">
                    Ya contado en {e.warehouse}: {formatQuantity(e.quantity)}
                  </p>
                ))}
              </div>
              {counterLeft > 0 && (
                <Button
                  variant="outline"
                  className="min-h-[44px]"
                  onClick={() => setPortionsRaw(String(counterLeft).replace('.', ','))}
                >
                  Usar {formatQuantity(counterLeft)}
                </Button>
              )}
            </div>
          )}

          <div className={grams ? 'grid grid-cols-2 gap-3' : ''}>
            <label className="block text-sm">
              <span className="text-[var(--on-surface-variant)]">Raciones</span>
              <input
                autoFocus
                inputMode="decimal"
                value={portionsRaw}
                onChange={(e) => setPortionsRaw(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submit()}
                className={fieldClass}
              />
            </label>
            {grams && (
              <label className="block text-sm">
                <span className="text-[var(--on-surface-variant)]">o kilos ya hechos</span>
                <input
                  inputMode="decimal"
                  value={kilosRaw}
                  onChange={(e) => setKilosRaw(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && submit()}
                  className={fieldClass}
                />
              </label>
            )}
          </div>

          <p className="text-sm" aria-live="polite">
            {invalid ? (
              <span className="text-error">Escribe solo números.</span>
            ) : empty ? (
              <span className="text-[var(--on-surface-variant)]">
                Escribe lo que has contado. Si son piezas sueltas, mira antes cuántas lleva la ración.
              </span>
            ) : (
              <>
                Apuntas <strong className="text-lg tabular-nums">{portionsText(total)}</strong>, que valen{' '}
                {formatEuro(total * recipe.unitCost)}
                {entries.length > 0 && (
                  <span className="text-[var(--on-surface-variant)]">
                    {' '}
                    · total con los demás {portionsText(already + total)}
                  </span>
                )}
              </>
            )}
          </p>

          {entries.length > 0 && (
            <div>
              <p className="mb-1 text-sm text-[var(--on-surface-variant)]">Ya contado</p>
              <ul className="divide-y divide-[var(--outline-variant)] rounded-lg border border-[var(--outline-variant)]">
                {entries.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-2 py-1 pl-3 pr-1 text-sm">
                    <span className="min-w-0">
                      <span className="font-medium">{e.userName}</span>{' '}
                      <span className="tabular-nums">{recipeEntryText(e)}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => removeEntry(e)}
                      disabled={deleteEntry.isPending}
                      aria-label={`Borrar el recuento de ${e.userName}`}
                      className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-error disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 aria-hidden strokeWidth={1.5} className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cerrar
          </Button>
          <Button onClick={submit} disabled={invalid || empty || saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Apuntar recuento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
