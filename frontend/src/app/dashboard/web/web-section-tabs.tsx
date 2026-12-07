'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  { href: '/dashboard/web/carta', label: 'Carta' },
  { href: '/dashboard/web/menus', label: 'Menús' },
  { href: '/dashboard/web/carta/limpieza', label: 'Limpieza del TPV' },
  { href: '/dashboard/web/configuracion', label: 'Configuración' },
];

/** Pestañas de la sección Web del panel. */
export function WebSectionTabs() {
  const pathname = usePathname();
  // La pestaña activa es la de ruta más larga que coincide (Limpieza antes que Carta).
  const active = [...TABS].sort((a, b) => b.href.length - a.href.length).find((t) => pathname.startsWith(t.href));
  return (
    <nav aria-label="Secciones de la web" className="mb-6 flex gap-1 overflow-x-auto border-b border-[var(--outline-variant)]">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={active?.href === t.href ? 'page' : undefined}
          className={`flex min-h-[44px] shrink-0 items-center border-b-2 px-4 text-sm font-medium ${
            active?.href === t.href
              ? 'border-[var(--primary)] text-[var(--on-surface)]'
              : 'border-transparent text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
