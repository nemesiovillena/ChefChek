'use client';

import { useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, KeyRound, Plus, Trash2 } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { useConfirm } from '@/contexts/confirm.context';
import {
  useDeleteWebMenuGroup,
  useReorderWebMenuGroups,
  useSaveWebMenuGroup,
  type WebMenuGroup,
} from '@/hooks/use-web-menus';
import { errorMessage, hintCls, inputCls, primaryBtnCls, secondaryBtnCls } from '../../carta/components/web-carta-styles';

/**
 * Grupos de menús (p. ej. «Menús para grupos», «Bodas»). Un grupo con
 * contraseña sale en la web cerrado: sus menús se ven al escribirla.
 */
export function WebMenuGroupsDialog({ groups, onClose }: { groups: WebMenuGroup[]; onClose: () => void }) {
  const notify = useNotification();
  const confirm = useConfirm();
  const save = useSaveWebMenuGroup();
  const remove = useDeleteWebMenuGroup();
  const reorder = useReorderWebMenuGroups();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>, title = 'No se ha guardado') => {
    try {
      await fn();
      return true;
    } catch (err) {
      notify({ type: 'error', title, message: errorMessage(err) });
      return false;
    }
  };

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    if (name.trim() && (await run(() => save.mutateAsync({ data: { name: name.trim(), visible: true } })))) setName('');
  }

  const move = (index: number, delta: number) => {
    const ids = groups.map((g) => g.id);
    [ids[index], ids[index + delta]] = [ids[index + delta], ids[index]];
    void run(() => reorder.mutateAsync(ids));
  };

  async function handleDelete(group: WebMenuGroup) {
    const ok = await confirm({
      title: `¿Borrar el grupo «${group.name}»?`,
      description: 'Sus menús no se borran: pasan a «Sin grupo».',
      confirmText: 'Borrar grupo',
      variant: 'destructive',
    });
    if (ok) await run(() => remove.mutateAsync(group.id), 'No se ha borrado');
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Grupos de menús</DialogTitle>
          <DialogDescription>
            Agrupan menús en la web. Con contraseña, el grupo sale cerrado y solo lo abre quien la tenga (p. ej. menús de
            empresa).
          </DialogDescription>
        </DialogHeader>
        <ul className="space-y-2">
          {groups.map((g, i) => (
            <li key={g.id} className="rounded-lg border border-[var(--outline-variant)] p-3">
              {editing === g.id ? (
                <GroupForm group={g} onDone={() => setEditing(null)} run={run} />
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => setEditing(g.id)} className="min-h-[44px] min-w-0 flex-1 text-left">
                    <span className="flex items-center gap-2 font-medium">
                      {g.name}
                      {g.hasPassword && <KeyRound className="h-4 w-4 text-[var(--on-surface-variant)]" strokeWidth={1.5} aria-label="Con contraseña" />}
                    </span>
                    {g.description && <span className={`block truncate ${hintCls}`}>{g.description}</span>}
                  </button>
                  <Switch
                    checked={g.visible}
                    onCheckedChange={(visible) => void run(() => save.mutateAsync({ id: g.id, data: { visible } }))}
                    aria-label={`${g.name} visible en la web`}
                  />
                  <button type="button" className={secondaryBtnCls} disabled={i === 0} onClick={() => move(i, -1)} aria-label="Subir">
                    <ArrowUp className="h-4 w-4" strokeWidth={1.5} />
                  </button>
                  <button type="button" className={secondaryBtnCls} disabled={i === groups.length - 1} onClick={() => move(i, 1)} aria-label="Bajar">
                    <ArrowDown className="h-4 w-4" strokeWidth={1.5} />
                  </button>
                  <button type="button" className={secondaryBtnCls} onClick={() => void handleDelete(g)} aria-label={`Borrar ${g.name}`}>
                    <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        <form onSubmit={handleAdd} className="flex gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre del grupo nuevo" maxLength={120} className={inputCls} aria-label="Nombre del grupo nuevo" />
          <button type="submit" className={primaryBtnCls} disabled={!name.trim() || save.isPending}>
            <Plus className="h-4 w-4" strokeWidth={1.5} />
            Añadir
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function GroupForm({
  group,
  onDone,
  run,
}: {
  group: WebMenuGroup;
  onDone: () => void;
  run: (fn: () => Promise<unknown>) => Promise<boolean>;
}) {
  const save = useSaveWebMenuGroup();
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description ?? '');
  const [password, setPassword] = useState('');
  const [removePassword, setRemovePassword] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const data = {
      name: name.trim(),
      description: description.trim() || null,
      ...(removePassword ? { password: null } : password ? { password } : {}),
    };
    if (await run(() => save.mutateAsync({ id: group.id, data }))) onDone();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} className={inputCls} aria-label="Nombre" />
      <textarea
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Descripción (opcional)"
        maxLength={500}
        rows={2}
        className={`${inputCls} py-2`}
        aria-label="Descripción"
      />
      <input
        type="password"
        autoComplete="new-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        disabled={removePassword}
        minLength={4}
        maxLength={100}
        placeholder={group.hasPassword ? 'Nueva contraseña (vacío: se queda la que hay)' : 'Contraseña (opcional, mínimo 4)'}
        className={inputCls}
        aria-label="Contraseña"
      />
      {group.hasPassword && (
        <label className="flex min-h-[44px] items-center gap-2 text-sm">
          <input type="checkbox" checked={removePassword} onChange={(e) => setRemovePassword(e.target.checked)} className="h-5 w-5" />
          Quitar la contraseña (el grupo queda abierto)
        </label>
      )}
      <div className="flex gap-2">
        <button type="submit" className={primaryBtnCls} disabled={save.isPending || !name.trim()}>
          Guardar
        </button>
        <button type="button" className={secondaryBtnCls} onClick={onDone}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
