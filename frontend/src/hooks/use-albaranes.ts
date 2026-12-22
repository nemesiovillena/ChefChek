'use client';

import { useCallback, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  getAlbaranStatusCounts,
  listAlbaranes,
  type Albaran,
  type AlbaranFilters,
  type AlbaranListResponse,
} from '@/lib/api-albaran';

interface UseAlbaranesReturn {
  albaranes: Albaran[];
  meta: AlbaranListResponse['meta'] | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
  /** Página pedida (la de `meta` llega con la respuesta). */
  page: number;
  setPage: (page: number) => void;
  setFilters: (filters: Partial<AlbaranFilters>) => void;
}

export function useAlbaranes(initialFilters: AlbaranFilters = {}): UseAlbaranesReturn {
  // La página inicial puede venir de la dirección del listado (volver de un albarán)
  const [filters, setFiltersState] = useState<AlbaranFilters>({ page: 1, limit: 20, ...initialFilters });

  const { data, isLoading, error, refetch } = useQuery<AlbaranListResponse, Error>({
    queryKey: ['albaranes', filters],
    queryFn: async () => listAlbaranes(filters),
    // Al filtrar, ordenar o paginar se sigue viendo la lista anterior hasta
    // que llega la nueva: sin esto la tabla se vaciaba y cerraba sus menús.
    placeholderData: keepPreviousData,
  });

  // Identidad estable: la página las usa como dependencia de efectos con debounce
  const setPage = useCallback((page: number) => {
    setFiltersState((prev) => ({ ...prev, page }));
  }, []);

  // Vuelve a la página 1 solo si algún filtro cambia de verdad: el filtrado con
  // retardo de la página se aplica también al abrirla, y sin esta comprobación
  // perdía la página a la que se volvía desde un albarán.
  const setFilters = useCallback((newFilters: Partial<AlbaranFilters>) => {
    setFiltersState((prev) => {
      const changed = (Object.keys(newFilters) as (keyof AlbaranFilters)[]).some(
        (key) => (newFilters[key] ?? undefined) !== (prev[key] ?? undefined),
      );
      return changed ? { ...prev, ...newFilters, page: 1 } : prev;
    });
  }, []);

  return {
    albaranes: data?.data ?? [],
    meta: data?.meta ?? null,
    loading: isLoading,
    error: error ? (error instanceof Error ? error.message : 'Error loading albaranes') : null,
    refetch: () => {
      void refetch();
    },
    page: filters.page ?? 1,
    setPage,
    setFilters,
  };
}

/**
 * Números de los botones de estado. La clave cuelga de ['albaranes'], así que
 * cualquier invalidación del listado (confirmar, borrar, subir) los refresca.
 */
export function useAlbaranStatusCounts(since: string) {
  const { data } = useQuery({
    queryKey: ['albaranes', 'status-counts', since],
    queryFn: () => getAlbaranStatusCounts(since),
  });
  return data ?? null;
}
