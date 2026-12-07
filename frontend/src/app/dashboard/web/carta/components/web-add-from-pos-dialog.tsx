'use client';

import { useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  formatWebPrice,
  useAddDishesFromPos,
  usePosCatalog,
  usePosFamilies,
  useSaveWebCategory,
  useSetFamilyExcluded,
  type WebCategory,
} from '@/hooks/use-web-carta';
import { categoryOptions } from './web-dish-sheet';
import { errorMessage, hintCls, pillCls, primaryBtnCls, bareInputCls, searchBoxCls } from './web-carta-styles';

const NEW_CATEGORY = '__nueva__';

/**
 * Elegir platos del catálogo del TPV para la web. Por defecto solo lo vendido
 * en 90 días, sin las familias excluidas ni lo que ya está en la web. Se
 * añaden ocultos, para revisarlos antes de encenderlos.
 */
export function WebAddFromPosDialog({ categories, onClose }: { categories: WebCategory[]; onClose: () => void }) {
  const notify = useNotification();
  const [q, setQ] = useState('');
  const [sold90, setSold90] = useState(true);
  const [hideExcluded, setHideExcluded] = useState(true);
  const [showInWeb, setShowInWeb] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const options = categoryOptions(categories);
  const [categoryId, setCategoryId] = useState(options[0]?.id ?? NEW_CATEGORY);
  const [newCategory, setNewCategory] = useState('');
  const [familyToExclude, setFamilyToExclude] = useState('');

  const catalog = usePosCatalog({
    q: q.trim() || undefined,
    soldWithinDays: sold90 ? 90 : undefined,
    includeExcludedFamilies: !hideExcluded,
    includeInWeb: showInWeb,
  });
  const families = usePosFamilies();
  const setExcluded = useSetFamilyExcluded();
  const add = useAddDishesFromPos();
  const saveCategory = useSaveWebCategory();
  const excluded = families.data?.filter((f) => f.excluded) ?? [];
  const rows = catalog.data ?? [];

  const toggle = (id: string) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  async function excludeFamily(source: string, family: string, value: boolean) {
    try {
      await setExcluded.mutateAsync({ source, family, excluded: value });
      setFamilyToExclude('');
    } catch (err) {
      notify({ type: 'error', title: 'No se ha cambiado', message: errorMessage(err) });
    }
  }

  async function handleAdd() {
    try {
      let target = categoryId;
      if (target === NEW_CATEGORY) {
        target = (await saveCategory.mutateAsync({ name: newCategory.trim() })).id;
      }
      // Ya en la web: se puede añadir otra vez (p. ej. a otra categoría), pero no se selecciona solo.
      await add.mutateAsync({ categoryId: target, posProductIds: selected });
      notify({
        type: 'success',
        title: `${selected.length} ${selected.length === 1 ? 'plato añadido' : 'platos añadidos'}`,
        message: 'Están ocultos: ponles nombre, foto y alérgenos y enciéndelos.',
      });
      onClose();
    } catch (err) {
      notify({ type: 'error', title: 'No se han añadido', message: errorMessage(err) });
    }
  }

  const pending = add.isPending || saveCategory.isPending;
  const canAdd = selected.length > 0 && (categoryId !== NEW_CATEGORY || newCategory.trim().length > 0);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90vh] w-[calc(100vw-2rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="p-5">
          <DialogTitle>Añadir platos desde el TPV</DialogTitle>
          <DialogDescription>
            {sold90 ? 'Solo lo vendido en los últimos 90 días. ' : ''}
            {catalog.data ? `${rows.length} en la lista.` : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2 px-5 pb-4">
          <label className={`min-w-[240px] flex-1 ${searchBoxCls}`}>
            <Search className="h-4 w-4 text-[var(--on-surface-variant)]" strokeWidth={1.5} aria-hidden />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Nombre, código o familia"
              aria-label="Buscar en el catálogo del TPV"
              className={bareInputCls}
            />
          </label>
          <label className={pillCls(sold90)}>
            <input type="checkbox" checked={sold90} onChange={(e) => setSold90(e.target.checked)} className="accent-[var(--primary)]" />
            Vendidos en 90 días
          </label>
          <label className={pillCls(hideExcluded)}>
            <input type="checkbox" checked={hideExcluded} onChange={(e) => setHideExcluded(e.target.checked)} className="accent-[var(--primary)]" />
            Ocultar familias excluidas
          </label>
          <label className={pillCls(showInWeb)}>
            <input type="checkbox" checked={showInWeb} onChange={(e) => setShowInWeb(e.target.checked)} className="accent-[var(--primary)]" />
            Mostrar los que ya están en la web
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--outline-variant)] bg-[var(--surface-container-low)] px-5 py-3">
          <span className={hintCls}>Familias que nunca van a la web:</span>
          {excluded.length === 0 && <span className={hintCls}>ninguna.</span>}
          {excluded.map((f) => (
            <span key={`${f.source}:${f.family}`} className="inline-flex h-8 items-center gap-1 rounded-full bg-[var(--surface-container-highest)] pl-3 pr-1 text-sm">
              {f.family}
              <button
                type="button"
                onClick={() => void excludeFamily(f.source, f.family, false)}
                aria-label={`Volver a ofrecer la familia ${f.family}`}
                className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--surface-container-high)]"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            </span>
          ))}
          <select
            value={familyToExclude}
            onChange={(e) => {
              const f = families.data?.find((x) => `${x.source}:${x.family}` === e.target.value);
              if (f) void excludeFamily(f.source, f.family, true);
              else setFamilyToExclude('');
            }}
            aria-label="Excluir una familia"
            className="h-8 rounded-full border border-dashed border-[var(--outline)] bg-transparent px-3 text-sm"
          >
            <option value="">+ Excluir familia</option>
            {families.data
              ?.filter((f) => !f.excluded)
              .map((f) => (
                <option key={`${f.source}:${f.family}`} value={`${f.source}:${f.family}`}>
                  {f.family} ({f.count})
                </option>
              ))}
          </select>
        </div>

        <div className="min-h-0 flex-1 overflow-auto border-t border-[var(--outline-variant)]">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="sticky top-0 bg-[var(--surface-container)] text-left text-xs uppercase tracking-wide text-[var(--on-surface-variant)]">
              <tr>
                <th className="w-12 px-5 py-2">
                  <span className="sr-only">Seleccionar</span>
                </th>
                <th className="px-2 py-2">Código</th>
                <th className="px-2 py-2">Nombre en el TPV</th>
                <th className="px-2 py-2">Familia</th>
                <th className="px-2 py-2 text-right">Precio mesas</th>
                <th className="px-5 py-2">Última venta</th>
              </tr>
            </thead>
            <tbody>
              {catalog.isLoading && (
                <tr>
                  <td colSpan={6} className={`px-5 py-4 ${hintCls}`}>
                    Cargando el catálogo…
                  </td>
                </tr>
              )}
              {catalog.data && rows.length === 0 && (
                <tr>
                  <td colSpan={6} className={`px-5 py-4 ${hintCls}`}>
                    Nada con estos filtros.
                  </td>
                </tr>
              )}
              {rows.map((p) => (
                <tr key={p.id} className="border-t border-[var(--outline-variant)]">
                  <td className="px-5 py-2">
                    <input
                      type="checkbox"
                      checked={selected.includes(p.id)}
                      onChange={() => toggle(p.id)}
                      aria-label={`Seleccionar ${p.name}`}
                      className="h-5 w-5 accent-[var(--primary)]"
                    />
                  </td>
                  <td className="px-2 py-2 tabular-nums text-[var(--on-surface-variant)]">{p.code}</td>
                  <td className="px-2 py-2 font-medium">
                    {p.name}
                    {p.inWeb && <span className={`ml-2 text-xs font-normal ${hintCls}`}>ya en la web</span>}
                  </td>
                  <td className={`px-2 py-2 ${hintCls}`}>{p.family?.replaceAll('-', ' › ') ?? '—'}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{formatWebPrice(p.price, p.byWeight)}</td>
                  <td className={`px-5 py-2 ${hintCls}`}>
                    {p.lastSoldAt ? new Date(p.lastSoldAt).toLocaleDateString('es-ES') : 'Nunca'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--outline-variant)] bg-[var(--surface-container-low)] px-5 py-4">
          <span className="text-sm">
            {selected.length} {selected.length === 1 ? 'seleccionado' : 'seleccionados'}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="add-pos-category" className={hintCls}>
              Añadir a la categoría
            </label>
            <select
              id="add-pos-category"
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="h-11 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 text-base"
            >
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
              <option value={NEW_CATEGORY}>Nueva categoría…</option>
            </select>
            {categoryId === NEW_CATEGORY && (
              <input
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="Nombre de la categoría"
                aria-label="Nombre de la categoría nueva"
                maxLength={80}
                className="h-11 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 text-base"
              />
            )}
            <button type="button" className={primaryBtnCls} disabled={!canAdd || pending} onClick={() => void handleAdd()}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              Añadir a la web
            </button>
          </div>
        </div>
        <p className={`border-t border-[var(--outline-variant)] px-5 py-3 ${hintCls}`}>
          Se añaden ocultos y con el nombre del TPV en formato normal. Luego les pones nombre web, foto y alérgenos y los
          enciendes. Para un plato con ración y doble, añade la ración y enlaza el doble en su ficha.
        </p>
      </DialogContent>
    </Dialog>
  );
}
