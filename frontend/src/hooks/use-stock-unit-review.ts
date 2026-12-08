import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';

export interface StockUnitReviewRow {
  stockId: string;
  warehouseName: string;
  quantity: number;
  /** Cantidad propuesta en la unidad de referencia; null si hay que elegir o escribirla. */
  proposal: number | null;
  /** Caja de varias unidades sin saber si eran cajas o sueltas: las dos cuentas. */
  options: { label: string; quantity: number }[];
}

export interface StockUnitReviewItem {
  productId: string;
  name: string;
  purchaseFormat: string;
  referenceUnit: string;
  unitsPerFormat: number;
  referenceUnitSize: number;
  unitSize: number;
  reasons: string[];
  rows: StockUnitReviewRow[];
}

const LIST_KEY = ['stock-unit-review'];
const COUNT_KEY = ['stock-unit-review', 'count'];

/** Artículos cuyo stock tiene dudas de unidades, y confirmar cada uno. */
export function useStockUnitReview() {
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: LIST_KEY,
    queryFn: async () =>
      (await apiClient.get<StockUnitReviewItem[]>('/v1/almacenes/revisar-unidades')).data,
  });
  const confirm = useMutation({
    mutationFn: async (data: { productId: string; rows: { stockId: string; quantity: number }[] }) =>
      (await apiClient.post(`/v1/almacenes/revisar-unidades/${data.productId}`, { rows: data.rows })).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: LIST_KEY });
      queryClient.invalidateQueries({ queryKey: ['warehouses'] });
      queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
      queryClient.invalidateQueries({ queryKey: ['products'] });
    },
  });
  return { ...list, items: list.data ?? [], confirm };
}

/** Cuántos artículos quedan por revisar (aviso del dashboard y de la pestaña). */
export function useStockUnitReviewCount(enabled = true) {
  return useQuery({
    queryKey: COUNT_KEY,
    queryFn: async () =>
      (await apiClient.get<{ count: number }>('/v1/almacenes/revisar-unidades/resumen')).data.count,
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}
