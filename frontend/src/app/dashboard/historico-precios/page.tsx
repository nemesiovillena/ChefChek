'use client';

import { useDeferredValue, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useSuppliers } from '@/hooks/use-suppliers';
import PageContainer from '@/components/shared/page-container';
import PageHeader from '@/components/shared/page-header';
import { useAllPriceHistory } from '@/hooks/use-price-history';
import { PriceHistoryTable } from './components/price-history-table';

const PAGE_SIZE = 25;

export default function HistoricoPreciosPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [onlyIncreases, setOnlyIncreases] = useState(false);
  // La búsqueda va diferida: no se pide una página por cada tecla.
  const deferredSearch = useDeferredValue(search);
  const { data: suppliers = [] } = useSuppliers();
  const { data: result, isLoading, error } = useAllPriceHistory(page, PAGE_SIZE, {
    search: deferredSearch,
    supplierId,
    from,
    to,
    onlyIncreases,
  });
  // Cualquier filtro nuevo vuelve a la primera página.
  const withReset = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };
  const hasFilters = !!(search || supplierId || from || to || onlyIncreases);

  return (
    <PageContainer>
      <PageHeader
        title="Histórico de precios"
        className="mb-6"
        subtitle="Cambios de precio de compra de todos los artículos, más recientes primero."
      />

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end">
        <div className="relative md:w-72">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-on-surface-variant" />
          <Input
            aria-label="Buscar artículo"
            placeholder="Buscar artículo…"
            value={search}
            onChange={(e) => withReset(setSearch)(e.target.value)}
            className="pl-9"
          />
        </div>
        <select
          aria-label="Proveedor"
          value={supplierId}
          onChange={(e) => withReset(setSupplierId)(e.target.value)}
          className="h-9 rounded-md border border-line bg-surface-raised px-3 text-sm text-text-strong md:w-56"
        >
          <option value="">Todos los proveedores</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          <Input type="date" aria-label="Desde" value={from} onChange={(e) => withReset(setFrom)(e.target.value)} className="md:w-40" />
          <Input type="date" aria-label="Hasta" value={to} onChange={(e) => withReset(setTo)(e.target.value)} className="md:w-40" />
        </div>
        <label className="flex min-h-9 items-center gap-2 text-sm text-on-surface">
          <input type="checkbox" checked={onlyIncreases} onChange={(e) => withReset(setOnlyIncreases)(e.target.checked)} className="h-4 w-4" />
          Solo subidas
        </label>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setSupplierId('');
              setFrom('');
              setTo('');
              setOnlyIncreases(false);
              setPage(1);
            }}
            className="min-h-9 text-sm text-secondary hover:underline"
          >
            Quitar filtros
          </button>
        )}
      </div>

      <div className="tonal-layer-2 rounded-xl border border-border overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-secondary" />
          </div>
        ) : error ? (
          <p className="text-sm text-error p-6">No se pudo cargar el histórico de precios. Recarga la página para intentarlo de nuevo.</p>
        ) : !result || result.data.length === 0 ? (
          <p className="text-sm text-on-surface-variant p-6">
            {hasFilters ? 'Ningún cambio de precio con estos filtros.' : 'Todavía no hay cambios de precio registrados.'}
          </p>
        ) : (
          <>
            <PriceHistoryTable entries={result.data} />
            <div className="flex items-center justify-between p-stack-md border-t border-border">
              <p className="font-label-sm text-label-sm text-on-surface-variant">
                Página {result.page} de {result.totalPages} · {result.total} cambios
              </p>
              <div className="flex gap-stack-sm">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={!result.hasPrevious}
                  className="px-stack-md py-1.5 rounded-lg font-label-sm text-label-sm text-on-surface-variant border border-border disabled:opacity-40 disabled:cursor-not-allowed hover:bg-surface-variant transition-colors cursor-pointer"
                >
                  Anterior
                </button>
                <button
                  onClick={() => setPage((p) => p + 1)}
                  disabled={!result.hasNext}
                  className="px-stack-md py-1.5 rounded-lg font-label-sm text-label-sm text-on-surface-variant border border-border disabled:opacity-40 disabled:cursor-not-allowed hover:bg-surface-variant transition-colors cursor-pointer"
                >
                  Siguiente
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </PageContainer>
  );
}
