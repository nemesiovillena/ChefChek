'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ShoppingCart,
  ClipboardList,
  CalendarClock,
  FileUp,
  Tags,
  BarChart3,
} from 'lucide-react';
import { useAuth } from '@/contexts/auth.context';


import PageContainer from '@/components/shared/page-container';
import PageHeader from '@/components/shared/page-header';
import SectionTabs from '@/components/shared/section-tabs';
import { PedidosTab } from './components/pedidos-tab';
import { ListasTab } from './components/listas-tab';
import { PriceDeviationPanel } from './components/price-deviation-panel';
import { CatalogosTab } from './components/catalogos-tab';
import { ProgramacionesTab } from './components/programaciones-tab';
import { AnaliticaTab } from './components/analitica-tab';
import { useSectionAccess } from '@/features/modules/hooks/use-section-access';

const MANAGE_ROLES = ['ADMIN', 'OWNER', 'SUPERADMIN'];

type TabId =
  | 'pedidos'
  | 'listas'
  | 'programaciones'
  | 'catalogos'
  | 'precios'
  | 'analitica';

const TABS: { id: TabId; label: string; icon: typeof ShoppingCart }[] = [
  { id: 'pedidos', label: 'Pedidos', icon: ShoppingCart },
  { id: 'listas', label: 'Listas', icon: ClipboardList },
  { id: 'programaciones', label: 'Programaciones', icon: CalendarClock },
  { id: 'catalogos', label: 'Catálogos', icon: FileUp },
  { id: 'precios', label: 'Precios pactados', icon: Tags },
  { id: 'analitica', label: 'Analítica', icon: BarChart3 },
];

/** Oficina (GESTION) consulta Compras sin crear ni enviar; Catálogos es solo trabajo de importación. */
const READ_ONLY_HIDDEN_TABS: ReadonlySet<TabId> = new Set(['catalogos']);

/** Pestañas que abre el permiso por persona «compras-pedidos». */
const PEDIDOS_ONLY_TABS: ReadonlySet<TabId> = new Set(['pedidos', 'listas', 'programaciones']);

/** Qué sprint del plan activa cada pestaña aún no funcional. */
const PENDING_TABS: Partial<Record<TabId, string>> = {};

export default function ComprasPage() {
  const { isLoading, isAuthenticated, user } = useAuth();
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabId>('pedidos');
  // Sin Compras entero (solo el permiso de pedidos): solo sus tres pestañas.
  const { canSee } = useSectionAccess();
  // Oficina: solo consulta (el servidor también rechaza sus escrituras).
  const readOnly = user?.role === 'GESTION';
  const allowedTabs = canSee('compras') ? TABS : TABS.filter((t) => PEDIDOS_ONLY_TABS.has(t.id));
  const visibleTabs = readOnly ? allowedTabs.filter((t) => !READ_ONLY_HIDDEN_TABS.has(t.id)) : allowedTabs;

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.push('/login');
  }, [isLoading, isAuthenticated, router]);

  if (isLoading || !isAuthenticated) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-[var(--on-surface-variant)]">
        Cargando compras...
      </div>
    );
  }

  const canManage = MANAGE_ROLES.includes(user?.role ?? '');

  return (
    <PageContainer>
      <PageHeader title="Compras" subtitle="Pedidos y compras a proveedores: listas, envío, precios y analítica." />

      <SectionTabs label="Secciones de compras" tabs={visibleTabs} active={activeTab} onChange={setActiveTab} />

      {activeTab === 'pedidos' ? (
        <PedidosTab />
      ) : activeTab === 'listas' ? (
        <ListasTab
          canManage={canManage || user?.role === 'USER' || user?.role === 'USER_CUINER'}
          canCreateOrDelete={canSee('compras') && !readOnly}
        />
      ) : activeTab === 'precios' ? (
        <PriceDeviationPanel canManage={canManage} />
      ) : activeTab === 'catalogos' ? (
        <CatalogosTab />
      ) : activeTab === 'programaciones' ? (
        <ProgramacionesTab canManage={canManage || user?.role === 'USER' || user?.role === 'USER_CUINER'} />
      ) : activeTab === 'analitica' ? (
        <AnaliticaTab />
      ) : (
        <PendingFeatureCard message={PENDING_TABS[activeTab] ?? ''} />
      )}
    </PageContainer>
  );
}

function PendingFeatureCard({ message }: { message: string }) {
  return (
    <div className="rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-10 text-center">
      <p className="text-[var(--on-surface-variant)]">{message}</p>
    </div>
  );
}
