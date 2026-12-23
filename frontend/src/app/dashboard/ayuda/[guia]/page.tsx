'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import PageContainer from '@/components/shared/page-container';
import PageHeader from '@/components/shared/page-header';
import { buttonVariants } from '@/components/ui/button';
import { HelpText } from '@/features/help/components/help-text';
import { useHelpGroups } from '@/features/help/use-help-groups';
import { useVisibleNav } from '@/features/modules/hooks/use-visible-nav';
import { cn } from '@/lib/utils';

/** Guía de un módulo. Si está apagado o la persona no puede abrirlo, no se enseña. */
export default function GuiaPage() {
  const { guia } = useParams<{ guia: string }>();
  const { groups, showSettings } = useVisibleNav();
  const guide = useHelpGroups()
    .flatMap((group) => group.guides)
    .find(({ guide: g }) => g.id === guia)?.guide;
  const visibleHrefs = groups.flatMap((group) => group.items.map((item) => item.href));
  if (showSettings) visibleHrefs.push('/dashboard/settings');
  const openHref =
    guide && visibleHrefs.find((href) => guide.paths.some((path) => href === path || href.startsWith(`${path}/`)));

  return (
    <PageContainer className="pb-24">
      <Link
        href="/dashboard/ayuda"
        className="mb-4 inline-flex min-h-11 items-center gap-2 text-sm text-text-muted hover:text-text-strong"
      >
        <ArrowLeft aria-hidden className="h-4 w-4" strokeWidth={1.5} /> Todas las guías
      </Link>
      {!guide ? (
        <PageHeader title="Guía no disponible" subtitle="Este módulo no está activo o tu cuenta no tiene acceso a él." />
      ) : (
        <article>
          <PageHeader
            title={guide.title}
            subtitle={guide.summary}
            actions={
              openHref && (
                <Link href={openHref} className={cn(buttonVariants(), 'h-11 px-4')}>
                  Abrir {guide.title}
                </Link>
              )
            }
          />
          <div className="divide-y divide-line-soft border-t border-line-soft">
            {guide.sections.map((section) => {
              const List = section.steps ? 'ol' : 'ul';
              return (
                <section key={section.title} className="grid gap-x-8 gap-y-3 py-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
                  <h2 className="text-lg font-semibold text-text-strong">{section.title}</h2>
                  <List
                    className={cn(
                      'max-w-[68ch] space-y-2 pl-5 leading-relaxed text-text-default marker:text-text-muted',
                      section.steps ? 'list-decimal' : 'list-disc',
                    )}
                  >
                    {section.items.map((item) => (
                      <li key={item}>
                        <HelpText text={item} />
                      </li>
                    ))}
                  </List>
                </section>
              );
            })}
          </div>
          {guide.more && visibleHrefs.includes(guide.more.href) && (
            <Link href={guide.more.href} className={cn(buttonVariants({ variant: 'outline' }), 'mt-6 h-11 px-4')}>
              {guide.more.label}
            </Link>
          )}
        </article>
      )}
    </PageContainer>
  );
}
