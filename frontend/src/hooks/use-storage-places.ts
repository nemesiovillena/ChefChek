import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';
import type { StockState } from '@/lib/stock-state';

export interface StorageCategory {
  id: string;
  name: string;
  parentId: string | null;
  productCount: number;
  /** null = sin decidir, o hereda de la categoría de arriba. */
  warehouseId: string | null;
}

export interface StorageProduct {
  id: string;
  name: string;
  categoryName: string | null;
  warehouseId: string;
}

interface StoragePlaces {
  categories: StorageCategory[];
  products: StorageProduct[];
  /** Quitados de su almacén sin decir aún dónde van. */
  undecided?: Omit<StorageProduct, 'warehouseId'>[];
}

const KEY = ['storage-places'];

/** Dónde se guarda cada categoría y los artículos que van a otro sitio. */
export function useStoragePlaces() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: KEY,
    queryFn: async () => (await apiClient.get<StoragePlaces>('/v1/almacenes/donde-se-guarda')).data,
  });
  const save = useMutation({
    mutationFn: async ({
      kind,
      id,
      warehouseId,
    }: {
      kind: 'categorias' | 'articulos';
      id: string;
      warehouseId: string | null;
    }) => (await apiClient.put(`/v1/almacenes/donde-se-guarda/${kind}/${id}`, { warehouseId })).data,
    onSuccess: () => {
      // Los albaranes sin confirmar proponen el sitio nuevo al abrirlos.
      queryClient.invalidateQueries({ queryKey: ['albaran'] });
      queryClient.invalidateQueries({ queryKey: ['warehouses'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      return queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
  return {
    ...query,
    categories: query.data?.categories ?? [],
    products: query.data?.products ?? [],
    undecided: query.data?.undecided ?? [],
    save,
  };
}

export interface WarehouseArticle {
  id: string;
  name: string;
  categoryName: string | null;
  unit: string;
  shelf: number | null;
  /** Lo que hay en este almacén, sucio y limpio (nunca se suman). */
  quantity: number;
  cleanQuantity: number;
  /** Almacén donde se guarda, si no es este. */
  storedIn: string | null;
  elsewhere: { warehouseName: string; quantity: number; state: StockState }[];
}

/** Artículos que se guardan en un almacén o tienen stock en él. */
export function useWarehouseArticles(warehouseId: string) {
  return useQuery({
    // Bajo «warehouses»: contar, mover o traspasar stock también la refresca.
    queryKey: ['warehouses', warehouseId, 'articles'],
    queryFn: async () =>
      (await apiClient.get<WarehouseArticle[]>(`/v1/almacenes/${warehouseId}/articulos`)).data,
  });
}
