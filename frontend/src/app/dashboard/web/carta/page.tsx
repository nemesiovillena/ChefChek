'use client';

import { useState } from 'react';
import { FolderTree, Languages, Loader2, Plus, Search } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { useAuth } from '@/contexts/auth.context';
import {
  useReorderWebDishes,
  useSaveWebDish,
  useTranslateMissing,
  useWebCategories,
  useWebDishes,
  type WebDish,
} from '@/hooks/use-web-carta';
import { WebAddFromPosDialog } from './components/web-add-from-pos-dialog';
import { WebCartaCategorySection } from './components/web-carta-category-section';
import { WebCategoriesDialog } from './components/web-categories-dialog';
import { WebDishSheet } from './components/web-dish-sheet';
import { errorMessage, hintCls, pillCls, primaryBtnCls, secondaryBtnCls, bareInputCls, searchBoxCls } from './components/web-carta-styles';

const MANAGER_ROLES = ['ADMIN', 'OWNER', 'SUPERADMIN'];

const FILTERS: { key: string; label: string; test: (d: WebDish) => boolean }[] = [
  { key: 'todos', label: 'Todos', test: () => true },
  { key: 'ocultos', label: 'Ocultos', test: (d) => !d.visible },
  { key: 'sin-tpv', label: 'Sin enlazar al TPV', test: (d) => !d.prices.some((p) => p.posProduct) },
  { key: 'precio', label: 'Precio distinto al del TPV', test: (d) => d.prices.some((p) => p.differsFromPos) },
  { key: 'sin-foto', label: 'Sin foto', test: (d) => !d.photoUrl },
  { key: 'alergenos', label: 'Sin alérgenos revisados', test: (d) => !d.allergens.known },
];

type SheetState = { dish: WebDish | null } | null;

/** Carta de la web: los platos que salen en la web, por categoría, con precio y alérgenos. */
export default function WebCartaPage() {
  const { user, isLoading: authLoading } = useAuth();
  const canManage = MANAGER_ROLES.includes(user?.role ?? '');
  const notify = useNotification();
  const categories = useWebCategories();
  const dishes = useWebDishes();
  const saveDish = useSaveWebDish();
  const reorder = useReorderWebDishes();
  const translateMissing = useTranslateMissing();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('todos');
  const [sheet, setSheet] = useState<SheetState>(null);
  const [dialog, setDialog] = useState<'pos' | 'categories' | null>(null);

  if (authLoading || (canManage && (categories.isLoading || dishes.isLoading))) {
    return <Loader2 className="h-6 w-6 animate-spin text-[var(--on-surface-variant)]" aria-label="Cargando" />;
  }
  if (!canManage) return <p className={hintCls}>Esta sección es solo para gerencia.</p>;
  if (categories.error || dishes.error || !categories.data || !dishes.data) {
    return <p className="text-[var(--error)]">No se ha podido cargar la carta.</p>;
  }

  const cats = categories.data;
  const term = q.trim().toLocaleLowerCase('es');
  const test = FILTERS.find((f) => f.key === filter)!.test;
  const filtering = term.length > 0 || filter !== 'todos';
  const shown = dishes.data
    .filter(test)
    .filter(
      (d) =>
        !term ||
        d.name.toLocaleLowerCase('es').includes(term) ||
        d.prices.some((p) => p.posProduct && `${p.posProduct.code} ${p.posProduct.name}`.toLocaleLowerCase('es').includes(term)),
    )
    .sort((a, b) => a.order - b.order);

  // Cada categoría principal y, tras ella, sus subcategorías como «Vinos › Tintos».
  const sections = cats
    .filter((c) => !c.parentId)
    .flatMap((root) => [
      { id: root.id, title: root.name, hidden: !root.visible },
      ...cats.filter((c) => c.parentId === root.id).map((c) => ({ id: c.id, title: `${root.name} › ${c.name}`, hidden: !c.visible || !root.visible })),
    ])
    .map((s) => ({ ...s, dishes: shown.filter((d) => d.categoryId === s.id) }))
    // Una principal vacía con subcategorías solo hace de título: no se pinta sola.
    .filter((s) => s.dishes.length > 0 || (!filtering && !cats.some((c) => c.parentId === s.id)));

  const toggleVisible = async (dish: WebDish, visible: boolean) => {
    try {
      await saveDish.mutateAsync({ id: dish.id, data: { visible } });
    } catch (err) {
      notify({ type: 'error', title: 'No se ha cambiado', message: errorMessage(err) });
    }
  };

  const handleTranslateMissing = async () => {
    try {
      const { translated, remaining } = await translateMissing.mutateAsync();
      notify({
        type: 'success',
        title: translated ? `${translated} ${translated === 1 ? 'elemento traducido' : 'elementos traducidos'}` : 'Ya estaba todo traducido',
        message: remaining ? `Quedan ${remaining}: vuelve a pulsar para seguir.` : 'Lo escrito a mano no se ha tocado.',
      });
    } catch (err) {
      notify({ type: 'error', title: 'No se ha podido traducir', message: errorMessage(err) });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl space-y-1">
          <h2 className="font-headline-lg text-headline-lg text-primary">Platos de la carta</h2>
          <p className={hintCls}>
            En la web solo sale lo que está aquí y encendido. El precio viene del TPV salvo que escribas uno en ChefChek.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={secondaryBtnCls}
            disabled={translateMissing.isPending || dishes.data.length === 0}
            onClick={() => void handleTranslateMissing()}
          >
            {translateMissing.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Languages className="h-4 w-4" strokeWidth={1.5} />}
            Traducir lo que falta
          </button>
          <button type="button" className={secondaryBtnCls} onClick={() => setDialog('categories')}>
            <FolderTree className="h-4 w-4" strokeWidth={1.5} />
            Categorías
          </button>
          <button type="button" className={secondaryBtnCls} disabled={cats.length === 0} onClick={() => setSheet({ dish: null })}>
            Plato sin TPV
          </button>
          <button type="button" className={primaryBtnCls} onClick={() => setDialog('pos')}>
            <Plus className="h-4 w-4" strokeWidth={1.5} />
            Añadir desde el TPV
          </button>
        </div>
      </div>

      {cats.length === 0 ? (
        <p className={hintCls}>
          Empieza creando las categorías de la carta (Entrantes, Carnes, Vinos…) con el botón «Categorías», o directamente al
          añadir platos desde el TPV.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className={`min-w-[240px] max-w-sm flex-1 ${searchBoxCls}`}>
              <Search className="h-4 w-4 text-[var(--on-surface-variant)]" strokeWidth={1.5} aria-hidden />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar por nombre web o del TPV"
                aria-label="Buscar platos"
                className={bareInputCls}
              />
            </label>
            {FILTERS.map((f) => (
              <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)} className={pillCls(filter === f.key)}>
                {f.label}
                {f.key !== 'todos' && <span className="tabular-nums opacity-70">{dishes.data.filter(f.test).length}</span>}
              </button>
            ))}
          </div>

          {filtering && sections.length === 0 && <p className={hintCls}>Ningún plato con este filtro.</p>}
          {sections.map((s) => (
            <WebCartaCategorySection
              key={s.id}
              title={s.hidden ? `${s.title} (categoría oculta)` : s.title}
              dishes={s.dishes}
              sortable={!filtering}
              onReorder={(ids) => reorder.mutate({ categoryId: s.id, ids })}
              onOpen={(dish) => setSheet({ dish })}
              onToggleVisible={(dish, visible) => void toggleVisible(dish, visible)}
            />
          ))}
        </>
      )}

      {sheet && <WebDishSheet key={sheet.dish?.id ?? 'nuevo'} dish={sheet.dish} categories={cats} onClose={() => setSheet(null)} />}
      {dialog === 'pos' && <WebAddFromPosDialog categories={cats} onClose={() => setDialog(null)} />}
      {dialog === 'categories' && <WebCategoriesDialog categories={cats} onClose={() => setDialog(null)} />}
    </div>
  );
}
