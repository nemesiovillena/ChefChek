'use client';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/auth.context';
import { useQueryClient } from '@tanstack/react-query';
import { useAlbaranes, useAlbaranStatusCounts } from '@/hooks/use-albaranes';
import { useSuppliers } from '@/hooks/use-suppliers';
import { useProducts, Product } from '@/hooks/use-products';
import { AlbaranCard } from '@/components/albaranes/albaran-card';
import { AlbaranesTable, type AlbaranSort } from '@/components/albaranes/albaranes-table';
import { Label } from '@/components/ui/label';
import ManualAlbaranForm from '@/components/albaranes/manual-albaran-form';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import PageContainer from '@/components/shared/page-container';
import PageHeader from '@/components/shared/page-header';
import SectionTabs from '@/components/shared/section-tabs';
import { Input } from '@/components/ui/input';
import { Loader2, Plus, Search, ChevronLeft, ChevronRight, FileUp, FileText, Archive, X, CircleCheck, SearchX } from 'lucide-react';

/**
 * Hoy hace dos meses en YYYY-MM-DD: frontera de la ventana que muestra la
 * pestaña Activos. Todo lo anterior vive en Archivados.
 */
function startOfTwoMonthWindow(): string {
  const now = new Date();
  // Date normaliza el desbordamiento (31 dic → 31 oct; 31 abr → 1 may)
  const twoMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 2, now.getDate());
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${twoMonthsAgo.getFullYear()}-${pad(twoMonthsAgo.getMonth() + 1)}-${pad(twoMonthsAgo.getDate())}`;
}

/**
 * Botones de estado de la pestaña Activos. "Pendientes" agrupa PENDIENTE y
 * REVISADO (todo lo que falta por confirmar) y no tiene límite de fecha: un
 * albarán sin confirmar sigue siendo trabajo pendiente aunque sea antiguo.
 */
type StatusView = 'todos' | 'pendientes' | 'confirmados';

export default function AlbaranesPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const { albaranes, meta, loading, error, refetch, setPage, setFilters } = useAlbaranes();

  const queryClient = useQueryClient();
  // Invalida listado y recuentos (ambos cuelgan de la clave 'albaranes')
  const handleAlbaranDelete = () => {
    void queryClient.invalidateQueries({ queryKey: ['albaranes'] });
  };
  const cutoffDate = startOfTwoMonthWindow();
  const statusCounts = useAlbaranStatusCounts(cutoffDate);

  const [searchTerm, setSearchTerm] = useState('');
  const [statusView, setStatusView] = useState<StatusView>('todos');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const hasActiveFilters = !!(searchTerm || dateFrom || dateTo) || statusView !== 'todos';
  const clearFilters = () => {
    setSearchTerm('');
    setDateFrom('');
    setDateTo('');
    setStatusView('todos');
  };
  // Orden de la tabla. Se pide al servidor para que valga en todas las páginas
  const [sort, setSort] = useState<AlbaranSort | null>(null);
  const changeSort = (next: AlbaranSort) => {
    setSort(next);
    setFilters({ sortBy: next.by, sortDir: next.dir });
  };
  const [showManualModal, setShowManualModal] = useState(false);
  // Los archivados no aparecen en el listado general; viven en su propia pestaña
  const [activeTab, setActiveTab] = useState<'activos' | 'archivados'>('activos');
  // Vacío porque ya está todo confirmado, no porque falten albaranes
  const onlyPendingView =
    activeTab === 'activos' && statusView === 'pendientes' && !searchTerm && !dateFrom && !dateTo;

  // Datos para el formulario de albarán manual
  const { data: suppliersData } = useSuppliers({ isActive: true });
  const suppliers = (Array.isArray(suppliersData) ? suppliersData : []).map(
    (s) => ({ id: s.id, name: s.name }),
  );
  const { data: productsData } = useProducts();
  const products: Product[] = Array.isArray(productsData?.data)
    ? productsData.data
    : Array.isArray(productsData)
      ? productsData
      : [];

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isAuthenticated, authLoading, router]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const archived = activeTab === 'archivados';
      const pending = !archived && statusView === 'pendientes';
      // Activos queda acotado a la ventana de dos meses: el "Desde" del
      // usuario solo puede estrecharla, nunca adelantarla. Pendientes y
      // Archivados no usan la ventana, y buscar tampoco: quien busca un número
      // o proveedor concreto debe encontrarlo aunque sea antiguo (el aviso de
      // duplicado al subir mira todo el histórico).
      const searching = searchTerm.trim() !== '';
      const windowFrom = dateFrom && dateFrom > cutoffDate ? dateFrom : cutoffDate;
      setFilters({
        search: searchTerm,
        pending: pending || undefined,
        status: !archived && statusView === 'confirmados' ? 'CONFIRMADO' : undefined,
        olderThan: archived ? cutoffDate : undefined,
        dateFrom: archived || pending || searching ? dateFrom || undefined : windowFrom,
        dateTo: dateTo || undefined,
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm, statusView, dateFrom, dateTo, activeTab, cutoffDate, setFilters]);

  if (authLoading || !isAuthenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-sunken">
        <Loader2 className="h-8 w-8 animate-spin text-on-surface-variant" />
      </div>
    );
  }

  return (
    <PageContainer>
      {/* En móvil el título y los dos botones no caben en una fila: se apilan
          y los botones se reparten el ancho */}
      <PageHeader
        title="Albaranes"
        subtitle="Albaranes de proveedores: subir, revisar y confirmar la mercancía."
        className="mb-6"
        actions={
          <div className="flex w-full gap-2 sm:w-auto">
            <Button
              variant="outline"
              className="flex-1 sm:flex-none"
              onClick={() => router.push('/dashboard/albaranes/subir')}
            >
              <FileUp className="mr-2 h-4 w-4" />
              Subir albarán
            </Button>
            <Button className="flex-1 sm:flex-none" onClick={() => setShowManualModal(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Nuevo albarán
            </Button>
          </div>
        }
      />

      {/* Alta manual de albarán */}
      <Dialog open={showManualModal} onOpenChange={setShowManualModal}>
        <DialogContent className="sm:max-w-4xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nuevo albarán manual</DialogTitle>
          </DialogHeader>
          <ManualAlbaranForm
            suppliers={suppliers}
            products={products}
            onComplete={() => {
              setShowManualModal(false);
              refetch();
            }}
          />
        </DialogContent>
      </Dialog>

      {/* Pestañas: activos vs archivados */}
      <SectionTabs
        label="Albaranes activos o archivados"
        className="mb-2"
        tabs={[
          { id: 'activos', label: 'Activos', icon: FileText },
          { id: 'archivados', label: 'Archivados', icon: Archive },
        ]}
        active={activeTab}
        onChange={setActiveTab}
      />

      {/* Botones de estado: un clic para ver lo que falta por confirmar */}
      {activeTab === 'activos' && (
        <div className="flex flex-wrap gap-2 mt-3 mb-2">
          {(
            [
              { key: 'todos', label: 'Todos', count: statusCounts?.all },
              { key: 'pendientes', label: 'Pendientes', count: statusCounts?.pending },
              { key: 'confirmados', label: 'Confirmados', count: statusCounts?.confirmed },
            ] as const
          ).map((view) => (
            <button
              key={view.key}
              type="button"
              aria-pressed={statusView === view.key}
              onClick={() => setStatusView(view.key)}
              className={`inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-medium transition-colors ${
                statusView === view.key
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              {view.label}
              {view.count !== undefined && (
                <span
                  className={`min-w-[1.5rem] rounded-full px-1.5 text-xs font-semibold ${
                    statusView === view.key
                      ? 'bg-primary-foreground/20'
                      : view.key === 'pendientes' && view.count > 0
                        ? 'bg-warning text-on-warning'
                        : 'bg-muted'
                  }`}
                >
                  {view.count}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Qué se está viendo: evita que los antiguos parezcan "desaparecidos" */}
      <p className="text-xs text-text-muted mb-6">
        {activeTab === 'archivados'
          ? 'Albaranes con más de dos meses y los archivados manualmente'
          : statusView === 'pendientes'
            ? 'Pendientes y recibidos sin confirmar, de cualquier fecha'
            : searchTerm.trim()
              ? 'Buscando en todas las fechas'
              : 'Últimos dos meses. Los albaranes más antiguos están en Archivados'}
      </p>

      {/* Filters */}
      <div className="bg-surface-raised rounded-xl border border-line-soft shadow-sm p-4 mb-6">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] md:items-end">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="albaranes-buscar">Buscar</Label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" strokeWidth={1.5} aria-hidden="true" />
              <Input
                id="albaranes-buscar"
                placeholder="Nº, proveedor o nota"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="albaranes-desde">Desde</Label>
            <Input id="albaranes-desde" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="albaranes-hasta">Hasta</Label>
            <Input id="albaranes-hasta" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </div>
        </div>
        {hasActiveFilters && (
          <div className="mt-3 flex justify-end">
            <Button variant="outline" size="sm" onClick={clearFilters}>
              <X className="mr-1 h-4 w-4" />
              Limpiar filtros
            </Button>
          </div>
        )}
      </div>

      {/* Error State */}
      {error && (
        <div className="bg-error/10 border border-error/30 rounded-lg p-4 mb-6">
          <p className="text-error">No se pudieron cargar los albaranes. Comprueba la conexión y vuelve a intentarlo.</p>
          <p className="mt-1 text-xs text-text-muted">Detalle: {error}</p>
          <Button variant="outline" size="sm" onClick={refetch} className="mt-2">
            Reintentar
          </Button>
        </div>
      )}

      {/* Loading State */}
      {loading && (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-on-surface-variant" />
        </div>
      )}

      {/* Vacío: distingue «todo confirmado», «los filtros no encuentran nada» y «aún no hay» */}
      {!loading && !error && albaranes.length === 0 && (
        <div className="rounded-xl border border-line-soft bg-surface-raised p-12 text-center">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-surface-subtle">
            {activeTab === 'archivados' ? (
              <Archive className="h-8 w-8 text-text-muted" strokeWidth={1.5} aria-hidden="true" />
            ) : onlyPendingView ? (
              <CircleCheck className="h-8 w-8 text-success" strokeWidth={1.5} aria-hidden="true" />
            ) : hasActiveFilters ? (
              <SearchX className="h-8 w-8 text-text-muted" strokeWidth={1.5} aria-hidden="true" />
            ) : (
              <FileUp className="h-8 w-8 text-text-muted" strokeWidth={1.5} aria-hidden="true" />
            )}
          </div>
          {activeTab === 'archivados' && !searchTerm && !dateFrom && !dateTo ? (
            <>
              <h2 className="mb-2 text-lg font-semibold text-text-strong">No hay albaranes archivados</h2>
              <p className="text-text-soft">Los albaranes con más de dos meses y los que archives aparecerán aquí.</p>
            </>
          ) : onlyPendingView ? (
            <>
              <h2 className="mb-2 text-lg font-semibold text-text-strong">Todo confirmado</h2>
              <p className="text-text-soft">No queda ningún albarán por revisar ni por confirmar.</p>
            </>
          ) : hasActiveFilters || activeTab === 'archivados' ? (
            <>
              <h2 className="mb-2 text-lg font-semibold text-text-strong">Ningún albarán con estos filtros</h2>
              <p className="mb-4 text-text-soft">Prueba con otras fechas u otra búsqueda.</p>
              <Button variant="outline" onClick={clearFilters}>
                <X className="mr-2 h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                Limpiar filtros
              </Button>
            </>
          ) : (
            <>
              <h2 className="mb-2 text-lg font-semibold text-text-strong">Aún no hay albaranes</h2>
              <p className="mb-4 text-text-soft">Sube la foto o el PDF de un albarán y ChefChek leerá sus líneas.</p>
              <Button onClick={() => router.push('/dashboard/albaranes/subir')}>
                <FileUp className="mr-2 h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
                Subir albarán
              </Button>
            </>
          )}
        </div>
      )}

      {/* Albaranes Grid */}
      {!loading && albaranes.length > 0 && (
        <>
          {/* Desde 1024 px, tabla ordenable; por debajo, tarjetas en el mismo orden */}
          <div className="mb-6 hidden lg:block">
            <AlbaranesTable
              albaranes={albaranes}
              sort={sort}
              onSortChange={changeSort}
              onDeleted={handleAlbaranDelete}
            />
          </div>
          <div className="mb-6 grid grid-cols-1 gap-3 md:grid-cols-2 lg:hidden">
            {albaranes.map((albaran) => (
              <AlbaranCard key={albaran.id} albaran={albaran} onDelete={handleAlbaranDelete} />
            ))}
          </div>

          {/* Pagination */}
          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-center gap-4">
              <Button
                variant="outline"
                size="sm"
                disabled={meta.page === 1}
                onClick={() => setPage(meta.page - 1)}
                aria-label="Página anterior"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-sm text-text-soft">
                Página {meta.page} de {meta.totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={meta.page === meta.totalPages}
                onClick={() => setPage(meta.page + 1)}
                aria-label="Página siguiente"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </>
      )}
    </PageContainer>
  );
}
