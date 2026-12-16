'use client';

import { useCallback } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import type { NavItem, NavSection } from '@/features/modules/lib/nav-config';
import { TeamIncidentsBadge } from '@/components/team-incidents-badge';

interface MainMenuPanelProps {
  groups: NavSection[];
  settings: NavItem | null;
  /** Sección abierta ahora, para marcarla. */
  currentHref: string | null;
  incidentsHref: string;
  onClose: () => void;
}

/**
 * Menú completo en una hoja: «Más» de la barra inferior en el móvil y «Menú»
 * de la cabecera mientras no caben los desplegables (hasta xl).
 */
export function MainMenuPanel({ groups, settings, currentHref, incidentsHref, onClose }: MainMenuPanelProps) {
  const focusOnMount = useCallback((el: HTMLDivElement | null) => el?.focus(), []);

  const entry = (item: NavItem) => {
    const current = item.href === currentHref;
    return (
      <Link
        key={item.href}
        href={item.href}
        onClick={onClose}
        aria-current={current ? 'page' : undefined}
        className={`flex min-h-[48px] items-center gap-3 rounded-lg px-3 text-sm transition-colors hover:bg-on-surface/5 active:bg-on-surface/10 ${
          current ? 'bg-on-surface/5 font-semibold text-on-surface' : 'text-on-surface-variant hover:text-on-surface'
        }`}
      >
        {item.icon && <item.icon aria-hidden className="h-5 w-5 shrink-0" />}
        <span>{item.label}</span>
        {item.href === incidentsHref && <TeamIncidentsBadge className="ml-auto" />}
      </Link>
    );
  };

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/60 xl:hidden" onClick={onClose} />
      <div
        ref={focusOnMount}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Menú"
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
        }}
        className="viewport-anchored fixed bottom-16 left-3 right-3 z-50 max-h-[75vh] overflow-y-auto rounded-2xl border border-border bg-surface-container-high p-3 shadow-2xl focus:outline-none animate-in fade-in slide-in-from-bottom-3 duration-200 md:bottom-auto md:left-auto md:top-[68px] md:w-[22rem] md:max-h-[calc(100vh-88px)] md:slide-in-from-top-2 xl:hidden"
      >
        <div className="mb-2 flex items-center justify-between border-b border-border pb-1 pl-3">
          <h2 className="text-sm font-semibold text-on-surface">Menú</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar menú"
            className="flex h-11 w-11 items-center justify-center rounded-md text-on-surface-variant hover:bg-on-surface/10 hover:text-on-surface"
          >
            <X aria-hidden className="h-5 w-5" />
          </button>
        </div>
        <nav aria-label="Secciones" className="space-y-3">
          {groups.map((group) => (
            <div key={group.title}>
              {group.title && <h3 className="px-3 pb-1 pt-2 text-xs font-semibold text-on-surface-variant">{group.title}</h3>}
              <div className="grid grid-cols-1">{group.items.map(entry)}</div>
            </div>
          ))}
          {settings && <div className="border-t border-border pt-2">{entry(settings)}</div>}
        </nav>
      </div>
    </>
  );
}
