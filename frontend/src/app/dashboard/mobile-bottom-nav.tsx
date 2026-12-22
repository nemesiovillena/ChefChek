'use client';

import Link from 'next/link';
import type { RefObject } from 'react';
import { House, LayoutGrid } from 'lucide-react';
import apiClient from '@/lib/api-client';
import { useApiQuery } from '@/hooks/use-api';
import { useMountEffect } from '@/hooks/use-mount-effect';
import type { NavItem } from '@/features/modules/lib/nav-config';
import { pickMobileNav, sectionHrefFor, type SectionUsage } from '@/features/modules/lib/mobile-nav';
import { TeamIncidentsBadge } from '@/components/team-incidents-badge';

const TAB =
  'relative flex min-w-[64px] flex-col items-center justify-center rounded-lg px-2 py-1.5 transition-colors active:bg-on-surface/10';
const TAB_IDLE = 'text-on-surface-variant hover:text-on-surface';
const TAB_ACTIVE = 'text-on-surface font-semibold';

// Última apertura enviada: un montaje doble seguido (modo estricto de React,
// recarga en caliente) no cuenta dos veces la misma sección.
let lastOpened = { href: '', at: 0 };

/** Suma una apertura de la sección al montarse; la clave del padre lo remonta al cambiar de sección. */
function SectionOpened({ href }: { href: string }) {
  useMountEffect(() => {
    const now = Date.now();
    if (lastOpened.href === href && now - lastOpened.at < 2000) return;
    lastOpened = { href, at: now };
    // Medir no debe molestar: si falla, la barra sigue con lo que ya sabía.
    apiClient.post('/v1/navigation-usage', { href }).catch(() => {});
  });
  return null;
}

interface MobileBottomNavProps {
  pathname: string;
  /** Secciones que el usuario puede abrir (módulo activo, permisos, rol). */
  candidates: NavItem[];
  audience: string;
  moreOpen: boolean;
  onToggleMore: () => void;
  moreButtonRef: RefObject<HTMLButtonElement | null>;
}

/**
 * Barra inferior del móvil: Inicio, las tres secciones que más abre el rol del
 * usuario (o las de su rol por defecto mientras no hay uso medido) y Más.
 */
export function MobileBottomNav({
  pathname,
  candidates,
  audience,
  moreOpen,
  onToggleMore,
  moreButtonRef,
}: MobileBottomNavProps) {
  // Se recalcula una vez al día en el servidor (no cuenta el día en curso):
  // la barra no cambia de orden mientras se trabaja.
  const { data: usage } = useApiQuery<SectionUsage[]>(['navigation-usage', 'top'], '/v1/navigation-usage/top', {
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  const items = pickMobileNav(candidates, usage, audience);
  const current = sectionHrefFor(pathname, candidates);
  const isHome = pathname === '/dashboard';

  return (
    <>
      {current && <SectionOpened key={current} href={current} />}
      {/* z-40: por debajo de las ventanas (z-50), que si no quedarían con sus botones tapados. */}
      <nav
        aria-label="Accesos rápidos"
        className="viewport-anchored fixed bottom-0 left-0 right-0 z-40 flex h-16 items-center justify-around border-t border-border/80 bg-surface-container-high/95 px-2 pb-safe shadow-lg backdrop-blur-md md:hidden"
      >
        <Link href="/dashboard" aria-current={isHome ? 'page' : undefined} className={`${TAB} ${isHome ? TAB_ACTIVE : TAB_IDLE}`}>
          <House aria-hidden className="h-[22px] w-[22px]" />
          <span className="mt-0.5 text-[11px] tracking-tight">Inicio</span>
        </Link>
        {items.map((item) => {
          const active = current === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={`${TAB} ${active ? TAB_ACTIVE : TAB_IDLE}`}
            >
              {item.icon && <item.icon aria-hidden className="h-[22px] w-[22px]" />}
              <span className="mt-0.5 max-w-[72px] truncate text-[11px] tracking-tight">{item.label}</span>
            </Link>
          );
        })}
        <button
          ref={moreButtonRef}
          type="button"
          onClick={onToggleMore}
          aria-expanded={moreOpen}
          className={`${TAB} ${moreOpen ? TAB_ACTIVE : TAB_IDLE}`}
        >
          <LayoutGrid aria-hidden className="h-[22px] w-[22px]" />
          <TeamIncidentsBadge className="absolute -top-0.5 right-0" />
          <span className="mt-0.5 text-[11px] tracking-tight">Más</span>
        </button>
      </nav>
    </>
  );
}
