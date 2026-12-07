import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';

export type InventoryMode = 'ADJUST' | 'DISTRIBUTE';
export type InventoryStatus = 'PENDING' | 'COMPLETED';

export const MODE_LABEL: Record<InventoryMode, string> = {
  DISTRIBUTE: 'Reparto desde General',
  ADJUST: 'Ajuste a lo contado',
};

export interface InventorySummary {
  id: string;
  name: string;
  mode: InventoryMode;
  status: InventoryStatus;
  createdAt: string;
  completedAt: string | null;
  warehouse: { id: string; name: string };
  _count: { items: number };
}

export interface InventoryLine {
  productId: string;
  productName: string;
  unit: string;
  /** Lo que hay ahora en el almacén del inventario. */
  systemQuantity: number;
  /** Reparto: lo que queda en General para traer. Ajuste: igual que systemQuantity. */
  sourceQuantity: number;
  counted: number | null;
  difference: number | null;
}

export interface InventoryDetail extends Omit<InventorySummary, '_count'> {
  sourceWarehouse: { id: string; name: string } | null;
  countedCount: number;
  lines: InventoryLine[];
}

export interface InventoryCloseResult {
  counted: number;
  changed: number;
  sourceBelowZero: string[];
}

const LIST_KEY = ['inventories'];

/** Inventarios físicos de almacén: listado, recuento y cierre. */
export function useInventories() {
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: LIST_KEY,
    queryFn: async () => (await apiClient.get<InventorySummary[]>('/v1/almacenes/inventarios')).data,
  });
  const create = useMutation({
    mutationFn: async (data: { warehouseId: string; mode: InventoryMode; name?: string }) =>
      (await apiClient.post<InventorySummary>('/v1/almacenes/inventarios', data)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: LIST_KEY }),
  });
  return { ...list, inventories: list.data ?? [], create };
}

export function useInventory(id: string | null) {
  const queryClient = useQueryClient();
  const key = ['inventory', id];
  const detail = useQuery({
    queryKey: key,
    queryFn: async () => (await apiClient.get<InventoryDetail>(`/v1/almacenes/inventarios/${id}`)).data,
    enabled: !!id,
  });
  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: LIST_KEY });
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: ['warehouses'] });
    queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
    queryClient.invalidateQueries({ queryKey: ['products'] });
  };
  const setCount = useMutation({
    mutationFn: async (data: { productId: string; countedQuantity: number | null; unit?: string }) =>
      (
        await apiClient.put(`/v1/almacenes/inventarios/${id}/recuento/${data.productId}`, {
          countedQuantity: data.countedQuantity,
          unit: data.unit,
        })
      ).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: LIST_KEY });
    },
  });
  const complete = useMutation({
    // apiClient desenvuelve { success, data } → llega el resultado directamente.
    mutationFn: async () =>
      (await apiClient.post<InventoryCloseResult>(`/v1/almacenes/inventarios/${id}/completar`)).data,
    onSuccess: invalidateAll,
  });
  const discard = useMutation({
    mutationFn: async () => (await apiClient.delete(`/v1/almacenes/inventarios/${id}`)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: LIST_KEY }),
  });
  return { ...detail, inventory: detail.data, setCount, complete, discard };
}
