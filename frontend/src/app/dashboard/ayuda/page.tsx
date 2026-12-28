'use client';

import { useState } from 'react';
import Link from 'next/link';
import PageContainer from '@/components/shared/page-container';
import PageHeader from '@/components/shared/page-header';
import { Input } from '@/components/ui/input';
import { guideMatches } from '@/features/help/help-guides';
import { useHelpGroups } from '@/features/help/use-help-groups';

/** Índice de la ayuda: una guía por cada módulo activo que la persona puede abrir. */
export default function AyudaPage() {
  const [search, setSearch] = useState('');
  const term = search.trim();
  const groups = useHelpGroups()
    .map((group) => ({ ...group, guides: group.guides.filter(({ guide }) => !term || guideMatches(guide, term)) }))
    .filter((group) => group.guides.length > 0);

  return (
    <PageContainer className="pb-24">
      <PageHeader title="Ayuda" subtitle="Qué hace cada módulo y cómo se usa. Solo aparecen los que tienes activos." className="mb-6" />
      <label htmlFor="help-search" className="block text-sm text-text-muted">
        Buscar en la ayuda
      </label>
      <Input
        id="help-search"
        type="search"
        autoComplete="off"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className="mt-1 h-11 max-w-md"
      />
      <div aria-live="polite" className="mt-8 space-y-10">
        {groups.length === 0 && <p className="text-text-muted">Ninguna guía habla de «{term}». Prueba con otra palabra.</p>}
        {groups.map((group) => (
          <section key={group.title} aria-label={group.title} className="grid gap-x-8 gap-y-2 lg:grid-cols-[12rem_minmax(0,1fr)]">
            <h2 className="pt-3 text-lg font-semibold text-text-strong">{group.title}</h2>
            <ul className="border-t border-line-soft">
              {group.guides.map(({ guide, icon: Icon }) => (
                <li key={guide.id} className="border-b border-line-soft">
                  <Link
                    href={`/dashboard/ayuda/${guide.id}`}
                    className="flex items-start gap-4 rounded-md px-2 py-4 hover:bg-surface-sunken focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {Icon && <Icon aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-text-muted" strokeWidth={1.5} />}
                    <span className="min-w-0">
                      <span className="block font-medium text-text-strong">{guide.title}</span>
                      <span className="mt-0.5 block text-sm text-text-muted">{guide.summary}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </PageContainer>
  );
}
