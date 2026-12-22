import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCrud as createCrudHooks, useApiMutation, useApiQuery } from './use-api';
import apiClient from '@/lib/api-client';
import { formatUnitPrice } from '@/lib/utils';
import { PaginatedResponse } from '@/types/api.types';
import type { StockState } from '@/lib/stock-state';

export interface PurchaseFormat {
  id: string;
  name: string;
  format: string;
  price: number;
  createdAt: string;
}

export interface NutritionalInfo {
  id: string;
  energyKj?: number;
  energyKcal?: number;
  fat?: number;
  saturatedFat?: number;
  transFat?: number;
  monounsaturatedFat?: number;
  polyunsaturatedFat?: number;
  omega3?: number;
  cholesterol?: number;
  carbohydrates?: number;
  sugars?: number;
  protein?: number;
  salt?: number;
}

export interface ProductStock {
  id: string;
  quantity: number;
  /** Sucio (RAW, por defecto) o limpio (CLEAN). */
  state?: StockState;
  minimumStock: number;
  maximumStock?: number | null;
  warehouseId?: string | null;
  warehouse?: { id: string; name: string; isDefault: boolean } | null;
}

export interface WarehouseOption {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface ProductCategory {
  id: string;
  name: string;
  parentId?: string;
  parent?: { id: string; name: string };
}

export interface ProductSupplier {
  id: string;
  name: string;
}

export interface Product {
  id: string;
  name: string;
  description?: string;
  purchaseFormat: string;
  referenceUnit: string;
  unitsPerFormat: number;
  referenceUnitSize: number;
  unitSize: number; // auto-calculated: unitsPerFormat * referenceUnitSize
  purchasePrice: number;
  previousPurchasePrice: number;
  netPrice: number;
  // Delta del último cambio de precio con traza (sourceado del historial).
  // null/undefined si no hay historial → el badge de tendencia no se renderiza.
  latestPriceChange?: {
    previousPrice: number;
    newPrice: number;
    recordedAt: string;
    previousUnitSize?: number | null;
    newUnitSize?: number | null;
  } | null;
  profitMargin: number;
  discountPercentage: number;
  wastePercentage: number;
  yieldFactor: number;
  grossWeight?: number | null;
  netWeight?: number | null;
  /** kg o L de una pieza: para vender o recibir por unidades lo que se compra por kilo. */
  avgUnitWeight?: number | null;
  categoryId?: string;
  supplierId?: string;
  allergens: number[];
  iva: number;
  qr?: string;
  barcode?: string;
  lot?: string | null;
  brand?: string;
  hideAllergens: boolean;
  imageUrl?: string;
  isActive: boolean;
  tracksInventory: boolean;
  /** «Puede guardarse limpio»: además del stock sucio tiene stock limpio. */
  storedClean?: boolean;
  secondaryShelfLifeDays?: number | null;
  shelfLifeFrozenDays?: number | null;
  storageCondition?: string | null;
  storageTempMin?: number | null;
  storageTempMax?: number | null;
  tenantId: string;
  category?: ProductCategory;
  supplier?: ProductSupplier;
  purchaseFormats: PurchaseFormat[];
  nutritionalInfo?: NutritionalInfo;
  stocks: ProductStock[];
  lastPurchaseDate?: string | null;
  manualPurchaseDate?: string | null;
  purchaseDateSource?: 'albaran' | 'manual' | null;
  createdAt: string;
  updatedAt: string;
}

export interface NutritionalInfoInput {
  energyKj?: number;
  energyKcal?: number;
  fat?: number;
  saturatedFat?: number;
  transFat?: number;
  monounsaturatedFat?: number;
  polyunsaturatedFat?: number;
  omega3?: number;
  cholesterol?: number;
  carbohydrates?: number;
  sugars?: number;
  protein?: number;
  salt?: number;
}

export interface CreateProductData {
  name: string;
  description?: string;
  category?: string;
  supplier?: string;
  purchaseFormat?: string;
  referenceUnit?: string;
  unitsPerFormat?: number;
  referenceUnitSize?: number;
  purchasePrice?: number;
  wastePercentage?: number;
  profitMargin?: number;
  discountPercentage?: number;
  yieldFactor?: number;
  grossWeight?: number;
  netWeight?: number;
  avgUnitWeight?: number | null;
  allergens?: number[];
  iva?: number;
  qr?: string;
  barcode?: string;
  lot?: string;
  brand?: string;
  hideAllergens?: boolean;
  imageUrl?: string;
  tracksInventory?: boolean;
  storedClean?: boolean;
  nutritionalInfo?: NutritionalInfoInput;
  minimumStock?: number;
  maximumStock?: number;
  /** Mínimo/máximo por almacén (los sueltos van al predeterminado). */
  stockLevels?: { warehouseId: string; minimumStock: number; maximumStock: number | null }[];
  secondaryShelfLifeDays?: number;
  shelfLifeFrozenDays?: number;
  storageCondition?: string;
  storageTempMin?: number;
  storageTempMax?: number;
}

export interface UpdateProductData extends Partial<CreateProductData> {
  id: string;
  isActive?: boolean;
  manualPurchaseDate?: string | null;
}

export interface ProductsQuery {
  search?: string;
  category?: string;
  categoryIds?: string; // CSV; el frontend resuelve "padre incluye hijos" con el árbol de categorías
  supplier?: string;
  isActive?: boolean;
  stockStatus?: 'low' | 'empty';
  dateField?: 'createdAt' | 'lastPurchaseDate';
  dateFrom?: string;
  dateTo?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
  export?: boolean;
}

// useCrud is a hook factory (builds hooks, does not itself call React hooks);
// aliased to a non-hook name so it can run at module scope.
const {
  useGet,
  useCreate,
  useUpdate,
  useDelete,
} = createCrudHooks<Product, CreateProductData, UpdateProductData>('/v1/products', ['products']);

function buildProductsQueryString(query?: ProductsQuery): string {
  if (!query) return '';
  const params = new URLSearchParams();
  if (query.search) params.set('search', query.search);
  if (query.categoryIds) params.set('categoryIds', query.categoryIds);
  else if (query.category) params.set('category', query.category);
  if (query.supplier) params.set('supplier', query.supplier);
  if (query.isActive !== undefined) params.set('isActive', String(query.isActive));
  if (query.stockStatus) params.set('stockStatus', query.stockStatus);
  if (query.dateField) params.set('dateField', query.dateField);
  if (query.dateFrom) params.set('dateFrom', query.dateFrom);
  if (query.dateTo) params.set('dateTo', query.dateTo);
  if (query.sortBy) params.set('sortBy', query.sortBy);
  if (query.sortOrder) params.set('sortOrder', query.sortOrder);
  if (query.page) params.set('page', String(query.page));
  if (query.pageSize) params.set('limit', String(query.pageSize));
  if (query.export) params.set('export', 'true');
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

/**
 * Listado de artículos paginado/filtrado en servidor. La respuesta ya viene
 * desenvuelta por el interceptor global de apiClient: { data, total, page,
 * pageSize, totalPages, hasNext, hasPrevious } (ver api-client.ts).
 */
export function useProducts(query?: ProductsQuery) {
  return useApiQuery<PaginatedResponse<Product>>(
    ['products', JSON.stringify(query ?? {})],
    `/v1/products${buildProductsQueryString(query)}`
  );
}

export function useProduct(id: string, options?: { enabled?: boolean }) {
  return useGet(id, { enabled: !!id, ...options });
}

export function useCreateProduct() {
  return useCreate();
}

export function useUpdateProduct() {
  const queryClient = useQueryClient();
  return useUpdate({
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['products', variables.id] });
      // Coste de recetas: el backend lo calcula en vivo, pero el frontend
      // cachea /recipes/:id/calculate 5 min (staleTime). Sin esto, un
      // cambio de precio no se refleja hasta que expira la caché.
      queryClient.invalidateQueries({ queryKey: ['recipe-cost'] });
    },
  });
}

export function useDeleteProduct() {
  return useDelete();
}

/**
 * Aviso advisory pre-borrado: recetas/escandallos vivos que usan este artículo.
 * Llamada puntual (no react-query): se invoca al abrir el diálogo de borrado.
 * El interceptor global de apiClient desenvuelve { success, data } →
 * response.data ya es { count, recipes }.
 */
export interface ProductUsageRecipe {
  id: string;
  name: string;
}

export interface ProductUsage {
  count: number;
  recipes: ProductUsageRecipe[];
}

export async function getProductUsage(productId: string): Promise<ProductUsage> {
  const response = await apiClient.get<ProductUsage>(
    `/v1/products/${productId}/usage`,
  );
  return response.data;
}

/**
 * Fusiona `sourceId` en `targetId`: el artículo origen queda dado de baja
 * (recuperable en Papelera) y todas sus referencias (recetas, stock,
 * histórico de precios...) pasan al destino.
 */
export interface MergeProductResult {
  mergedInto: string;
  warnings: string[];
}

export function useMergeProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ sourceId, targetId }: { sourceId: string; targetId: string }) => {
      const response = await apiClient.post<MergeProductResult>(`/v1/products/${sourceId}/merge/${targetId}`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      queryClient.invalidateQueries({ queryKey: ['recipe-cost'] });
      queryClient.invalidateQueries({ queryKey: ['stock'] });
      queryClient.invalidateQueries({ queryKey: ['stock-movements'] });
    },
  });
}

/**
 * Descarta el aviso de "posible duplicado" entre dos artículos concretos.
 * El backend lo persiste en ambos sentidos: no vuelve a avisar al editar
 * ninguno de los dos contra el otro.
 */
export function useDismissDuplicate() {
  return useMutation({
    mutationFn: async ({ productId, dismissedProductId }: { productId: string; dismissedProductId: string }) => {
      const response = await apiClient.post<{ success: boolean }>(
        `/v1/products/${productId}/duplicate-dismissals/${dismissedProductId}`
      );
      return response.data;
    },
  });
}

export function useUploadProductImage() {
  return useApiMutation<{ url: string }, FormData>(
    '/v1/products/upload-image',
    'POST'
  );
}

/**
 * Factor de descuento fijo del proveedor (bruto × (1 − dto/100)). Espejo del
 * backend (product-costing.util.ts): el descuento reduce el precio de compra a
 * efectos de coste. Usado por getReferencePrice/getRealPrice para que el
 * listado y los exports muestren el precio efectivo, consistente con el
 * escandallo. También lo aplica normalizePrice (histórico/badge de tendencia)
 * para que el precio de referencia mostrado sea consistente con el listado.
 */
export function applyPurchaseDiscount(
  price: number,
  discountPercentage?: number | null,
): number {
  return price * (1 - (Number(discountPercentage ?? 0) / 100));
}

/** Calculate reference price: price per kg/L/und */
export function getReferencePrice(product: Product): number {
  const size = product.unitSize || 1;
  return applyPurchaseDiscount(product.purchasePrice / size, product.discountPercentage);
}

/**
 * Precio por unidad de referencia (€/kg-L-ud) a partir de un precio y un
 * unitSize sueltos. Usado por el historial de precios para comparar entradas
 * normalizadas en vez de purchasePrice crudo (evita variaciones falsas cuando
 * cambia el tamaño de caja/formato entre compras).
 */
export function normalizePrice(
  price: number,
  unitSize?: number | null,
  discountPercentage?: number | null,
): number {
  const perUnit = unitSize ? price / unitSize : price;
  return applyPurchaseDiscount(perUnit, discountPercentage);
}

/** Tolerancia relativa para considerar dos precios normalizados "iguales" —
 * misma constante que el backend (unit-conversions.ts), absorbe ruido de
 * redondeo al introducir cantidad/precio con precisión limitada. */
const REFERENCE_PRICE_EPSILON = 0.005; // 0.5%

/** ¿Cambió de verdad el precio entre dos valores ya normalizados a €/kg? */
export function referencePriceChanged(previous: number, current: number): boolean {
  if (previous === 0) return current !== 0;
  return Math.abs(current - previous) / Math.abs(previous) > REFERENCE_PRICE_EPSILON;
}

/** Format reference price for display: "5,00 €/kg" */
export function formatRefPrice(price: number, unit: string): string {
  return `${formatUnitPrice(price)}/${unit}`;
}

/**
 * Precio Real/kg: coste del kg limpio tras mermar. Usa product.yieldFactor
 * directamente (fuente de verdad persistida, ya sea derivado de una prueba de
 * rendimiento Peso Bruto/Neto o de un % de merma manual). null si el artículo
 * no tiene ningún dato de merma configurado.
 */
export function getRealPrice(product: Product): number | null {
  const hasYieldInfo = (!!product.grossWeight && !!product.netWeight) || product.wastePercentage > 0;
  if (!hasYieldInfo) return null;
  const unitSize = product.unitSize || 1;
  return applyPurchaseDiscount(
    product.purchasePrice / unitSize / (product.yieldFactor || 1),
    product.discountPercentage,
  );
}

/**
 * Ofertas de proveedor por artículo: un mismo Product puede tener varias
 * ofertas (mismo ingrediente, distintos proveedores/precios). La marcada
 * `isPreferred` es la que alimenta los campos planos del Product
 * (purchasePrice/netPrice/etc.), que es lo que leen getReferencePrice/
 * getRealPrice de arriba — sin cambios en esas funciones.
 */
export interface ProductSupplierOffer {
  id: string;
  productId: string;
  supplierId: string;
  supplier?: ProductSupplier;
  purchaseFormat: string;
  referenceUnit: string;
  unitsPerFormat: number;
  referenceUnitSize: number;
  unitSize: number;
  purchasePrice: number;
  previousPurchasePrice: number;
  netPrice: number;
  profitMargin: number;
  isPreferred: boolean;
  // Precio pactado con el proveedor (control de desviaciones, módulo Compras)
  agreedPrice: number | null;
  agreedAt: string | null;
  agreedUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierOfferInput {
  purchasePrice: number;
  netPrice?: number;
  purchaseFormat?: string;
  referenceUnit?: string;
  unitsPerFormat?: number;
  referenceUnitSize?: number;
  profitMargin?: number;
  /** null limpia un pacto existente; ausente = no tocar. */
  agreedPrice?: number | null;
  agreedUntil?: string | null;
}

function invalidateSupplierOffers(
  queryClient: ReturnType<typeof useQueryClient>,
  productId: string,
) {
  queryClient.invalidateQueries({ queryKey: ['products', productId, 'supplier-offers'] });
  queryClient.invalidateQueries({ queryKey: ['products', productId] });
  queryClient.invalidateQueries({ queryKey: ['products'] });
}

export function useProductSupplierOffers(productId: string) {
  return useApiQuery<ProductSupplierOffer[]>(
    ['products', productId, 'supplier-offers'],
    `/v1/products/${productId}/supplier-offers`,
    { enabled: !!productId }
  );
}

export function useCreateSupplierOffer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      productId,
      supplierId,
      ...data
    }: SupplierOfferInput & { productId: string; supplierId: string }) => {
      const res = await apiClient.post<ProductSupplierOffer>(
        `/v1/products/${productId}/supplier-offers`,
        { supplierId, ...data }
      );
      return res.data;
    },
    onSuccess: (_, variables) => invalidateSupplierOffers(queryClient, variables.productId),
  });
}

export function useUpdateSupplierOffer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      productId,
      offerId,
      ...data
    }: SupplierOfferInput & { productId: string; offerId: string }) => {
      const res = await apiClient.patch<ProductSupplierOffer>(
        `/v1/products/${productId}/supplier-offers/${offerId}`,
        data
      );
      return res.data;
    },
    onSuccess: (_, variables) => invalidateSupplierOffers(queryClient, variables.productId),
  });
}

export function useDeleteSupplierOffer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      productId,
      offerId,
      promoteOfferId,
    }: {
      productId: string;
      offerId: string;
      promoteOfferId?: string;
    }) => {
      const query = promoteOfferId ? `?promoteOfferId=${promoteOfferId}` : '';
      await apiClient.delete(`/v1/products/${productId}/supplier-offers/${offerId}${query}`);
    },
    onSuccess: (_, variables) => invalidateSupplierOffers(queryClient, variables.productId),
  });
}

export function useSetPreferredSupplierOffer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ productId, offerId }: { productId: string; offerId: string }) => {
      const res = await apiClient.post<ProductSupplierOffer>(
        `/v1/products/${productId}/supplier-offers/${offerId}/set-preferred`
      );
      return res.data;
    },
    onSuccess: (_, variables) => invalidateSupplierOffers(queryClient, variables.productId),
  });
}

/** Oferta de un proveedor vista desde el lado del proveedor (Ficha de Proveedor): incluye el producto asociado. */
export interface SupplierOfferWithProduct extends ProductSupplierOffer {
  product: { id: string; name: string; category?: { id: string; name: string } | null };
}

export function useSupplierOffers(supplierId: string | null) {
  return useApiQuery<SupplierOfferWithProduct[]>(
    ['suppliers', supplierId ?? '', 'offers'],
    `/v1/products/suppliers/${supplierId}/offers`,
    { enabled: !!supplierId }
  );
}

/** Resumen que devuelve el endpoint de relleno automático de imagen (Pexels). */
export interface BackfillImagesResult {
  processed: number;
  updated: number;
  skipped: number;
  failed: Array<{ id: string; name: string; reason: string }>;
  remaining: number;
}

/**
 * Mutación para asignar automáticamente la primera imagen de Pexels a los
 * artículos activos sin imageUrl. Procesa un lote por llamada; el llamador
 * itera hasta `remaining === 0`. El backend ya filtra por tenant.
 */
export function useBackfillProductImages() {
  return useApiMutation<BackfillImagesResult, void>(
    '/v1/products/backfill-images?limit=40',
    'POST'
  );
}

/** Almacenes activos para el desglose de stock del artículo (predeterminado primero). */
export function useProductWarehouseOptions() {
  return useApiQuery<WarehouseOption[]>(['product-warehouse-options'], '/v1/products/almacenes');
}
