'use client';

import { useState } from 'react';
import { FolderTree, KeyRound, Languages, Loader2, Plus } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { useAuth } from '@/contexts/auth.context';
import { useTranslateMissing } from '@/hooks/use-web-carta';
import { useReorderWebMenus, useSaveWebMenu, useWebMenuGroups, useWebMenus, type WebMenu } from '@/hooks/use-web-menus';
import { cardCls, errorMessage, hintCls, primaryBtnCls, secondaryBtnCls } from '../carta/components/web-carta-styles';
import { WebMenuGroupsDialog } from './components/web-menu-groups-dialog';
import { WebMenuRow } from './components/web-menu-row';
import { WebMenuSheet } from './components/web-menu-sheet';

const MANAGER_ROLES = ['ADMIN', 'OWNER', 'SUPERADMIN'];

type SheetState = { menu: WebMenu | null; groupId: string | null } | null;

/** Menús de la web: los sueltos y los de cada grupo. */
export default function WebMenusPage() {
  const { user, isLoading: authLoading } = useAuth();
  const canManage = MANAGER_ROLES.includes(user?.role ?? '');
  const notify = useNotification();
  const menus = useWebMenus();
  const groups = useWebMenuGroups();
  const save = useSaveWebMenu();
  const reorder = useReorderWebMenus();
  const translateMissing = useTranslateMissing();
  const [sheet, setSheet] = useState<SheetState>(null);
  const [groupsOpen, setGroupsOpen] = useState(false);

  if (authLoading || (canManage && (menus.isLoading || groups.isLoading))) {
    return <Loader2 className="h-6 w-6 animate-spin text-[var(--on-surface-variant)]" aria-label="Cargando" />;
  }
  if (!canManage) return <p className={hintCls}>Esta sección es solo para gerencia.</p>;
  if (menus.error || groups.error || !menus.data || !groups.data) {
    return <p className="text-[var(--error)]">No se han podido cargar los menús.</p>;
  }

  const sorted = [...menus.data].sort((a, b) => a.order - b.order);
  const sections = [
    { id: null, title: 'Sin grupo', hint: 'Salen directamente en la página de menús.', locked: false, hidden: false },
    ...groups.data.map((g) => ({
      id: g.id,
      title: g.name,
      hint: g.description,
      locked: g.hasPassword,
      hidden: !g.visible,
    })),
  ].map((s) => ({ ...s, menus: sorted.filter((m) => (m.groupId ?? null) === s.id) }));

  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      notify({ type: 'error', title: 'No se ha guardado', message: errorMessage(err) });
    }
  };

  const move = (list: WebMenu[], index: number, delta: number, groupId: string | null) => {
    const ids = list.map((m) => m.id);
    [ids[index], ids[index + delta]] = [ids[index + delta], ids[index]];
    void run(() => reorder.mutateAsync({ groupId, ids }));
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
          <h2 className="font-headline-lg text-headline-lg text-primary">Menús</h2>
          <p className={hintCls}>
            Menús del día, degustación o para grupos. El precio viene del menú del TPV salvo que escribas uno en ChefChek.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={secondaryBtnCls}
            disabled={translateMissing.isPending || menus.data.length === 0}
            onClick={() => void handleTranslateMissing()}
          >
            {translateMissing.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Languages className="h-4 w-4" strokeWidth={1.5} />}
            Traducir lo que falta
          </button>
          <button type="button" className={secondaryBtnCls} onClick={() => setGroupsOpen(true)}>
            <FolderTree className="h-4 w-4" strokeWidth={1.5} />
            Grupos
          </button>
          <button type="button" className={primaryBtnCls} onClick={() => setSheet({ menu: null, groupId: null })}>
            <Plus className="h-4 w-4" strokeWidth={1.5} />
            Menú nuevo
          </button>
        </div>
      </div>

      {sections.map((s) => (
          <section key={s.id ?? 'sueltos'} className={cardCls} aria-label={s.title}>
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--outline-variant)] px-3 py-2">
              <div className="min-w-0">
                <h3 className="flex items-center gap-2 font-medium">
                  {s.title}
                  {s.locked && <KeyRound className="h-4 w-4 text-[var(--on-surface-variant)]" strokeWidth={1.5} aria-label="Con contraseña" />}
                  {s.hidden && <span className={hintCls}>(oculto en la web)</span>}
                </h3>
                {s.hint && <p className={hintCls}>{s.hint}</p>}
              </div>
              {s.id && (
                <button type="button" className={secondaryBtnCls} onClick={() => setSheet({ menu: null, groupId: s.id })}>
                  <Plus className="h-4 w-4" strokeWidth={1.5} />
                  Menú en este grupo
                </button>
              )}
            </header>
            {s.menus.length === 0 ? (
              <p className={`px-3 py-4 ${hintCls}`}>{s.id ? 'Sin menús todavía.' : 'Ningún menú suelto.'}</p>
            ) : (
              <ul className="divide-y divide-[var(--outline-variant)]">
                {s.menus.map((m, i) => (
                  <WebMenuRow
                    key={m.id}
                    menu={m}
                    first={i === 0}
                    last={i === s.menus.length - 1}
                    onOpen={() => setSheet({ menu: m, groupId: m.groupId })}
                    onToggle={(visible) => void run(() => save.mutateAsync({ id: m.id, data: { visible } }))}
                    onMove={(delta) => move(s.menus, i, delta, s.id)}
                  />
                ))}
              </ul>
            )}
          </section>
        ))}

      {sheet && (
        <WebMenuSheet
          key={sheet.menu?.id ?? `nuevo-${sheet.groupId ?? ''}`}
          menu={sheet.menu}
          groups={groups.data}
          defaultGroupId={sheet.groupId}
          onClose={() => setSheet(null)}
        />
      )}
      {groupsOpen && <WebMenuGroupsDialog groups={groups.data} onClose={() => setGroupsOpen(false)} />}
    </div>
  );
}
