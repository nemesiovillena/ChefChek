'use client';

import { use } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { ArrowLeft, FileText, Layers } from 'lucide-react';
import { useAlbaranDetail } from '@/hooks/use-albaran-detail';
import { ALBARANES_LIST_PATH, safeReturnTo } from '@/lib/albaran-list-url';
import { AlbaranStatusBadge } from '@/components/albaranes/albaran-status-badge';
import { albaranLabel } from '@/lib/albaran-display-number';
import { formatAlbaranDate } from '@/lib/albaran-list-format';

interface LayoutProps {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}

export default function AlbaranDetailLayout({ children, params }: LayoutProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { id } = use(params);

  // Conserva ?returnTo= al cambiar de pestaña: sin esto, entrar desde un
  // Pedido y saltar de Resumen a Líneas perdía el origen y "Confirmar"
  // volvía siempre a Albaranes en vez de al Pedido.
  const returnTo = searchParams.get('returnTo');
  const query = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : '';
  const safeReturn = safeReturnTo(returnTo);
  // Se vuelve al listado (a la página de la que se vino) o a un Pedido
  const backToList = !safeReturn || safeReturn.startsWith(`${ALBARANES_LIST_PATH}?`);
  // Misma clave de caché que las pestañas: no hace una petición más
  const { albaran } = useAlbaranDetail(id);

  const tabs = [
    { label: 'Resumen', href: `/dashboard/albaranes/${id}/resumen${query}`, icon: FileText, active: pathname.includes('/resumen') },
    { label: 'Líneas', href: `/dashboard/albaranes/${id}/lineas${query}`, icon: Layers, active: pathname.includes('/lineas') },
  ];

  return (
    <div className="container mx-auto p-6">
      {/* Cabecera común a Resumen y Líneas: de dónde vienes y qué albarán es */}
      <header className="mb-4 flex flex-col gap-1">
        <Link
          href={safeReturn ?? ALBARANES_LIST_PATH}
          className="-ml-2 inline-flex min-h-11 w-fit items-center gap-2 rounded-md px-2 text-sm text-text-soft transition-colors hover:text-text-strong"
        >
          <ArrowLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
          {backToList ? 'Albaranes' : 'Pedido'}
        </Link>
        {albaran && (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <h1 className="min-w-0 break-words text-2xl font-semibold text-text-strong">
                Albarán {albaranLabel(albaran)}
              </h1>
              <AlbaranStatusBadge status={albaran.status} />
            </div>
            <p className="text-sm text-text-soft">
              <span className={albaran.supplier ? undefined : 'text-warning'}>
                {albaran.supplier?.name ?? 'Falta el proveedor'}
              </span>
              {' · '}
              {formatAlbaranDate(albaran.date)}
              {albaran.internalNumber && ` · Ref. ${albaran.internalNumber}`}
            </p>
          </>
        )}
      </header>
      <div className="mb-6">
        <div className="flex gap-2 border-b border-line-soft">
          {tabs.map((tab) => (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={tab.active ? 'page' : undefined}
              className={`flex items-center gap-2 px-4 py-3 text-sm font-medium transition-colors border-b-2 -mb-px ${
                tab.active
                  ? 'border-primary text-primary'
                  : 'border-transparent text-text-muted hover:text-text-default hover:border-line'
              }`}
            >
              <tab.icon className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
              {tab.label}
            </Link>
          ))}
        </div>
      </div>
      {children}
    </div>
  );
}
