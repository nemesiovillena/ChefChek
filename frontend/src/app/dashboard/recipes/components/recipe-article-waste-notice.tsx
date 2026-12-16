'use client';

import { TriangleAlert } from 'lucide-react';

/** Lo mínimo de una línea de ingrediente para saber si cambia la merma del artículo. */
interface IngredientWasteFields {
  productId: string;
  productName?: string;
  wastePercentage?: number | null;
  wastePercentageOverride?: number | null;
}

export interface ArticleWasteChange {
  productId: string;
  name: string;
  from: number;
  to: number;
}

/**
 * Mermas escritas en la receta que, al guardar, cambian el artículo. La merma es
 * una sola por artículo (rige el coste de todas sus recetas), así que cualquier
 * valor distinto del actual se graba en el artículo, no solo en esta receta.
 */
export function findArticleWasteChanges(ingredients: IngredientWasteFields[]): ArticleWasteChange[] {
  const changes = new Map<string, ArticleWasteChange>();
  for (const ing of ingredients) {
    const to = ing.wastePercentageOverride;
    if (!ing.productId || to === undefined || to === null || Number.isNaN(to)) continue;
    const from = ing.wastePercentage ?? 0;
    if (to === from) continue;
    changes.set(ing.productId, { productId: ing.productId, name: ing.productName || 'Artículo', from, to });
  }
  return [...changes.values()];
}

const formatPercent = (value: number) => `${value.toLocaleString('es-ES', { maximumFractionDigits: 2 })} %`;

/** Una línea por artículo: «Patata agria: 5 % → 8 %». */
export function ArticleWasteChangeList({ changes }: { changes: ArticleWasteChange[] }) {
  return (
    <ul className="mt-2 space-y-1">
      {changes.map((change) => (
        <li key={change.productId}>
          <span className="font-medium">{change.name}</span>: {formatPercent(change.from)} → {formatPercent(change.to)}
        </li>
      ))}
    </ul>
  );
}

/**
 * Aviso visible bajo los ingredientes. Antes solo lo decía el `title` del campo,
 * que no se ve en tablet ni en móvil.
 */
export default function RecipeArticleWasteNotice({ changes }: { changes: ArticleWasteChange[] }) {
  if (changes.length === 0) return null;

  return (
    <div role="status" className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-on-surface">
      <p className="flex items-center gap-2 font-medium text-warning">
        <TriangleAlert aria-hidden className="h-4 w-4 shrink-0" />
        Al guardar cambiará la merma del artículo en todas sus recetas
      </p>
      <ArticleWasteChangeList changes={changes} />
    </div>
  );
}
