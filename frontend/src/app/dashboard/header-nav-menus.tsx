'use client';

import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import type { NavItem, NavSection } from '@/features/modules/lib/nav-config';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { TeamIncidentsBadge } from '@/components/team-incidents-badge';

const TOP_LINK =
  'flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-md px-2 font-label-md text-label-md uppercase transition-colors hover:text-on-surface';

interface HeaderNavMenusProps {
  groups: NavSection[];
  settings: NavItem | null;
  currentHref: string | null;
  incidentsHref: string;
}

/**
 * Desplegables de la cabecera (desde xl). Teclado del componente de menú:
 * flechas para moverse, Escape para cerrar, aria-expanded en cada grupo.
 */
export function HeaderNavMenus({ groups, settings, currentHref, incidentsHref }: HeaderNavMenusProps) {
  return (
    <nav aria-label="Secciones" className="ml-4 hidden items-center gap-1 xl:flex 2xl:gap-3">
      {groups.map((group) => {
        const active = group.items.some((item) => item.href === currentHref);
        return (
          <DropdownMenu key={group.title}>
            <DropdownMenuTrigger
              render={
                <button
                  type="button"
                  aria-current={active ? 'true' : undefined}
                  className={`${TOP_LINK} ${
                    active ? 'text-on-surface underline decoration-2 underline-offset-8' : 'text-on-surface-variant'
                  }`}
                />
              }
            >
              {group.title}
              {group.items.some((item) => item.href === incidentsHref) && <TeamIncidentsBadge />}
              <ChevronDown aria-hidden className="h-4 w-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-60 border border-border bg-surface-container-high p-1.5">
              {group.items.map((item) => {
                const current = item.href === currentHref;
                return (
                  <DropdownMenuItem
                    key={item.href}
                    render={<Link href={item.href} aria-current={current ? 'page' : undefined} />}
                    className={`min-h-[40px] gap-2 px-3 text-sm ${
                      current ? 'font-semibold text-on-surface' : 'text-on-surface-variant'
                    }`}
                  >
                    {item.icon && <item.icon aria-hidden className="h-[18px] w-[18px]" />}
                    {item.label}
                    {item.href === incidentsHref && <TeamIncidentsBadge className="ml-auto" />}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      })}
      {settings && (
        <Link
          href={settings.href}
          aria-current={currentHref === settings.href ? 'page' : undefined}
          className={`${TOP_LINK} ${
            currentHref === settings.href
              ? 'text-on-surface underline decoration-2 underline-offset-8'
              : 'text-on-surface-variant'
          }`}
        >
          {settings.label}
        </Link>
      )}
    </nav>
  );
}
