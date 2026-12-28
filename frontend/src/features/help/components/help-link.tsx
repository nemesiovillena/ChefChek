'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { CircleHelp } from 'lucide-react';
import { guideForPath } from '../help-guides';

/** Acceso a la guía del módulo que se está viendo. Va junto al título de la pantalla. */
export function HelpLink() {
  const guide = guideForPath(usePathname());
  if (!guide) return null;
  return (
    <Link
      href={`/dashboard/ayuda/${guide.id}`}
      aria-label={`Ayuda de ${guide.title}`}
      className="-my-1 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium tracking-normal text-text-muted hover:bg-surface-sunken hover:text-text-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <CircleHelp aria-hidden className="h-5 w-5" strokeWidth={1.5} />
      <span className="hidden sm:inline">Ayuda</span>
    </Link>
  );
}
