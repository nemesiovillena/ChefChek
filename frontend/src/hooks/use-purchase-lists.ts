'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';
import { useApiQuery } from './use-api';
import type { PurchaseOrder } from './use-purchase-orders';

export interface PurchaseListItem {
  id: string;
  productId: string;
  defaultQuantity: number;
  /** Cantidad del checklist guardado; null = marcado sin cantidad. */
  draftQuantity?: number | null;
  sortOrder: number;
  product?: {
    id: string;
    name: string;
    referenceUnit: string;
    purchaseFormat: string;
  };
}

export interface PurchaseList {
  id: string;
  name: string;
  supplierId: string;
  locationId?: string | null;
  supplier?: { id: string; name: string };
  location?: { id: string; name: string } | null;
  items: PurchaseListItem[];
  /** Notas libres del usuario: no genera líneas de pedido ni afecta al coste. */
  notes?: string | null;
  /** Artículos fuera de catálogo (una línea por artículo); se transfieren al pedido al generar. */
  additionalItems?: string | null;
  /** Con fecha = checklist guardado sin pedir; null tras generar el pedido. */
  draftSavedAt?: string | null;
}

export interface PurchaseListItemInput {
  productId: string;
  defaultQuantity?: number;
}

export interface SupplierCatalogProduct {
  id: string;
  name: string;
  referenceUnit?: string;
  purchaseFormat?: string;
}

const BASE_URL = '/v1/compras/listas';
const QUERY_KEY = ['purchase-lists'];

/**
 * Catálogo completo (sin paginar) de artículos activos de un proveedor —
 * principal o con oferta activa en ProductSupplierOffer. Usa el endpoint
 * propio de Compras (no el listado de Artículos) para que funcione aunque el
 * rol tenga oculta la sección Artículos.
 */
export async function fetchSupplierCatalogProducts(
  supplierId: string,
): Promise<SupplierCatalogProduct[]> {
  const response = await apiClient.get<SupplierCatalogProduct[]>(
    '/v1/compras/product-options',
    { params: { supplierId } },
  );
  return response.data ?? [];
}

export interface CompraSupplierOption {
  id: string;
  name: string;
}

/**
 * Proveedores activos para los desplegables de Compras, accesibles aunque el
 * rol tenga oculta la sección Proveedores. Cuelga de la queryKey 'suppliers'
 * para refrescarse cuando se crea o edita un proveedor.
 */
export function useCompraSupplierOptions() {
  return useApiQuery<CompraSupplierOption[]>(
    ['suppliers', 'compras-options'],
    '/v1/compras/supplier-options',
  );
}

export function usePurchaseLists() {
  // Otro dispositivo o una programación pueden haber pedido ya el checklist:
  // al entrar se piden siempre los datos, aunque la caché siga vigente.
  return useApiQuery<PurchaseList[]>(QUERY_KEY, BASE_URL, {
    refetchOnMount: 'always',
  });
}

function useInvalidateLists() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });
}

export function useCreatePurchaseList() {
  const invalidate = useInvalidateLists();
  return useMutation<
    PurchaseList,
    Error,
    {
      name: string;
      supplierId: string;
      locationId?: string;
      items?: PurchaseListItemInput[];
      notes?: string;
      additionalItems?: string;
    }
  >({
    mutationFn: async (data) => (await apiClient.post(BASE_URL, data)).data,
    onSuccess: invalidate,
  });
}

export function useUpdatePurchaseList() {
  const invalidate = useInvalidateLists();
  return useMutation<
    PurchaseList,
    Error,
    {
      id: string;
      data: {
        name?: string;
        locationId?: string;
        items?: PurchaseListItemInput[];
        notes?: string;
        additionalItems?: string;
      };
    }
  >({
    mutationFn: async ({ id, data }) =>
      (await apiClient.patch(`${BASE_URL}/${id}`, data)).data,
    onSuccess: invalidate,
  });
}

export function useDeletePurchaseList() {
  const invalidate = useInvalidateLists();
  return useMutation<PurchaseList, Error, string>({
    mutationFn: async (id) => (await apiClient.delete(`${BASE_URL}/${id}`)).data,
    onSuccess: invalidate,
  });
}

export function useGenerateOrderFromList() {
  const queryClient = useQueryClient();
  return useMutation<
    PurchaseOrder,
    Error,
    {
      listId: string;
      locationId?: string;
      items?: { productId: string; quantity: number }[];
    }
  >({
    mutationFn: async ({ listId, ...data }) =>
      (await apiClient.post(`${BASE_URL}/${listId}/generar-pedido`, data)).data,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      // El backend limpia notes/additionalItems de la lista al generar el
      // pedido: sin esto, el editor seguía mostrando el estado local stale.
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });
}
