'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import PageContainer from '@/components/shared/page-container';
import PageHeader from '@/components/shared/page-header';
import { useAllPriceHistory } from '@/hooks/use-price-history';
import { PriceHistoryTable } from './components/price-history-table';

const PAGE_SIZE = 25;

export default function HistoricoPreciosPage() {
  const [page, setPage] = useState(1);
  const { data: result, isLoading, error } = useAllPriceHistory(page, PAGE_SIZE);

  return (
    <PageContainer>
      <PageHeader
        title="Histórico de precios"
        className="mb-6"
        subtitle="Cambios de precio de compra de todos los artículos, más recientes primero."
      />

      <div className="tonal-layer-2 rounded-xl border border-border overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-secondary" />
          </div>
        ) : error ? (
          <p className="text-sm text-error p-6">No se pudo cargar el histórico de precios. Recarga la página para intentarlo de nuevo.</p>
        ) : !result || result.data.length === 0 ? (
          <p className="text-sm text-on-surface-variant p-6">Todavía no hay cambios de precio registrados.</p>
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
