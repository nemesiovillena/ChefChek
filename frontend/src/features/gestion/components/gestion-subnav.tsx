'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { GESTION_SECTIONS } from '../gestion-sections';


/**
 * Pestañas de Gestión como rutas propias, en <div role="tablist">.
 */
export function GestionSubnav() {
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === '/dashboard/gestion' ? pathname === href : pathname.startsWith(href);
  return (
    <div role="tablist" aria-label="Secciones de gestión" className="mb-6 flex gap-1 overflow-x-auto rounded-2xl bg-[var(--surface-container)] p-1">
      {GESTION_SECTIONS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          role="tab"
          aria-selected={isActive(l.href)}
          className={`inline-flex min-h-[44px] shrink-0 items-center rounded-xl px-4 text-sm font-medium transition ${
            isActive(l.href)
              ? 'bg-[var(--primary)] text-primary-foreground'
              : 'text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)]'
          }`}
        >
          {l.label}
        </Link>
      ))}
    </div>
  );
}
