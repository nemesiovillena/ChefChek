'use client';

import { useState } from 'react';
import { CookingPot } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { InventoryRecipeLine } from '@/hooks/use-inventory';
import { formatEuro, formatQuantity } from '@/lib/utils';
import { recipeEntryText } from '@/lib/inventory-count-units';
import { InventoryCounterFixDialog, type CounterMismatch } from './inventory-counter-fix-dialog';
import { InventoryRecipeDialog, type CountableRecipe } from './inventory-recipe-dialog';
import { InventoryRecipePicker } from './inventory-recipe-picker';

/** «Ana 12 raciones + 4,5 kilos · Luis 3 raciones»: quién contó y qué escribió. */
const entriesText = (line: InventoryRecipeLine) =>
  line.entries.map((e) => `${e.userName} ${recipeEntryText(e)}`).join(' · ');

interface Props {
  inventoryId: string;
  warehouseName: string;
  lines: InventoryRecipeLine[];
  open: boolean;
}

/**
 * Platos elaborados del recuento, con las mismas tarjetas que los artículos.
 * Salen los ya contados y los que la última vez se contaron en este almacén;
 * el resto se busca. Valen lo que cuesta hacerlos y no mueven stock.
 */
export function InventoryRecipesSection({ inventoryId, warehouseName, lines, open }: Props) {
  const [picking, setPicking] = useState(false);
  const [counting, setCounting] = useState<CountableRecipe | null>(null);
  const [mismatch, setMismatch] = useState<CounterMismatch | null>(null);
  const done = lines.filter((l) => l.counted !== null).length;

  return (
    <section aria-label="Platos elaborados">
      <h3 className="mb-2 flex items-baseline gap-2 border-b border-[var(--outline-variant)] pb-1 pt-1">
        <span className="text-base font-semibold text-primary">Platos elaborados</span>
        {lines.length > 0 && (
          <span className="text-sm text-[var(--on-surface-variant)]">
            {open ? `${done} de ${lines.length} contados` : lines.length}
          </span>
        )}
      </h3>
      {open && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-prose text-sm text-[var(--on-surface-variant)]">
            Lo que ya está hecho y guardado aquí: jarretes, croquetas, tartas, salsas. Vale lo que cuesta hacerlo.
          </p>
          <Button variant="outline" onClick={() => setPicking(true)} className="min-h-[44px] max-sm:w-full">
            <CookingPot aria-hidden strokeWidth={1.5} className="mr-2 h-4 w-4" />
            Contar un elaborado
          </Button>
        </div>
      )}
      {lines.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {lines.map((line) => (
            <RecipeCard key={line.recipeId} line={line} open={open} onOpen={() => setCounting(line)} />
          ))}
        </div>
      )}

      {open && picking && (
        <InventoryRecipePicker
          inventoryId={inventoryId}
          onPick={(recipe) => {
            setPicking(false);
            setCounting(recipe);
          }}
          onClose={() => setPicking(false)}
        />
      )}
      {open && counting && (
        <InventoryRecipeDialog
          key={counting.recipeId}
          inventoryId={inventoryId}
          warehouseName={warehouseName}
          recipe={counting}
          // Se busca en los datos de ahora: tras borrar un recuento, se actualiza.
          entries={lines.find((l) => l.recipeId === counting.recipeId)?.entries ?? []}
          onClose={() => setCounting(null)}
          onCounterMismatch={setMismatch}
        />
      )}
      {mismatch && <InventoryCounterFixDialog mismatch={mismatch} onClose={() => setMismatch(null)} />}
    </section>
  );
}

function RecipeCard({ line, open, onOpen }: { line: InventoryRecipeLine; open: boolean; onOpen: () => void }) {
  const counted = line.counted !== null;
  const cardClass = `flex w-full flex-col rounded-xl border-2 bg-[var(--surface-container-low)] p-3 text-left sm:p-4 border-[var(--outline-variant)] ${counted ? '' : 'border-dashed'}`;
  const body = (
    <>
      <div className="flex min-h-[44px] items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="line-clamp-2 font-semibold leading-snug text-[var(--on-surface)]">{line.recipeName}</div>
          <div className="mt-1 text-xs text-[var(--on-surface-variant)]">
            {!counted && open && 'Sin contar · '}
            {formatEuro(line.unitCost)} la ración
          </div>
          {!counted && open && typeof line.counterPortions === 'number' && (
            <div className="mt-0.5 text-xs text-[var(--on-surface-variant)]">
              El contador marca {formatQuantity(line.counterPortions)}
            </div>
          )}
        </div>
        <div className="shrink-0 text-right">
          <div
            className={`text-2xl font-bold leading-none tabular-nums sm:text-3xl ${counted ? 'text-[var(--on-surface)]' : 'text-[var(--on-surface-variant)]'}`}
          >
            {line.counted === null ? '–' : formatQuantity(line.counted)}
          </div>
          <div className="mt-0.5 text-xs text-[var(--on-surface-variant)]">
            {line.counted === 1 ? 'ración' : 'raciones'}
          </div>
        </div>
      </div>
      {counted && (
        <div className="mt-2 flex items-start justify-between gap-3 text-xs text-[var(--on-surface-variant)]">
          <p className="line-clamp-2 min-w-0">{entriesText(line)}</p>
          <span className="shrink-0">{formatEuro(line.value ?? 0)}</span>
        </div>
      )}
    </>
  );
  // Cerrado: solo se consulta, la tarjeta no abre nada.
  if (!open) return <div className={cardClass}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`${cardClass} cursor-pointer hover:bg-[var(--surface-container-high)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]`}
    >
      {body}
    </button>
  );
}
