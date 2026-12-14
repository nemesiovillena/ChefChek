'use client';

import { Suspense, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/auth.context';
import { useCuinerStatus } from '@/hooks/use-cuiner';
import { CUINER_ROLES } from '@/lib/cuiner-types';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import PageContainer from '@/components/shared/page-container';
import PageHeader from '@/components/shared/page-header';
import SectionTabs from '@/components/shared/section-tabs';
import { useModules } from '@/features/modules/hooks/use-modules';
import { CuinerConfigTab } from './components/cuiner-config-tab';
import { CuinerDishesTab } from './components/cuiner-dishes-tab';
import { CuinerSalesReportTab } from './components/cuiner-sales-report-tab';
import { CuinerSalesTab } from './components/cuiner-sales-tab';
import { CuinerServingMeasuresTab } from './components/cuiner-serving-measures-tab';
import { CuinerProductsTab, CuinerSuppliersTab } from './components/cuiner-suppliers-products-tabs';

/** Facturación: los informes de ventas solo los ve gerencia. */
const REPORT_ROLES = ['ADMIN', 'OWNER', 'SUPERADMIN'];

const TABS = [
  { id: 'proveedores', label: 'Proveedores' },
  { id: 'articulos', label: 'Artículos' },
  { id: 'platos', label: 'Platos' },
  { id: 'medidas', label: 'Medidas' },
  { id: 'ventas', label: 'Ventas' },
  { id: 'informes', label: 'Informes', reportsOnly: true },
  { id: 'conector', label: 'Conector y envíos' },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** `?tab=platos&search=…` abre Platos ya filtrado: useSearchParams exige Suspense. */
export default function CuinerPage() {
  return (
    <Suspense fallback={null}>
      <CuinerPageContent />
    </Suspense>
  );
}

/**
 * Integración con Cuiner: enlaces entre ChefChek y los códigos de Cuiner,
 * configuración del conector y seguimiento de los albaranes enviados.
 */
function CuinerPageContent() {
  const searchParams = useSearchParams();
  const { isEnabled } = useModules();
  const gestionOn = isEnabled('gestion');
  const { user } = useAuth();
  const canManage = !!user && CUINER_ROLES.includes(user.role);
  const canSeeReports = !!user && REPORT_ROLES.includes(user.role);
  const { data: status, isLoading, error } = useCuinerStatus(canManage);
  const [tab, setTab] = useState<TabId>(searchParams.get('tab') === 'platos' ? 'platos' : 'proveedores');

  if (!canManage) {
    return <p className="p-6 text-sm text-text-soft">Solo los administradores y el rol User Cuiner pueden usar la integración con Cuiner.</p>;
  }

  const hasCatalog = !!status && status.catalog.suppliers + status.catalog.articles > 0;
  const activeTab: TabId = status && !status.config ? 'conector' : tab;

  return (
    <PageContainer>
      <PageHeader
        title="Cuiner"
        className="mb-6"
        subtitle="Enlaza proveedores, artículos y platos con Cuiner para enviar albaranes y descontar del stock las ventas del TPV."
      />

      {isLoading && <Loader2 className="mx-auto my-12 h-6 w-6 animate-spin text-on-surface-variant" />}
      {error && (
        <p className="rounded-lg bg-error/10 p-3 text-sm text-error">
          No se pudo cargar el estado de Cuiner. Recarga la página; si sigue fallando, revisa el conector.
        </p>
      )}

      {status && (
        <>
          {status.config && !hasCatalog && (
            <p className="mb-4 rounded-lg bg-warning/10 p-3 text-sm text-warning">
              Aún no se ha recibido el catálogo de Cuiner: los enlaces estarán disponibles cuando el conector lo sincronice.
            </p>
          )}
          <SectionTabs
            label="Secciones de Cuiner"
            className="mb-4"
            tabs={TABS.filter((t) => !('reportsOnly' in t) || canSeeReports).map((t) => ({
              id: t.id,
              label: t.label,
              disabled: !status.config && t.id !== 'conector',
            }))}
            active={activeTab}
            onChange={setTab}
          />

          <div className="rounded-lg bg-surface-raised p-4 shadow md:p-6">
            {activeTab === 'proveedores' && <CuinerSuppliersTab />}
            {activeTab === 'articulos' && <CuinerProductsTab />}
            {activeTab === 'platos' && <CuinerDishesTab initialSearch={searchParams.get('search')?.trim() ?? ''} />}
            {activeTab === 'medidas' && <CuinerServingMeasuresTab />}
            {activeTab === 'ventas' && <CuinerSalesTab />}
            {activeTab === 'informes' && canSeeReports && (
              <>
                {gestionOn && (
                  <p className="mb-4 rounded-lg bg-[var(--surface-container-high)] p-3 text-sm text-[var(--on-surface-variant)]">
                    Los informes de ventas están ahora en{' '}
                    <Link href="/dashboard/gestion/informes" className="font-medium text-[var(--primary)] underline">
                      Gestión
                    </Link>
                    , con panel, ranking, comparativa interanual, IVA y tickets.
                  </p>
                )}
                <CuinerSalesReportTab />
              </>
            )}
            {activeTab === 'conector' && <CuinerConfigTab key={status.config?.id ?? 'nuevo'} status={status} />}
          </div>
        </>
      )}
    </PageContainer>
  );
}
