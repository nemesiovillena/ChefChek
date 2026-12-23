'use client';

import { useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useInventoryRecipeCandidates, type InventoryRecipeCandidate } from '@/hooks/use-inventory';
import { foldAccents, formatEuro, formatQuantity } from '@/lib/utils';
import { portionsText } from '@/lib/inventory-count-units';

/** Lo que ya se sabe de un elaborado: contador, etiquetas y otros almacenes. */
function knownText(r: InventoryRecipeCandidate): string[] {
  const facts: string[] = [];
  if (r.counterPortions !== null && r.counterPortions > 0) {
    facts.push(`El contador marca ${formatQuantity(r.counterPortions)}`);
  } else if (r.labels > 0) {
    facts.push(
      `${r.labels} ${r.labels === 1 ? 'etiqueta' : 'etiquetas'} sin retirar${r.labelPortions ? `, ${portionsText(r.labelPortions)}` : ''}`,
    );
  }
  for (const e of r.elsewhere) facts.push(`Ya contado en ${e.warehouse}: ${formatQuantity(e.quantity)}`);
  return facts;
}

const isKnown = (r: InventoryRecipeCandidate) => (r.counterPortions ?? 0) > 0 || r.labels > 0;

interface Props {
  inventoryId: string;
  onPick: (recipe: InventoryRecipeCandidate) => void;
  onClose: () => void;
}

/**
 * Elegir qué elaborado se cuenta. De entrada salen los que constan hechos (con
 * contador o etiqueta); al buscar, cualquier receta, también las bases.
 */
export function InventoryRecipePicker({ inventoryId, onPick, onClose }: Props) {
  const { candidates, isLoading, isError, refetch } = useInventoryRecipeCandidates(inventoryId);
  const [search, setSearch] = useState('');
  const [all, setAll] = useState(false);
  const term = foldAccents(search.trim());
  const known = candidates.filter(isKnown);
  const shown = term
    ? candidates.filter((r) => foldAccents(r.recipeName).includes(term))
    : all || known.length === 0
      ? candidates
      : known;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-8">¿Qué elaborado cuentas?</DialogTitle>
          <DialogDescription>
            {!term && !all && known.length > 0
              ? 'Estos constan como hechos por su contador o sus etiquetas.'
              : 'Todas tus recetas, también las bases y salsas.'}
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--on-surface-variant)]"
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar receta"
            aria-label="Buscar receta"
            className="min-h-[44px] w-full rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] py-2 pl-9 pr-3 text-base"
          />
        </div>
        {isLoading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--on-surface-variant)]" aria-label="Cargando recetas" />
          </div>
        ) : isError ? (
          <div className="space-y-3 py-6 text-center text-sm text-[var(--on-surface-variant)]">
            <p>No se pudieron cargar las recetas.</p>
            <Button variant="outline" onClick={() => refetch()} className="min-h-[44px]">
              Volver a intentarlo
            </Button>
          </div>
        ) : shown.length === 0 ? (
          <p className="py-6 text-center text-sm text-[var(--on-surface-variant)]">
            {term ? 'Ninguna receta coincide con la búsqueda.' : 'Todavía no hay recetas. Créalas en Cocina → Recetas.'}
          </p>
        ) : (
          <ul className="min-h-0 flex-1 divide-y divide-[var(--outline-variant)] overflow-y-auto rounded-lg border border-[var(--outline-variant)]">
            {shown.map((r) => (
              <li key={r.recipeId}>
                <button
                  type="button"
                  onClick={() => onPick(r)}
                  className="flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-[var(--surface-container-high)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--primary)]"
                >
                  <span className="min-w-0">
                    <span className="block font-medium">{r.recipeName}</span>
                    {knownText(r).map((t) => (
                      <span key={t} className="block text-xs text-[var(--on-surface-variant)]">
                        {t}
                      </span>
                    ))}
                  </span>
                  <span className="shrink-0 text-xs text-[var(--on-surface-variant)]">{formatEuro(r.unitCost)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {!term && !all && known.length > 0 && (
          <Button variant="outline" onClick={() => setAll(true)} className="min-h-[44px]">
            Ver todas las recetas ({candidates.length})
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
