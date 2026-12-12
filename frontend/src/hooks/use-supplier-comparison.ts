'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';
import { useApiQuery } from './use-api';

export interface OfferComparisonRow {
  offerId: string;
  supplierId: string;
  supplierName: string;
  purchasePrice: number;
  purchaseFormat: string | null;
  referenceUnit: string | null;
  referencePrice: number;
  isPreferred: boolean;
  isBestPrice: boolean;
  isActiveForLocation?: boolean;
  agreedPrice: number | null;
}

export function useOfferComparison(productId: string | null, locationId?: string) {
  const params = new URLSearchParams();
  if (productId) params.set('productId', productId);
  if (locationId) params.set('locationId', locationId);

  return useApiQuery<OfferComparisonRow[]>(
    ['offer-comparison', productId ?? '', locationId ?? ''],
    `/v1/compras/comparativa?${params.toString()}`,
    { enabled: !!productId },
  );
}

export interface CheaperSupplier {
  productId: string;
  supplierId: string;
  supplierName: string;
  referenceUnit: string;
  /** Por unidad de referencia. */
  ownPrice: number;
  otherPrice: number;
  /** CHECK_FORMAT: la diferencia es tan grande que será un formato mal puesto. */
  kind: 'CHEAPER' | 'CHECK_FORMAT';
  lastPurchaseAt: string | null;
}

/** Artículos del proveedor de la lista que otro proveedor tiene más baratos. */
export function useCheaperSuppliers(listId: string) {
  return useApiQuery<CheaperSupplier[]>(
    ['offer-comparison', 'cheaper', listId],
    `/v1/compras/listas/${listId}/mas-baratos`,
    { refetchOnMount: 'always' },
  );
}

export function useSetOfferLocationOverride() {
  const queryClient = useQueryClient();
  return useMutation<void, Error, { offerId: string; locationId: string; enabled: boolean }>({
    mutationFn: async ({ offerId, locationId, enabled }) => {
      await apiClient.put(`/v1/compras/ofertas/${offerId}/local/${locationId}`, { enabled });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['offer-comparison'] }),
  });
}
