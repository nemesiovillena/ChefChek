'use client';

import { useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { useConfirm } from '@/contexts/confirm.context';
import {
  useDeleteWebCategory,
  useReorderWebCategories,
  useSaveWebCategory,
  type WebCategory,
} from '@/hooks/use-web-carta';
import { errorMessage, hintCls, inputCls, primaryBtnCls } from './web-carta-styles';

/** Categorías y subcategorías de la carta: nombre, orden, visibles y borrar las vacías. */
export function WebCategoriesDialog({ categories, onClose }: { categories: WebCategory[]; onClose: () => void }) {
  const notify = useNotification();
  const confirm = useConfirm();
  const save = useSaveWebCategory();
  const remove = useDeleteWebCategory();
  const reorder = useReorderWebCategories();
  const [name, setName] = useState('');
  const [parentId, setParentId] = useState('');
  const roots = categories.filter((c) => !c.parentId);

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      notify({ type: 'error', title: 'No se ha guardado', message: errorMessage(err) });
    }
  };

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      await save.mutateAsync({ name: name.trim(), parentId: parentId || null });
      setName('');
    });
  }

  /** Sube o baja una categoría entre sus hermanas y guarda el orden de todas. */
  function move(cat: WebCategory, delta: number) {
    const siblings = categories.filter((c) => c.parentId === cat.parentId);
    const i = siblings.findIndex((c) => c.id === cat.id);
    const j = i + delta;
    if (j < 0 || j >= siblings.length) return;
    const ids = siblings.map((c) => c.id);
    [ids[i], ids[j]] = [ids[j], ids[i]];
    // Las demás conservan su orden: se envía la lista completa con este grupo cambiado.
    const others = categories.filter((c) => c.parentId !== cat.parentId).map((c) => c.id);
    void run(() => reorder.mutateAsync([...ids, ...others]));
  }

  async function handleDelete(cat: WebCategory) {
    const ok = await confirm({
      title: `¿Borrar la categoría «${cat.name}»?`,
      description: 'Solo se puede borrar si no tiene platos ni subcategorías.',
      confirmText: 'Borrar',
      variant: 'destructive',
    });
    if (ok) await run(() => remove.mutateAsync(cat.id));
  }

  const row = (cat: WebCategory, siblings: WebCategory[], sub: boolean) => {
    const i = siblings.indexOf(cat);
    return (
      <li key={cat.id} className={`flex items-center gap-2 border-t border-[var(--outline-variant)] py-2 ${sub ? 'pl-8' : ''}`}>
        <input
          defaultValue={cat.name}
          aria-label={`Nombre de ${cat.name}`}
          maxLength={80}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && v !== cat.name) void run(() => save.mutateAsync({ id: cat.id, name: v }));
          }}
          className={`${inputCls} min-h-[44px] flex-1`}
        />
        <button type="button" onClick={() => move(cat, -1)} disabled={i === 0} aria-label={`Subir ${cat.name}`} className="flex h-11 w-11 items-center justify-center rounded-lg disabled:opacity-30">
          <ArrowUp className="h-4 w-4" strokeWidth={1.5} />
        </button>
        <button type="button" onClick={() => move(cat, 1)} disabled={i === siblings.length - 1} aria-label={`Bajar ${cat.name}`} className="flex h-11 w-11 items-center justify-center rounded-lg disabled:opacity-30">
          <ArrowDown className="h-4 w-4" strokeWidth={1.5} />
        </button>
        <Switch
          checked={cat.visible}
          onCheckedChange={(visible) => void run(() => save.mutateAsync({ id: cat.id, visible }))}
          aria-label={`Mostrar ${cat.name} en la web`}
        />
        <button type="button" onClick={() => void handleDelete(cat)} aria-label={`Borrar ${cat.name}`} className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--on-surface-variant)]">
          <Trash2 className="h-4 w-4" strokeWidth={1.5} />
        </button>
      </li>
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Categorías de la carta</DialogTitle>
          <DialogDescription>Orden de la web, de arriba abajo. Una categoría apagada no sale en la web.</DialogDescription>
        </DialogHeader>
        <ul>
          {roots.length === 0 && <li className={hintCls}>Aún no hay categorías.</li>}
          {roots.map((r) => {
            const children = categories.filter((c) => c.parentId === r.id);
            return [row(r, roots, false), ...children.map((c) => row(c, children, true))];
          })}
        </ul>
        <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-2 border-t border-[var(--outline-variant)] pt-4">
          <label className="min-w-[180px] flex-1">
            <span className="mb-1 block text-sm font-medium text-[var(--on-surface-variant)]">Categoría nueva</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Entrantes" className={inputCls} />
          </label>
          <label className="min-w-[160px]">
            <span className="mb-1 block text-sm font-medium text-[var(--on-surface-variant)]">Dentro de</span>
            <select value={parentId} onChange={(e) => setParentId(e.target.value)} className={inputCls}>
              <option value="">— (principal)</option>
              {roots.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className={primaryBtnCls} disabled={!name.trim() || save.isPending}>
            <Plus className="h-4 w-4" strokeWidth={1.5} />
            Añadir
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
