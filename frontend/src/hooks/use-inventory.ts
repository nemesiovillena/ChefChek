import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';
import type { StockState } from '@/lib/stock-state';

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
  /** Valor de lo contado, guardado al cerrar; null si está abierto o se cerró antes de valorarse. */
  totalValue: number | null;
}

/** Un recuento de una persona. Lo de varias personas se suma. */
export interface InventoryCountEntry {
  id: string;
  userName: string;
  /** Cajas escritas (formato de compra); null si no se contaron cajas. */
  boxes: number | null;
  /** Sueltas escritas, en unidad de referencia. */
  loose: number | null;
  /** Lo suelto se pesó limpio; en `quantity` va con la merma sumada. */
  looseClean: boolean;
  /** Piezas ya porcionadas y peso limpio de cada una (g o ml). */
  pieces: number | null;
  pieceWeight: number | null;
  /** Total en unidad de referencia. */
  quantity: number;
  createdAt: string;
}

/** Lo contado de un artículo en un estado (sucio o limpio). */
export interface InventoryCount {
  state: StockState;
  /** € por unidad de referencia: el de hoy si está abierto, el guardado si está cerrado. */
  unitCost: number | null;
  /** Lo que hay ahora en el almacén del inventario. */
  systemQuantity: number;
  /** Reparto: lo que queda en General para traer. Ajuste: igual que systemQuantity. */
  sourceQuantity: number;
  counted: number | null;
  difference: number | null;
  value: number | null;
  /** Recuentos de cada persona, del más antiguo al más reciente. */
  entries: InventoryCountEntry[];
}

/** Contar por piezas o con el peso limpio un artículo que va por peso o volumen. */
export interface PieceCounting {
  unit: 'g' | 'ml';
  /** Peso limpio de cada pieza guardado en el artículo. */
  weight: number | null;
  /** Peso propuesto (receta o ficha) cuando aún no hay ninguno guardado. */
  suggested: number | null;
  /** La última vez lo suelto se pesó ya limpio. */
  looseClean: boolean;
}

/** Lo que hace falta para contar un artículo que se añade a mano; los demás ya lo traen. */
export async function fetchPieceCounting(productId: string) {
  const { data } = await apiClient.get<Pick<InventoryLine, 'pieces' | 'counterPortions'>>(
    `/v1/almacenes/inventarios/piezas/${productId}`,
  );
  return data;
}

export interface InventoryLine {
  productId: string;
  productName: string;
  categoryName: string | null;
  /** Toca contarlo en este almacén; si no, solo figura y se guarda en otro. */
  here: boolean;
  /** Unidad de referencia: el stock y lo contado se guardan en ella. */
  unit: string;
  purchaseFormat: string;
  /** Unidades de referencia que trae el formato de compra (24 en una caja de 24 latas). */
  formatSize: number;
  wastePercentage: number;
  /** null si el artículo va por unidades. */
  pieces: PieceCounting | null;
  /** Lo que marca su contador de platos, sumando todos los sitios; null si no tiene. */
  counterPortions: number | null;
  /** Balda del artículo en el almacén que se cuenta; null si no tiene. */
  shelf: number | null;
  /** Sucio siempre; limpio también en artículos que pueden guardarse limpios. */
  counts: InventoryCount[];
}

export interface InventoryDetail extends Omit<InventorySummary, '_count'> {
  sourceWarehouse: { id: string; name: string } | null;
  /** Artículos con algo contado. */
  countedCount: number;
  /** Valor de lo contado hasta ahora. */
  countedValue: number;
  lines: InventoryLine[];
}

export interface InventoryCloseResult {
  counted: number;
  changed: number;
  /** Artículos sin contar que han pasado a 0. */
  zeroed: number;
  totalValue: number;
  sourceBelowZero: string[];
  cleanFromRaw: string[];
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
    // Varias personas cuentan a la vez: mientras está abierto se ve lo de los demás.
    refetchInterval: (query) => (query.state.data?.status === 'PENDING' ? 8000 : false),
  });
  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: LIST_KEY });
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: ['warehouses'] });
    queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
    queryClient.invalidateQueries({ queryKey: ['products'] });
  };
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: key });
    queryClient.invalidateQueries({ queryKey: LIST_KEY });
  };
  const addEntry = useMutation({
    mutationFn: async (data: {
      productId: string;
      state: StockState;
      boxes?: number;
      loose?: number;
      looseClean?: boolean;
      pieces?: number;
      pieceWeight?: number;
    }) =>
      (
        await apiClient.post(`/v1/almacenes/inventarios/${id}/recuentos/${data.productId}`, {
          boxes: data.boxes,
          loose: data.loose,
          looseClean: data.looseClean,
          pieces: data.pieces,
          pieceWeight: data.pieceWeight,
          state: data.state,
        })
      ).data,
    onSuccess: refresh,
  });
  const deleteEntry = useMutation({
    mutationFn: async (entryId: string) =>
      (await apiClient.delete(`/v1/almacenes/inventarios/${id}/recuentos/${entryId}`)).data,
    onSuccess: refresh,
  });
  const setShelf = useMutation({
    mutationFn: async (data: { warehouseId: string; productId: string; shelf: number | null }) =>
      (
        await apiClient.put(`/v1/almacenes/${data.warehouseId}/baldas/${data.productId}`, {
          shelf: data.shelf,
        })
      ).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  const complete = useMutation({
    // apiClient desenvuelve { success, data } → llega el resultado directamente.
    mutationFn: async (data: { zeroUncounted: boolean }) =>
      (await apiClient.post<InventoryCloseResult>(`/v1/almacenes/inventarios/${id}/completar`, data)).data,
    onSuccess: invalidateAll,
  });
  const discard = useMutation({
    mutationFn: async () => (await apiClient.delete(`/v1/almacenes/inventarios/${id}`)).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: LIST_KEY }),
  });
  return { ...detail, inventory: detail.data, addEntry, deleteEntry, setShelf, complete, discard };
}
