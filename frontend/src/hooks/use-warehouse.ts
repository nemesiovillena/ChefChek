import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';
import type { StockState } from '@/lib/stock-state';

export interface WarehouseResponse {
  id: string;
  name: string;
  location?: string;
  capacity?: number;
  isActive: boolean;
  /** Almacén predeterminado: recibe el stock que no indica almacén. */
  isDefault: boolean;
  /** Las ventas descuentan primero de aquí mientras haya stock (cavas). */
  sellFirst: boolean;
  /** Artículos con cantidad distinta de 0 (sumar cantidades mezclaría kg, ud y cajas). */
  productsWithStock: number;
  createdAt: string;
}

export interface StockMovementResponse {
  id: string;
  warehouseId: string | null;
  productId: string;
  product?: { name: string };
  warehouse?: { name: string } | null;
  type: 'ENTRANCE' | 'EXIT' | 'ADJUSTMENT';
  quantity: number;
  unit: string;
  /** Sucio (RAW) o limpio (CLEAN). */
  state?: StockState;
  reason?: string;
  createdAt: string;
}

export interface TransferStockData {
  productId: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  quantity: number;
  unit: string;
  reason?: string;
  state?: StockState;
}

export interface CreateWarehouseData {
  name: string;
  location?: string;
  capacity?: number;
}

export interface UpdateWarehouseData {
  id: string;
  name: string;
  location: string;
  sellFirst?: boolean;
}

interface RawWarehouse {
  id: string;
  name: string;
  location?: string;
  capacity?: number;
  isActive: boolean;
  isDefault?: boolean;
  sellFirst?: boolean;
  createdAt: string;
  stocks?: { productId: string; quantity: number }[];
}

export function useWarehouse() {
  const queryClient = useQueryClient();

  const { data: warehousesData, isLoading, error, refetch } = useQuery({
    queryKey: ['warehouses'],
    queryFn: async () => {
      const response = await apiClient.get<RawWarehouse[]>('/v1/almacenes');
      return response.data;
    },
  });

  const { data: movementsData, isLoading: movementsLoading, error: movementsError } = useQuery({
    queryKey: ['stock-movements'],
    queryFn: async () => {
      const response = await apiClient.get<StockMovementResponse[]>('/v1/almacenes/movimientos/historial');
      return response.data;
    },
  });

  const createWarehouseMutation = useMutation({
    mutationFn: async (data: CreateWarehouseData) => {
      const response = await apiClient.post<RawWarehouse>('/v1/almacenes', data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouses'] });
    },
  });

  const updateWarehouseMutation = useMutation({
    mutationFn: async ({ id, ...data }: UpdateWarehouseData) => {
      const response = await apiClient.put<RawWarehouse>(`/v1/almacenes/${id}`, data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouses'] });
      // El nombre también sale en movimientos, inventarios, albaranes y Cuiner.
      queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
      queryClient.invalidateQueries({ queryKey: ['inventories'] });
      queryClient.invalidateQueries({ queryKey: ['albaran-warehouse-options'] });
      queryClient.invalidateQueries({ queryKey: ['cuiner', 'warehouses'] });
    },
  });

  const transferStockMutation = useMutation({
    mutationFn: async (data: TransferStockData) => {
      const response = await apiClient.post('/v1/almacenes/stock/traspasar', data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
      queryClient.invalidateQueries({ queryKey: ['warehouses'] });
      queryClient.invalidateQueries({ queryKey: ['warehouse-product-stock'] });
      // El stock del artículo también se ve en Artículos.
      queryClient.invalidateQueries({ queryKey: ['products'] });
    },
  });

  const setDefaultWarehouseMutation = useMutation({
    mutationFn: async (id: string) => {
      const response = await apiClient.put<RawWarehouse>(`/v1/almacenes/${id}/predeterminado`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouses'] });
    },
  });

  const createStockMovementMutation = useMutation({
    mutationFn: async (data: {
      warehouseId?: string;
      productId: string;
      type: 'ENTRANCE' | 'EXIT' | 'ADJUSTMENT';
      quantity: number;
      unit: string;
      reason?: string;
      state?: StockState;
    }) => {
      const response = await apiClient.post<StockMovementResponse>('/v1/almacenes/movimientos', data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
      queryClient.invalidateQueries({ queryKey: ['warehouses'] });
    },
  });

  const warehouses: WarehouseResponse[] = (warehousesData || []).map((w) => ({
    id: w.id,
    name: w.name,
    location: w.location,
    capacity: w.capacity,
    isActive: w.isActive,
    isDefault: w.isDefault ?? false,
    sellFirst: w.sellFirst ?? false,
    createdAt: w.createdAt,
    // Un artículo sucio y limpio en el mismo almacén cuenta una vez.
    productsWithStock: new Set((w.stocks || []).filter((s) => s.quantity !== 0).map((s) => s.productId)).size,
  }));

  return {
    warehouses,
    stockMovements: movementsData || [],
    isLoading: isLoading || movementsLoading,
    error: error || movementsError,
    refetch,
    createWarehouse: createWarehouseMutation.mutateAsync,
    updateWarehouse: updateWarehouseMutation.mutateAsync,
    isUpdating: updateWarehouseMutation.isPending,
    createStockMovement: createStockMovementMutation.mutateAsync,
    setDefaultWarehouse: setDefaultWarehouseMutation.mutateAsync,
    transferStock: transferStockMutation.mutateAsync,
    isTransferring: transferStockMutation.isPending,
    isSettingDefault: setDefaultWarehouseMutation.isPending,
    isCreating: createWarehouseMutation.isPending || createStockMovementMutation.isPending,
  };
}
