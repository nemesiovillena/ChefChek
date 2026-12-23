'use client';

import { useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { Button } from '@/components/ui/button';
import { useCuinerLinkSuggestions, useDeleteCuinerDishMapsBulk, useSetCuinerDishMapsBulk } from '@/hooks/use-cuiner';
import type { CuinerDishLinkInput, CuinerLinkSuggestion } from '@/lib/cuiner-types';
import { CuinerLinkSuggestionRow, acceptedLink } from './cuiner-link-suggestion-row';
import { inputCls } from './cuiner-link-cell';

type Group = CuinerLinkSuggestion['group'];

const GROUPS: { id: Group; label: string; help: string }[] = [
  {
    id: 'clear',
    label: 'Claros',
    help: 'La propuesta encaja con el nombre. Dales un vistazo y enlázalos todos juntos; si uno no cuadra, cámbialo antes.',
  },
  {
    id: 'doubt',
    label: 'Por mirar',
    help: 'Hay una duda, escrita debajo de cada uno.',
  },
  {
    id: 'none',
    label: 'Sin propuesta',
    help: 'No hay receta ni artículo con ese nombre. Elige uno si lo tienes con otro, o crea antes la receta. Mientras tanto no descuentan nada.',
  },
];

const ROWS_STEP = 50;

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Platos vendidos que aún no descuentan stock, con su enlace propuesto para confirmarlo. */
export function CuinerLinkSuggestions() {
  const notify = useNotification();
  const { data, isLoading, error, refetch } = useCuinerLinkSuggestions();
  const link = useSetCuinerDishMapsBulk();
  const unlink = useDeleteCuinerDishMapsBulk();
  const [chosen, setChosen] = useState<Group | null>(null);
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(ROWS_STEP);
  const [undo, setUndo] = useState<{ message: string; items: CuinerDishLinkInput[] } | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const saving = link.isPending || unlink.isPending;

  if (isLoading) {
    return (
      <p role="status" className="flex items-center justify-center gap-2 py-16 text-text-muted">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Buscando platos por enlazar…
      </p>
    );
  }
  if (error || !data) {
    return (
      <div className="space-y-3 py-10 text-center">
        <p role="alert" className="text-error">
          No se pudieron cargar los platos por enlazar{error ? `: ${error.message}` : ''}
        </p>
        <Button variant="outline" className="h-11 px-4" onClick={() => refetch()}>
          Volver a intentarlo
        </Button>
      </div>
    );
  }
  if (data.length === 0 && !undo) {
    return (
      <p className="py-8 text-text-soft">
        Todo lo que has vendido en los últimos 6 meses está enlazado. Cuando vendas un plato nuevo, aparecerá aquí.
      </p>
    );
  }

  const count = (id: Group) => data.filter((s) => s.group === id).length;
  // Sin elegir, el primer grupo que tenga algo pendiente.
  const active = GROUPS.find((g) => g.id === chosen) ?? GROUPS.find((g) => count(g.id) > 0) ?? GROUPS[0];
  const term = plain(search.trim());
  const rows = data.filter((s) => s.group === active.id && plain(s.nombre).includes(term));

  const save = async (items: CuinerDishLinkInput[], message: string, index: number) => {
    setChosen(active.id);
    try {
      await link.mutateAsync(items);
      setUndo({ message, items });
      // La fila enlazada desaparece: el foco pasa a la que ocupa su sitio.
      requestAnimationFrame(() => {
        const left = list.current?.children;
        left?.[Math.min(index, left.length - 1)]?.querySelector('button')?.focus();
      });
    } catch (e) {
      notify({ type: 'error', title: 'No se pudo enlazar', message: e instanceof Error ? e.message : 'Vuelve a intentarlo' });
    }
  };

  const revert = async () => {
    if (!undo) return;
    try {
      await unlink.mutateAsync(undo.items.map(({ tipo, producto }) => ({ tipo, producto })));
      setUndo(null);
    } catch (e) {
      notify({ type: 'error', title: 'No se pudo deshacer', message: e instanceof Error ? e.message : 'Vuelve a intentarlo' });
    }
  };

  return (
    <section aria-label="Platos por enlazar">
      <p aria-live="polite" className="text-text-soft">
        {data.length === 1 ? 'Queda 1 plato' : `Quedan ${data.length} platos`} de los vendidos en los últimos 6 meses. Hasta
        enlazarlos, sus ventas no descuentan stock.
      </p>
      <div role="group" aria-label="Tipo de propuesta" className="my-4 flex flex-wrap gap-2">
        {GROUPS.map((g) => (
          <Button
            key={g.id}
            type="button"
            variant={g.id === active.id ? 'secondary' : 'ghost'}
            aria-pressed={g.id === active.id}
            className="h-11 px-4"
            onClick={() => {
              setChosen(g.id);
              setShown(ROWS_STEP);
            }}
          >
            {g.label} ({count(g.id)})
          </Button>
        ))}
      </div>
      <label htmlFor="link-search" className="block text-sm text-text-muted">
        Buscar plato
      </label>
      <input
        id="link-search"
        type="search"
        autoComplete="off"
        className={`${inputCls} mt-1 max-w-sm`}
        value={search}
        onChange={(e) => {
          setSearch(e.target.value);
          setShown(ROWS_STEP);
        }}
      />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-line-soft pb-4">
        <p className="max-w-[60ch] text-text-muted">{active.help}</p>
        {active.id === 'clear' && rows.length > 1 && (
          <Button
            type="button"
            className="h-11 px-4"
            disabled={saving}
            onClick={() => save(rows.map(acceptedLink), `${rows.length} platos enlazados`, 0)}
          >
            {link.isPending ? 'Enlazando…' : `Enlazar los ${rows.length}`}
          </Button>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="py-8 text-text-muted">
          {term ? `Ningún plato de este grupo se llama «${search.trim()}».` : 'Este grupo está repasado. Elige otro para seguir.'}
        </p>
      ) : (
        <ul ref={list}>
          {rows.slice(0, shown).map((row, index) => (
            <CuinerLinkSuggestionRow
              key={`${row.tipo}-${row.producto}`}
              row={row}
              isSaving={saving}
              onLink={(item, message) => save([item], message, index)}
            />
          ))}
        </ul>
      )}
      {rows.length > shown && (
        <Button type="button" variant="outline" className="mt-4 h-11 px-4" onClick={() => setShown(shown + ROWS_STEP)}>
          Ver {Math.min(ROWS_STEP, rows.length - shown)} más
        </Button>
      )}

      {undo && (
        <div
          role="status"
          className="sticky bottom-24 z-30 mr-16 mt-4 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-raised py-2 pl-4 pr-2 text-text-strong md:bottom-6 md:max-w-xl"
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">{undo.message}</span>
          <Button type="button" variant="outline" className="h-11 px-4" disabled={saving} onClick={revert}>
            Deshacer
          </Button>
        </div>
      )}
    </section>
  );
}
