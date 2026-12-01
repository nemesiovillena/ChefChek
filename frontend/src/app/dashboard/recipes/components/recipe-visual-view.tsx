'use client';

import Image from 'next/image';
import RecipeCaptureNotes from './recipe-capture-notes';
import { X, Printer, Clock, Thermometer, Wrench, ChefHat, Users } from 'lucide-react';
import { Recipe } from '@/hooks/use-recipes';
import { formatUnitSymbol } from '@/lib/unit-symbols';
import { parseSteps } from './elaboration-step-editor';
import AllergenBadge from '@/components/shared/allergen-badge';

interface AllergenLite {
  name: string;
  icon?: string;
}

interface RecipeVisualViewProps {
  recipe: Recipe;
  allergenById: Map<number, AllergenLite>;
  isPrinting: boolean;
  onPrint: () => void;
  onClose: () => void;
}

/**
 * Vista de receta a pantalla completa: imagen, ingredientes y pasos de
 * elaboración con su equipo/tiempo/temperatura. Solo lectura — el PDF
 * (icono imprimir) sigue siendo el mismo que ya generaba "Ver receta".
 */
export default function RecipeVisualView({ recipe, allergenById, isPrinting, onPrint, onClose }: RecipeVisualViewProps) {
  const steps = parseSteps(recipe.elaboration).filter((s) => s.description.trim());

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Receta: ${recipe.name}`}
      className="fixed inset-0 z-50 overflow-y-auto bg-black/50"
    >
      <div className="mx-auto min-h-full w-full max-w-5xl bg-[var(--surface-container-high)] md:my-6 md:overflow-hidden md:rounded-[28px] md:shadow-[0_8px_32px_-4px_rgba(0,0,0,0.25)] lg:max-w-6xl xl:max-w-[1320px]">
        {/* Hero */}
        <div className="relative h-56 w-full sm:h-72 md:h-80 xl:h-[26rem]">
          {recipe.imageUrl ? (
            <Image src={recipe.imageUrl} alt={recipe.name} fill sizes="(min-width: 1280px) 1320px, (min-width: 768px) 896px, 100vw" className="object-cover" priority />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[linear-gradient(135deg,var(--tonal-2),var(--surface-container-highest))]">
              <ChefHat className="h-16 w-16 text-[var(--on-surface-variant)] opacity-40" />
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />

          {/* Colores fijos a propósito: van sobre la foto, que no cambia con el tema. */}
          <div className="absolute right-3 top-3 flex gap-2">
            <button
              type="button"
              onClick={onPrint}
              disabled={isPrinting}
              title="Imprimir receta"
              aria-label="Imprimir receta"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#1f2937] shadow-sm hover:bg-white disabled:opacity-50 disabled:cursor-wait transition-colors"
            >
              <Printer className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Cerrar"
              aria-label="Cerrar"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#1f2937] shadow-sm hover:bg-white transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="absolute inset-x-0 bottom-0 p-5 sm:p-6">
            <h2 className="text-2xl font-bold text-white drop-shadow-sm sm:text-3xl">{recipe.name}</h2>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-white/90">
              <span className="inline-flex items-center gap-1">
                <Users className="h-3.5 w-3.5" />
                {Number(recipe.portions.toFixed(2))} raciones
                {recipe.portionSize ? ` · ${Number(recipe.portionSize.toFixed(2))} g/ud` : ''}
              </span>
              {recipe.categories?.map((cat) => (
                <span key={cat.categoryId} className="rounded-full bg-surface-raised/20 px-2 py-0.5 text-xs font-medium">
                  {cat.categoryName}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* pb-28: el menú móvil fijo (h-16, dashboard/layout.tsx) tapa el final
            del contenido en este overlay a pantalla completa — mismo margen
            que usa el wrapper de página normal para no repetir el problema. */}
        <div className="p-5 pb-28 sm:p-6 sm:pb-28 md:p-8 md:pb-8 xl:p-10 xl:pb-10">
          {recipe.description && (
            <p className="mb-6 whitespace-pre-line text-base text-[var(--on-surface-variant)] xl:max-w-3xl">{recipe.description}</p>
          )}
          {(recipe.notes || recipe.sourceUrl) && (
            <div className="mb-6 xl:max-w-3xl">
              <RecipeCaptureNotes notes={recipe.notes ?? ''} sourceUrl={recipe.sourceUrl} />
            </div>
          )}

          {recipe.allergens.length > 0 && (
            <div className="mb-6 flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-4 py-3">
              <span className="text-sm font-medium text-[var(--on-surface)]">Alérgenos:</span>
              {recipe.allergens.map((id) => (
                <AllergenBadge key={id} id={id} allergen={allergenById.get(id)} />
              ))}
            </div>
          )}

          <div className="grid gap-8 md:grid-cols-[280px_1fr] xl:grid-cols-[340px_1fr] xl:gap-12">
            <aside className="md:sticky md:top-6 md:self-start">
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-[var(--on-surface-variant)]">
                Ingredientes
              </h3>
              {recipe.ingredients.length === 0 ? (
                <p className="text-sm text-[var(--outline)]">Sin ingredientes</p>
              ) : (
                <ul className="space-y-2">
                  {recipe.ingredients.map((ing, i) => (
                    <li
                      key={`${ing.productId}-${i}`}
                      className="flex items-baseline justify-between gap-3 border-b border-[var(--outline-variant)] pb-2 text-sm last:border-0 md:text-base"
                    >
                      <span className="text-[var(--on-surface)]">
                        <span className="lowercase">{ing.productName || 'Sin nombre'}</span>
                        {ing.note && (
                          <span className="block text-xs text-[var(--on-surface-variant)]">{ing.note}</span>
                        )}
                      </span>
                      <span className="flex-shrink-0 font-medium text-[var(--on-surface-variant)]">
                        {ing.quantity} {formatUnitSymbol(ing.unit)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              {recipe.subRecipes && recipe.subRecipes.length > 0 && (
                <>
                  <h3 className="mb-3 mt-6 text-sm font-semibold uppercase tracking-wide text-[var(--on-surface-variant)]">
                    Sub-recetas
                  </h3>
                  <ul className="space-y-2">
                    {recipe.subRecipes.map((sub) => (
                      <li
                        key={sub.id}
                        className="flex items-baseline justify-between gap-3 border-b border-[var(--outline-variant)] pb-2 text-sm last:border-0 md:text-base"
                      >
                        <span className="text-[var(--on-surface)]">
                          <span className="lowercase">{sub.subRecipeName}</span>
                          {sub.note && (
                            <span className="block text-xs text-[var(--on-surface-variant)]">{sub.note}</span>
                          )}
                        </span>
                        <span className="flex-shrink-0 font-medium text-[var(--on-surface-variant)]">
                          {sub.quantity} {formatUnitSymbol(sub.unit)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </aside>

            <div>
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-[var(--on-surface-variant)]">
                Elaboración
              </h3>
              {steps.length === 0 ? (
                <p className="text-sm text-[var(--outline)]">Sin pasos de elaboración</p>
              ) : (
                <ol className="space-y-4">
                  {steps.map((step, i) => (
                    <li
                      key={i}
                      className="flex gap-4 rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-4"
                    >
                      <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-sm font-bold text-[var(--primary-foreground)]">
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm text-[var(--on-surface)] md:text-base">{step.description}</p>
                        {(step.equipment || step.time || step.temperature) && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {step.equipment && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--secondary-container)] px-2 py-0.5 text-xs font-medium text-[var(--on-surface-variant)]">
                                <Wrench className="h-3 w-3" />
                                {step.equipment}
                              </span>
                            )}
                            {step.time && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--secondary-container)] px-2 py-0.5 text-xs font-medium text-[var(--on-surface-variant)]">
                                <Clock className="h-3 w-3" />
                                {step.time}
                              </span>
                            )}
                            {step.temperature && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--secondary-container)] px-2 py-0.5 text-xs font-medium text-[var(--on-surface-variant)]">
                                <Thermometer className="h-3 w-3" />
                                {step.temperature}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
