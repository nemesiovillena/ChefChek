import { useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';
import { useApiQuery } from './use-api';

export type AgreedPriceGroup = 'DOWN' | 'UP' | 'LARGE';

export interface AgreedPriceRow {
  offerId: string;
  product: { id: string; name: string; referenceUnit: string | null };
  supplier: { id: string; name: string };
  /** Por kg, litro o unidad, igual que el precio de ahora. */
  agreedPrice: number;
  currentPrice: number;
  changePercent: number;
  group: AgreedPriceGroup;
}

export interface AgreedPriceDecision {
  offerId: string;
  action: 'USE_CURRENT' | 'KEEP' | 'SET' | 'RESTORE';
  agreedPrice?: number;
  agreedKeptAtPrice?: number | null;
}

export interface AgreedPriceReviewResult {
  updated: number;
  previous: { offerId: string; agreedPrice: number; agreedKeptAtPrice: number | null }[];
}

const URL = '/v1/compras/precios-pactados/repasar';
const KEY = ['agreed-price-review'];

export function useAgreedPricesToReview() {
  return useApiQuery<AgreedPriceRow[]>(KEY, URL);
}

export function useReviewAgreedPrices() {
  const queryClient = useQueryClient();
  return useMutation<AgreedPriceReviewResult, Error, AgreedPriceDecision[]>({
    mutationFn: async (decisions) => (await apiClient.post(URL, { decisions })).data,
    // El pactado también se ve en la ficha del artículo y en la del proveedor.
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: KEY }),
        queryClient.invalidateQueries({ queryKey: ['products'] }),
      ]),
  });
}
