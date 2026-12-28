'use client';

import { useMemo, useState } from 'react';
import { Loader2, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useNotification } from '@/components/notification-system';
import { useCuinerMenus, useDeleteCuinerMenuShare, useSetCuinerMenuShare } from '@/hooks/use-cuiner';
import { useRecipeOptions } from '@/hooks/use-recipes';
import type { CuinerMenu, CuinerMenuDish } from '@/lib/cuiner-types';
import { inputCls } from './cuiner-link-cell';

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

function ShareForm({
  dish,
  saving,
  onSave,
  onCancel,
}: {
  dish: CuinerMenuDish;
  saving: boolean;
  onSave: (recipeId: string, people: number) => void;
  onCancel: () => void;
}) {
  const recipes = useRecipeOptions({ includeInactive: true });
  const [recipe, setRecipe] = useState(dish.share?.recipe ?? dish.usualRecipe);
  const [search, setSearch] = useState('');
  const [people, setPeople] = useState(dish.share ? String(dish.share.people).replace('.', ',') : '');
  const [error, setError] = useState('');
  const id = `share-${dish.producto}`;
  const hits = useMemo(
    () => (recipes.data ?? []).filter((r) => plain(r.name).includes(plain(search))).slice(0, 20),
    [recipes.data, search],
  );

  return (
    <form
      className="space-y-3 rounded-lg border border-primary/30 bg-secondary-container/50 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const value = Number(people.trim().replace(',', '.'));
        if (!recipe) return setError('Elige la receta que sale a la mesa');
        if (!(value >= 0.1 && value <= 1000)) return setError('Escribe para cuántas personas es, por ejemplo 4');
        onSave(recipe.id, value);
      }}
    >
      {recipe ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span>
            Receta: <span className="font-medium">{recipe.name}</span>
          </span>
          <Button type="button" variant="ghost" className="h-11 px-3" onClick={() => setRecipe(null)}>
            Elegir otra receta
          </Button>
        </div>
      ) : (
        <div>
          <label className="block text-sm font-medium" htmlFor={`${id}-recipe`}>
            Receta que sale a la mesa
          </label>
          <input
            id={`${id}-recipe`}
            className={inputCls}
            autoFocus
            placeholder="Buscar receta de ChefChek"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <ul className="mt-2 max-h-60 divide-y divide-line-soft overflow-y-auto rounded-md bg-surface-raised">
            {hits.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  className="min-h-11 w-full px-3 py-2 text-left text-sm hover:bg-secondary-container/60"
                  onClick={() => {
                    setRecipe({ id: r.id, name: r.name });
                    setError('');
                  }}
                >
                  {r.name}
                </button>
              </li>
            ))}
          </ul>
          {recipes.isLoading && <Loader2 className="mt-2 h-4 w-4 animate-spin text-text-muted" />}
          {recipes.error && <p className="mt-2 text-sm text-error">No se han podido cargar las recetas.</p>}
          {recipes.data && hits.length === 0 && (
            <p className="mt-2 text-sm text-text-muted">Ninguna receta coincide. Cambia el texto de búsqueda.</p>
          )}
        </div>
      )}
      <div>
        <label className="block text-sm font-medium" htmlFor={`${id}-people`}>
          Una ración es para cuántas personas
        </label>
        <input
          id={`${id}-people`}
          className={`${inputCls} max-w-[10rem]`}
          inputMode="decimal"
          value={people}
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => {
            setPeople(e.target.value);
            setError('');
          }}
        />
        {error && (
          <p id={`${id}-error`} role="alert" className="mt-1 text-sm text-error">
            {error}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="h-11 px-4" disabled={saving}>
          Guardar reparto
        </Button>
        <Button type="button" variant="ghost" className="h-11 px-4" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function shareText({ share, usualRecipe }: CuinerMenuDish): string {
  if (!share) return usualRecipe ? `1 ración por persona de ${usualRecipe.name}` : 'Sin reparto: descuenta como en la carta';
  if (share.people === 1) return `1 ración por persona de ${share.recipe.name}`;
  return `1 ración cada ${share.people.toLocaleString('es-ES')} personas de ${share.recipe.name}`;
}

/**
 * Platos de cada menú y para cuántas personas es cada ración: Cuiner manda uno
 * por comensal aunque se ponga al centro de la mesa.
 */
export function CuinerMenuShares() {
  const notify = useNotification();
  const { data, isLoading, error } = useCuinerMenus();
  const setShare = useSetCuinerMenuShare();
  const removeShare = useDeleteCuinerMenuShare();
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  const menuKey = (m: CuinerMenu) => `${m.tipo}-${m.producto}`;
  const menu = data?.find((m) => menuKey(m) === selected) ?? data?.[0];

  async function save(action: () => Promise<unknown>) {
    try {
      await action();
      setEditing(null);
    } catch (err) {
      notify({ type: 'error', title: 'No se pudo guardar el reparto', message: err instanceof Error ? err.message : '' });
    }
  }

  if (isLoading) return <Loader2 className="mx-auto my-8 h-6 w-6 animate-spin text-text-muted" />;
  if (error) return <p className="text-sm text-error">{error.message}</p>;
  if (!menu)
    return <p className="py-6 text-sm text-text-muted">No se ha vendido ningún menú con platos en los últimos 90 días.</p>;

  return (
    <div>
      <label className="block text-sm font-medium" htmlFor="cuiner-menu">
        Menú
      </label>
      <select
        id="cuiner-menu"
        className={`${inputCls} mb-3 max-w-sm`}
        value={menuKey(menu)}
        onChange={(e) => {
          setSelected(e.target.value);
          setEditing(null);
        }}
      >
        {data?.map((m) => (
          <option key={menuKey(m)} value={menuKey(m)}>
            {m.nombre}
          </option>
        ))}
      </select>
      <p className="mb-2 max-w-3xl text-sm text-text-soft">
        Cuiner cuenta un plato por comensal aunque se comparta. Di para cuántas personas es cada ración y el stock restará
        solo esa parte. Lo que se pide fuera del menú no cambia.
      </p>
      <ul className="divide-y divide-line-soft">
        {menu.dishes.map((dish) => {
          const key = { menuTipo: menu.tipo, menuProducto: menu.producto, producto: dish.producto };
          return (
            <li key={dish.producto} className="grid gap-2 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] md:items-center">
              <div>
                <p className="font-medium">{dish.nombre}</p>
                <p className="text-xs text-text-muted">
                  <span className="font-mono">{dish.producto}</span> · {dish.served.toLocaleString('es-ES')} comensales en 90 días
                </p>
              </div>
              {editing === dish.producto ? (
                <ShareForm
                  dish={dish}
                  saving={setShare.isPending}
                  onCancel={() => setEditing(null)}
                  onSave={(recipeId, people) => save(() => setShare.mutateAsync({ ...key, recipeId, people }))}
                />
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`inline-flex items-center gap-1.5 text-sm ${dish.share ? 'font-medium text-success' : 'text-text-muted'}`}>
                    {dish.share && <Users className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />}
                    {shareText(dish)}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 px-4"
                    aria-label={`${dish.share ? 'Cambiar' : 'Poner'} reparto de ${dish.nombre}`}
                    onClick={() => setEditing(dish.producto)}
                  >
                    {dish.share ? 'Cambiar' : 'Poner reparto'}
                  </Button>
                  {dish.share && (
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-11 px-4"
                      aria-label={`Quitar reparto de ${dish.nombre}`}
                      disabled={removeShare.isPending}
                      onClick={() => save(() => removeShare.mutateAsync(key))}
                    >
                      Quitar
                    </Button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
