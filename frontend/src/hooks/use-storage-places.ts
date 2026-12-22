import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';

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
      return queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
  return { ...query, categories: query.data?.categories ?? [], products: query.data?.products ?? [], save };
}
