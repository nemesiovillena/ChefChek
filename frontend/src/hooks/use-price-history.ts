'use client';

import { usePaginatedQuery } from './use-api';

export interface PriceHistoryEntry {
  id: string;
  productId: string;
  supplierId: string | null;
  albaranId: string | null;
  previousPrice: number;
  newPrice: number;
  previousUnitSize: number | null;
  newUnitSize: number | null;
  recordedAt: string;
  product: { id: string; name: string };
  supplier: { id: string; name: string } | null;
  albaran: { id: string; internalNumber: string; albaranNumber: string } | null;
}

export interface AllPriceHistoryFilters {
  productId?: string;
  supplierId?: string;
  /** Texto en el nombre del artículo. */
  search?: string;
  /** YYYY-MM-DD, ambos incluidos. */
  from?: string;
  to?: string;
  onlyIncreases?: boolean;
}

/** Historial de precios de todo el tenant (página global, no por artículo). */
export function useAllPriceHistory(page: number, limit: number, filters?: AllPriceHistoryFilters) {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('limit', String(limit));
  if (filters?.productId) params.set('productId', filters.productId);
  if (filters?.supplierId) params.set('supplierId', filters.supplierId);
  if (filters?.search?.trim()) params.set('search', filters.search.trim());
  if (filters?.from) params.set('from', filters.from);
  if (filters?.to) params.set('to', filters.to);
  if (filters?.onlyIncreases) params.set('onlyIncreases', 'true');

  return usePaginatedQuery<PriceHistoryEntry>(
    ['price-history-all', params.toString()],
    `/v1/products/price-history/all?${params.toString()}`,
    page,
    limit,
  );
}
