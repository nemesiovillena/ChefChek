'use client';

import { useMemo, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useRecipeOptions } from '@/hooks/use-recipes';
import { useProductSearch } from '@/hooks/use-product-search';
import type { Product } from '@/hooks/use-products';
import { useCreateServingMeasure, useServingMeasures } from '@/hooks/use-cuiner';
import type { CuinerDishRow } from '@/lib/cuiner-types';
import { formatMeasure, measuresForProduct, needsAvgUnitWeight, needsLitresPerUnit, suggestMeasure, unitCategory } from '@/lib/cuiner-serving-measure-suggestion';
import { inputCls } from './cuiner-link-cell';

export type DishTarget = { recipeId: string } | { productId: string; servingMeasureId: string | null };

type PickedProduct = Pick<Product, 'id' | 'name' | 'referenceUnit' | 'avgUnitWeight'> & {
  category?: { name: string } | null;
};

/** Opción del selector para escribir una cantidad que no está entre las medidas. */
const OTHER = 'other';

/**
 * Segundo paso al enlazar con un artículo: cuánto sale de él en cada venta.
 * Propone la medida que delata el nombre del plato («BARCELO CHUPITO» →
 * Chupito) y solo ofrece medidas compatibles con la unidad del artículo.
 */
function ServingMeasureStep({
  dish,
  product,
  mustChoose,
  onBack,
  onConfirm,
}: {
  dish: Pick<CuinerDishRow, 'producto' | 'nombre'>;
  product: PickedProduct;
  /** La unidad entera sería un disparate (una botella por copa, un kilo por plato). */
  mustChoose: boolean;
  onBack: () => void;
  onConfirm: (servingMeasureId: string | null) => void;
}) {
  const measures = useServingMeasures();
  const createMeasure = useCreateServingMeasure();
  const [amount, setAmount] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const options = useMemo(
    () => measuresForProduct(measures.data ?? [], product.referenceUnit, product.avgUnitWeight),
    [measures.data, product.referenceUnit, product.avgUnitWeight],
  );
  const suggested = useMemo(
    () => suggestMeasure(dish.nombre, options, `${product.name} ${product.category?.name ?? ''}`),
    [dish.nombre, options, product.name, product.category?.name],
  );
  // null = aún no tocado: se usa la sugerencia; '' = 1 unidad entera.
  const [picked, setPicked] = useState<string | null>(null);
  const value = picked ?? suggested?.id ?? '';
  const pending = mustChoose && picked === null && !suggested;
  const weighed = unitCategory(product.referenceUnit) === 'peso';
  const amountUnit = weighed ? 'g' : 'cl';
  const canTypeAmount =
    weighed || unitCategory(product.referenceUnit) === 'volumen' || (product.avgUnitWeight ?? 0) > 0;

  /** Una cantidad suelta se guarda como medida, para poder reutilizarla. */
  async function confirm() {
    if (value !== OTHER) return onConfirm(value || null);
    const quantity = Number(amount.trim().replace(',', '.'));
    if (!(quantity > 0)) return setAmountError(`Escribe los ${weighed ? 'gramos' : 'centilitros'}, por ejemplo 10`);
    const same = (measures.data ?? []).find((m) => m.unit === amountUnit && m.quantity === quantity);
    if (same) return onConfirm(same.id);
    try {
      const created = await createMeasure.mutateAsync({
        name: formatMeasure({ quantity, unit: amountUnit }),
        quantity,
        unit: amountUnit,
        keywords: [],
      });
      onConfirm(created.id);
    } catch (err) {
      setAmountError(err instanceof Error ? err.message : 'No se pudo guardar la cantidad');
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm">
        <span className="font-medium">{product.name}</span>
        <span className="text-text-muted"> · se cuenta en {product.referenceUnit || 'sin unidad'}</span>
      </p>
      <label className="block text-sm font-medium" htmlFor={`measure-${dish.producto}`}>
        ¿Cuánto sale del artículo en cada venta?
      </label>
      {measures.isLoading ? (
        <Loader2 className="h-4 w-4 animate-spin text-text-muted" />
      ) : (
        <select id={`measure-${dish.producto}`} className={inputCls} value={pending ? 'pending' : value} onChange={(e) => setPicked(e.target.value)}>
          {pending && (
            <option value="pending" disabled>
              Elige una cantidad
            </option>
          )}
          <option value="">1 unidad entera ({product.referenceUnit || 'ud'})</option>
          {options.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name} · {formatMeasure(m)}
              {m.id === suggested?.id ? ' (sugerida)' : ''}
            </option>
          ))}
          {canTypeAmount && <option value={OTHER}>Otra cantidad</option>}
        </select>
      )}
      {value === OTHER && (
        <div>
          <label className="block text-sm font-medium" htmlFor={`amount-${dish.producto}`}>
            {weighed ? 'Gramos' : 'Centilitros'} en cada venta
          </label>
          <input
            id={`amount-${dish.producto}`}
            className={`${inputCls} max-w-[10rem]`}
            inputMode="decimal"
            autoFocus
            value={amount}
            aria-invalid={!!amountError}
            aria-describedby={amountError ? `amount-error-${dish.producto}` : undefined}
            onChange={(e) => {
              setAmount(e.target.value);
              setAmountError(null);
            }}
          />
          {amountError && (
            <p id={`amount-error-${dish.producto}`} role="alert" className="mt-1 text-sm text-error">
              {amountError}
            </p>
          )}
        </div>
      )}
      {!measures.isLoading && needsAvgUnitWeight(measures.data ?? [], product.referenceUnit, product.avgUnitWeight) && (
        <p className="text-sm text-warning">
          Para venderlo por piezas (medida en unidades), indica su «Peso medio por pieza» en la ficha del artículo, pestaña Formato y
          precio.
        </p>
      )}
      {!measures.isLoading &&
        needsLitresPerUnit(
          measures.data ?? [],
          dish.nombre,
          `${product.name} ${product.category?.name ?? ''}`,
          product.referenceUnit,
          product.avgUnitWeight,
        ) && (
          <p className="text-sm text-warning">
            Para venderlo por copas, indica los «Litros por unidad» en la ficha del artículo, pestaña Formato y precio. Si no, cada
            venta descontará una unidad entera.
          </p>
        )}
      {!measures.isLoading && options.length === 0 && !canTypeAmount && (
        <p className="text-sm text-text-muted">
          No hay medidas para artículos en {product.referenceUnit || 'esa unidad'}: cada venta descontará 1 unidad entera.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" className="h-11 px-4" disabled={pending || createMeasure.isPending} onClick={confirm}>
          Guardar enlace
        </Button>
        <Button type="button" className="h-11 px-4" variant="ghost" onClick={onBack}>
          Elegir otro artículo
        </Button>
      </div>
    </div>
  );
}

/**
 * Elige la receta (o el artículo de venta directa, p. ej. una bebida) que se
 * descontará del stock cada vez que se venda el plato en el TPV de Cuiner.
 */
export function DishTargetPicker({
  dish,
  initialMode = 'recipe',
  initialProduct = null,
  onPick,
  onCancel,
}: {
  dish: Pick<CuinerDishRow, 'producto' | 'nombre'>;
  initialMode?: 'recipe' | 'product';
  /** Artículo ya decidido: se abre directamente en «cuánto sale». */
  initialProduct?: PickedProduct | null;
  onPick: (target: DishTarget) => void;
  onCancel: () => void;
}) {
  const [mode, setMode] = useState<'recipe' | 'product'>(initialMode);
  const [product, setProduct] = useState<PickedProduct | null>(initialProduct);
  const [filter, setFilter] = useState(dish.nombre.toLowerCase());
  const recipes = useRecipeOptions({ includeInactive: true });
  const products = useProductSearch(300);
  // Al abrir por artículos, el buscador empieza con el nombre del plato.
  const [seeded, setSeeded] = useState(initialMode === 'recipe');
  if (!seeded) {
    setSeeded(true);
    products.setSearch(filter);
  }

  const recipeHits = useMemo(() => {
    const term = filter.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    return (recipes.data ?? [])
      .filter((r) => r.name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(term))
      .slice(0, 20);
  }, [recipes.data, filter]);

  return (
    <div className="space-y-2 rounded-lg border border-primary/30 bg-secondary-container/50 p-3 ">
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap gap-2" role="tablist">
          {(['recipe', 'product'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={mode === m}
              onClick={() => {
                // Cada pestaña guarda su propio texto: al cambiar, se lleva el
                // que ya estaba escrito para no dejar el buscador vacío.
                if (m === mode) return;
                if (m === 'product') products.setSearch(filter);
                else setFilter(products.search);
                setMode(m);
                setProduct(null);
              }}
              className={`min-h-11 rounded-full px-4 text-sm ${mode === m ? 'bg-primary text-primary-foreground' : 'bg-surface-raised text-text-default'}`}
            >
              {m === 'recipe' ? 'Receta de ChefChek' : 'Artículo de ChefChek (venta directa)'}
            </button>
          ))}
        </div>
        <Button type="button" variant="ghost" onClick={onCancel} className="h-11 w-11" aria-label="Cancelar">
          <X className="h-4 w-4" />
        </Button>
      </div>
      {product ? (
        <ServingMeasureStep
          dish={dish}
          product={product}
          mustChoose={product.id === initialProduct?.id || unitCategory(product.referenceUnit) !== 'unidad'}
          onBack={() => setProduct(null)}
          onConfirm={(servingMeasureId) => onPick({ productId: product.id, servingMeasureId })}
        />
      ) : (
        <>
        <input
          className={inputCls}
          autoFocus
          aria-label={mode === 'recipe' ? 'Buscar receta de ChefChek' : 'Buscar artículo de ChefChek'}
          placeholder={mode === 'recipe' ? 'Buscar receta de ChefChek' : 'Buscar artículo de ChefChek'}
          value={mode === 'recipe' ? filter : products.search}
          onChange={(e) => (mode === 'recipe' ? setFilter(e.target.value) : products.setSearch(e.target.value))}
        />
        <ul className="max-h-60 divide-y divide-line-soft overflow-y-auto rounded-md bg-surface-raised">
          {mode === 'recipe'
            ? recipeHits.map((r) => (
                <li key={r.id}>
                  <button type="button" className="min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-secondary-container/60" onClick={() => onPick({ recipeId: r.id })}>
                    {r.name}
                    {r.isActive === false && (
                      <span className="ml-2 rounded-full bg-warning/10 px-2 py-0.5 text-xs font-medium text-warning">
                        Desactivada
                      </span>
                    )}
                  </button>
                </li>
              ))
            : products.products.slice(0, 20).map((p) => (
                <li key={p.id}>
                  <button type="button" className="min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-secondary-container/60" onClick={() => setProduct(p)}>
                    {p.name}
                  </button>
                </li>
              ))}
        </ul>
        {(recipes.isLoading || products.loading) && <Loader2 className="h-4 w-4 animate-spin text-text-muted" />}
        {!recipes.isLoading && mode === 'recipe' && recipeHits.length === 0 && (
          <p className="text-sm text-text-muted">Ninguna receta coincide. Cambia el texto de búsqueda.</p>
        )}
        {!products.loading && mode === 'product' && products.search.trim() && products.products.length === 0 && (
          <p className="text-sm text-text-muted">Ningún artículo coincide.</p>
        )}
        </>
      )}
    </div>
  );
}
