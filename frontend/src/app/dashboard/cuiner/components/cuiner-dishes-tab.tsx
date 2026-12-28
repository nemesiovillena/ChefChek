'use client';

import { useState } from 'react';
import { Ban, Link2, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useNotification } from '@/components/notification-system';
import { useCuinerDishes, useDeleteCuinerDishMap, useSetCuinerDishMap } from '@/hooks/use-cuiner';
import { CUINER_DISH_TIPO_LABELS, type CuinerDishTipo } from '@/lib/cuiner-types';
import { formatMeasure } from '@/lib/cuiner-serving-measure-suggestion';
import { DishTargetPicker } from './cuiner-dish-target-picker';
import { CuinerLinkSuggestions } from './cuiner-link-suggestions';
import { CuinerMenuShares } from './cuiner-menu-shares';
import { Pager, inputCls } from './cuiner-link-cell';

const VIEWS = { pending: 'Por enlazar', all: 'Toda la carta', menus: 'En menús' } as const;
type View = keyof typeof VIEWS;

/** `initialSearch`: nombre de la receta cuando se llega desde su chivato «Sin enlazar»; abre la carta filtrada. */
export function CuinerDishesTab({ initialSearch = '' }: { initialSearch?: string }) {
  const [view, setView] = useState<View>(initialSearch ? 'all' : 'pending');
  return (
    <div>
      <div role="group" aria-label="Qué platos ver" className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(VIEWS) as View[]).map((v) => (
          <Button
            key={v}
            type="button"
            variant={v === view ? 'default' : 'outline'}
            aria-pressed={v === view}
            className="h-11 px-4"
            onClick={() => setView(v)}
          >
            {VIEWS[v]}
          </Button>
        ))}
      </div>
      {view === 'pending' && <CuinerLinkSuggestions />}
      {view === 'all' && <AllDishes initialSearch={initialSearch} />}
      {view === 'menus' && <CuinerMenuShares />}
    </div>
  );
}

/** Carta completa: buscar un plato suelto, cambiar su enlace o quitarlo. */
function AllDishes({ initialSearch }: { initialSearch: string }) {
  const notify = useNotification();
  const [tipo, setTipo] = useState<CuinerDishTipo>('P');
  const [draft, setDraft] = useState(initialSearch);
  const [search, setSearch] = useState(initialSearch);
  const [onlyUnmapped, setOnlyUnmapped] = useState(true);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<string | null>(null);
  const { data, isLoading, error } = useCuinerDishes({ tipo, search, onlyUnmapped, page });
  const setMap = useSetCuinerDishMap();
  const deleteMap = useDeleteCuinerDishMap();

  async function save(action: () => Promise<unknown>) {
    try {
      await action();
      setEditing(null);
    } catch (err) {
      notify({ type: 'error', title: 'No se pudo guardar el enlace', message: err instanceof Error ? err.message : '' });
    }
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <select
          className={`${inputCls} max-w-[14rem]`}
          value={tipo}
          onChange={(e) => {
            setTipo(e.target.value as CuinerDishTipo);
            setPage(1);
          }}
        >
          {(Object.keys(CUINER_DISH_TIPO_LABELS) as CuinerDishTipo[]).map((t) => (
            <option key={t} value={t}>
              {CUINER_DISH_TIPO_LABELS[t]}
            </option>
          ))}
        </select>
        <input
          className={`${inputCls} max-w-sm`}
          placeholder="Buscar en la carta de Cuiner"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              setSearch(draft.trim());
              setPage(1);
            }
          }}
          onBlur={() => {
            setSearch(draft.trim());
            setPage(1);
          }}
        />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={onlyUnmapped}
            onChange={(e) => {
              setOnlyUnmapped(e.target.checked);
              setPage(1);
            }}
          />
          Solo sin enlazar
        </label>
      </div>
      <p className="mb-2 text-sm text-text-soft">
        Ordenados por unidades vendidas. Los platos sin enlazar no descuentan stock en ChefChek. Usa «No descontar»
        en platos a 0 € cuyo tamaño va en un extra (ración, doble): enlaza el extra y deja de salir aquí.
      </p>

      {isLoading && <Loader2 className="mx-auto my-8 h-6 w-6 animate-spin text-text-muted" />}
      {error && <p className="text-sm text-error">{error.message}</p>}
      {data && (
        <>
          <ul className="divide-y divide-line-soft">
            {data.items.map((dish) => {
              const key = `${dish.tipo}-${dish.producto}`;
              return (
                <li key={key} className="grid gap-2 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] md:items-center">
                  <div>
                    <p className="font-medium">{dish.nombre}</p>
                    <p className="text-xs text-text-muted">
                      <span className="font-mono">{dish.producto}</span> · {dish.sold.toLocaleString('es-ES')} vendidos
                    </p>
                  </div>
                  {editing === key ? (
                    <DishTargetPicker
                      dish={dish}
                      onCancel={() => setEditing(null)}
                      onPick={(target) =>
                        save(() => setMap.mutateAsync({ tipo: dish.tipo, producto: dish.producto, ...target }))
                      }
                    />
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      {dish.mapped?.kind === 'none' ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-subtle px-3 py-1 text-sm text-text-default">
                          <Ban className="h-3.5 w-3.5" />
                          No descuenta stock
                        </span>
                      ) : dish.mapped ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-3 py-1 text-sm text-success">
                          <Link2 className="h-3.5 w-3.5" />
                          {dish.mapped.kind === 'recipe' ? 'Receta de ChefChek' : 'Artículo de ChefChek'}: {dish.mapped.name}
                          {dish.mapped.kind === 'product' && (
                            <span className="font-medium">
                              {' · '}
                              {dish.mapped.servingMeasure
                                ? `${dish.mapped.servingMeasure.name} ${formatMeasure(dish.mapped.servingMeasure)}`
                                : '1 unidad'}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-sm text-text-muted">Sin enlazar</span>
                      )}
                      <Button type="button" size="sm" variant="outline" onClick={() => setEditing(key)}>
                        {dish.mapped && dish.mapped.kind !== 'none' ? 'Cambiar' : 'Enlazar'}
                      </Button>
                      {dish.mapped?.kind !== 'none' && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          title="Para platos a 0 € cuyo tamaño va en un extra (ración, doble): no descuenta y deja de salir sin enlazar"
                          onClick={() =>
                            save(() => setMap.mutateAsync({ tipo: dish.tipo, producto: dish.producto, noStock: true }))
                          }
                        >
                          No descontar
                        </Button>
                      )}
                      {dish.mapped && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label={dish.mapped.kind === 'none' ? 'Volver a sin enlazar' : 'Quitar enlace'}
                          onClick={() => save(() => deleteMap.mutateAsync({ tipo: dish.tipo, producto: dish.producto }))}
                        >
                          <X className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
            {data.items.length === 0 && (
              <li className="py-6 text-center text-sm text-text-muted">
                {/* La búsqueda exige la frase seguida: el nombre de la receta puede no coincidir con el de la carta. */}
                {search ? `Sin resultados para «${search}». Prueba con una parte del nombre.` : 'Sin resultados.'}
              </li>
            )}
          </ul>
          <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={setPage} />
        </>
      )}
    </div>
  );
}
