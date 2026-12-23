/**
 * Albaran API client — handles all albaran-related API calls
 */

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

// Types
export type AlbaranStatus = 'PENDIENTE' | 'REVISADO' | 'CONFIRMADO' | 'ARCHIVADO';
export type MatchStatus = 'NUEVO' | 'MATCH_ALTO' | 'MATCH_DUDOSO';
export type LineStatus = 'PENDIENTE' | 'CONFIRMADO' | 'RECHAZADO';

export interface AlbaranLine {
  id: string;
  articleNumber: string | null;
  lot: string | null;
  description: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  vatPercent: number;
  priceWithVat: number | null;
  /** Importe neto de la línea leído del papel (sin IVA, con descuento). null si el OCR no lo trajo. */
  totalPrice: number | null;
  /** Importe bruto de línea = cantidad × precio unidad (sin IVA, sin descuento). */
  lineAmount: number;
  matchStatus: MatchStatus;
  lineStatus: LineStatus;
  matchedProductId: string | null;
  matchedProduct: { id: string; name: string; netPrice: number; discountPercentage: number; purchasePrice: number } | null;
  confidence: number | null;
  /** Mejor candidato cuando NO hubo auto-match (MATCH_DUDOSO o NUEVO). Descartable con dismissSuggestion. */
  suggestedProductId: string | null;
  suggestedProduct: { id: string; name: string } | null;
  suggestionDismissed: boolean;
  /** Es la línea negativa de una devolución al proveedor. */
  returnAppliedHere?: { id: string } | null;
  /** Línea de un abono aparte que cubre una devolución (no se envía a Cuiner). */
  returnCoveredHere?: { id: string } | null;
  /** Qué es 1 ud cuando el precio no lo aclara: la caja entera o una unidad suelta. */
  unitBasis?: LineUnitBasis | null;
  /** Lo que dejaría la línea en la ficha al confirmar (solo en el detalle). */
  pricePreview?: LinePricePreview | null;
  /** Almacén elegido a mano en la línea; null = decide su artículo o categoría. */
  warehouseId?: string | null;
  /** Dónde entra (o entró) la línea. null en portes y tasas (solo en el detalle). */
  destination?: LineDestination | null;
}

export interface LineDestination {
  warehouseId: string;
  warehouseName: string;
  /** LINE = cambiado en este albarán; ALBARAN = el de la cabecera. */
  source: 'LINE' | 'PRODUCT' | 'CATEGORY' | 'ALBARAN';
  categoryName: string | null;
}

export type LineUnitBasis = 'FORMAT' | 'SINGLE';

/** Precio de la línea llevado al formato de compra, como lo guardará la confirmación. */
export interface LinePricePreview {
  /** € por formato que quedaría en la ficha; null si es regalo o abono. */
  formatPrice: number | null;
  /** € por formato que tiene ahora la ficha (o la oferta de este proveedor). */
  currentPrice: number | null;
  /** «ud» que el precio no aclara: hay que elegir caja o unidad suelta. */
  needsBasis: boolean;
  purchaseFormat: string | null;
  unitsPerFormat: number;
  referenceUnitSize: number;
  unitSize: number;
  referenceUnit: string | null;
}

export interface Albaran {
  id: string;
  tenantId: string;
  supplierId: string;
  supplier: { id: string; name: string; cifNif: string };
  albaranNumber: string;
  internalNumber: string | null;
  date: string;
  base: number;
  vatTotal: number;
  total: number;
  /** Al confirmar, usar el neto del papel como coste en las líneas con descuento (por defecto, sí). */
  applyDiscountToCost?: boolean;
  status: AlbaranStatus;
  /** Cuándo se marcó «Mercancía recibida». Null en los anteriores: su stock entra al confirmar. */
  receivedAt?: string | null;
  warehouseId: string | null;
  warehouse: { id: string; name: string } | null;
  purchaseOrderId: string | null;
  purchaseOrder: { id: string; orderNumber: string; status: string } | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  lines?: AlbaranLine[];
  _count?: { lines: number };
  /** Documento OCR crudo; extraction_method indica si extrajo la IA ('ai') o el fallback regex ('regex') */
  ocrRawData?: {
    extraction_method?: string;
    extraction_model?: string;
    confidence?: number;
    /** Nombre de proveedor tal como lo leyó el OCR, antes de intentar hacer match contra la BD */
    supplier_name?: string | null;
    /** Total leído del papel; vacío si la hoja que lleva el total no se subió o no se leyó */
    total_amount?: number | null;
  } | null;
}

export interface AlbaranListResponse {
  data: Albaran[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

export interface AlbaranFilters {
  supplierId?: string;
  status?: AlbaranStatus;
  dateFrom?: string;
  dateTo?: string;
  /** Vista Archivados: estado ARCHIVADO o fecha anterior a esta (YYYY-MM-DD). */
  olderThan?: string;
  /** Vista Pendientes: PENDIENTE y REVISADO (todo lo que falta por confirmar). */
  pending?: boolean;
  /** Solo albaranes sin pedido vinculado. */
  unlinked?: boolean;
  search?: string;
  /** Columna y sentido del orden; sin ellos, por fecha de subida. */
  sortBy?: AlbaranSortField;
  sortDir?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

export type AlbaranSortField = 'albaranNumber' | 'supplier' | 'date' | 'status' | 'lines' | 'total';

// Auth headers
export function getAuthHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const sessionId = localStorage.getItem('session_id');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (sessionId) headers['Authorization'] = `Bearer ${sessionId}`;
  const tenantSlug = localStorage.getItem('tenant_slug');
  if (tenantSlug) headers['X-Tenant-Slug'] = tenantSlug;
  return headers;
}

/**
 * El backend envuelve los errores como {success:false, error:{message}} —
 * leer solo `message` a nivel raíz dejaba el mensaje real oculto y el
 * usuario veía siempre el texto genérico de cada llamada.
 */
export function errorMessage(payload: unknown, fallback: string): string {
  const err = payload as { message?: string; error?: { message?: string } } | undefined;
  return err?.error?.message || err?.message || fallback;
}

/** Números de los botones de estado del listado. */
export interface AlbaranStatusCounts {
  all: number;
  pending: number;
  confirmed: number;
}

/**
 * Recuentos por estado. `since` (YYYY-MM-DD) acota "all" y "confirmed" a la
 * ventana de Activos; "pending" nunca tiene límite de fecha.
 */
export async function getAlbaranStatusCounts(since: string): Promise<AlbaranStatusCounts> {
  const url = `${API_BASE_URL}/v1/albaranes/status-counts?since=${encodeURIComponent(since)}`;
  const response = await fetch(url, { method: 'GET', headers: getAuthHeaders() });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error fetching counts' }));
    throw new Error(errorMessage(error, 'Error fetching counts'));
  }
  return response.json();
}

// List albaranes with filters
export async function listAlbaranes(filters: AlbaranFilters = {}): Promise<AlbaranListResponse> {
  const params = new URLSearchParams();
  if (filters.supplierId) params.append('supplierId', filters.supplierId);
  if (filters.status) params.append('status', filters.status);
  if (filters.dateFrom) params.append('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.append('dateTo', filters.dateTo);
  if (filters.olderThan) params.append('olderThan', filters.olderThan);
  if (filters.pending) params.append('pending', 'true');
  if (filters.unlinked) params.append('unlinked', 'true');
  if (filters.search) params.append('search', filters.search);
  if (filters.sortBy) params.append('sortBy', filters.sortBy);
  if (filters.sortDir) params.append('sortDir', filters.sortDir);
  if (filters.page) params.append('page', String(filters.page));
  if (filters.limit) params.append('limit', String(filters.limit));

  const queryString = params.toString();
  const url = `${API_BASE_URL}/v1/albaranes${queryString ? `?${queryString}` : ''}`;

  const response = await fetch(url, { method: 'GET', headers: getAuthHeaders() });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error fetching albaranes' }));
    throw new Error(errorMessage(error, 'Error fetching albaranes'));
  }
  return response.json();
}

export interface AlbaranWarehouseOption {
  id: string;
  name: string;
  isDefault: boolean;
}

/** Almacenes activos que se pueden elegir en un albarán (el predeterminado primero). */
export async function getAlbaranWarehouseOptions(): Promise<AlbaranWarehouseOption[]> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/almacenes`, {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error fetching warehouses' }));
    throw new Error(errorMessage(error, 'Error fetching warehouses'));
  }
  return response.json();
}

// Get single albaran with lines
export async function getAlbaran(id: string): Promise<Albaran> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/${id}`, {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error fetching albaran' }));
    throw new Error(errorMessage(error, 'Error fetching albaran'));
  }
  return response.json();
}

// Update albaran header
export async function updateAlbaran(
  id: string,
  data: {
    supplierId?: string;
    albaranNumber?: string;
    notes?: string;
    warehouseId?: string;
    /** Vincula un pedido de compra (conciliación); null para desvincular */
    purchaseOrderId?: string | null;
    /** Opt-in: aplicar el descuento de línea al coste al confirmar */
    applyDiscountToCost?: boolean;
  }
): Promise<Albaran> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/${id}`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error updating albaran' }));
    throw new Error(errorMessage(error, 'Error updating albaran'));
  }
  return response.json();
}

// Corrige la fecha del albarán (AAAA-MM-DD), también si está confirmado
export async function updateAlbaranDate(id: string, date: string): Promise<Albaran> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/${id}/date`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify({ date }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error updating date' }));
    throw new Error(errorMessage(error, 'Error al corregir la fecha'));
  }
  return response.json();
}

// Update albaran status
export async function updateStatus(id: string, status: AlbaranStatus): Promise<Albaran> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/${id}/status`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify({ status }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error updating status' }));
    throw new Error(errorMessage(error, 'Error updating status'));
  }
  return response.json();
}

// Update line
export async function updateLine(
  albaranId: string,
  lineId: string,
  data: {
    articleNumber?: string;
    lot?: string;
    description?: string;
    quantity?: number;
    unit?: string;
    unitPrice?: number;
    matchedProductId?: string;
    unitBasis?: LineUnitBasis | null;
    warehouseId?: string | null;
  }
): Promise<AlbaranLine> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/${albaranId}/lines/${lineId}`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error updating line' }));
    throw new Error(errorMessage(error, 'Error updating line'));
  }
  return response.json();
}

// Corregir el precio de una línea YA confirmada. No es una edición normal:
// el backend re-sincroniza oferta preferente, coste del artículo, histórico
// de precios y el pedido vinculado con el precio corregido.
export async function correctLinePrice(
  albaranId: string,
  lineId: string,
  data: { unitPrice: number; totalPrice?: number | null }
): Promise<AlbaranLine> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/${albaranId}/lines/${lineId}/correct-price`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error correcting price' }));
    throw new Error(errorMessage(error, 'Error al corregir el precio'));
  }
  return response.json();
}

// Corrige el IVA de una línea de un albarán ya confirmado
export async function correctLineVat(
  albaranId: string,
  lineId: string,
  vatPercent: number
): Promise<AlbaranLine> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/${albaranId}/lines/${lineId}/correct-vat`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify({ vatPercent }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error correcting VAT' }));
    throw new Error(errorMessage(error, 'Error al corregir el IVA'));
  }
  return response.json();
}

export async function correctLineQuantity(
  albaranId: string,
  lineId: string,
  quantity: number
): Promise<AlbaranLine> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/${albaranId}/lines/${lineId}/correct-quantity`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify({ quantity }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error correcting quantity' }));
    throw new Error(errorMessage(error, 'Error al corregir la cantidad'));
  }
  return response.json();
}

// Match line to product
export async function matchLine(albaranId: string, lineId: string, productId: string): Promise<AlbaranLine> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/${albaranId}/lines/${lineId}/match`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ productId }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error matching line' }));
    throw new Error(errorMessage(error, 'Error matching line'));
  }
  return response.json();
}

// Confirm line
export async function confirmLine(albaranId: string, lineId: string): Promise<AlbaranLine> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/${albaranId}/lines/${lineId}/confirm`, {
    method: 'PUT',
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error confirming line' }));
    throw new Error(errorMessage(error, 'Error confirming line'));
  }
  return response.json();
}

// Reject line
export async function rejectLine(albaranId: string, lineId: string): Promise<AlbaranLine> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/${albaranId}/lines/${lineId}/reject`, {
    method: 'PUT',
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error rejecting line' }));
    throw new Error(errorMessage(error, 'Error rejecting line'));
  }
  return response.json();
}

// Dismiss the auto-suggested product for a line (persists: won't resurface on re-match)
/** Quita el artículo enlazado (enlace equivocado): la línea vuelve a «nuevo» y se olvida el alias del proveedor. */
export async function unmatchLine(albaranId: string, lineId: string): Promise<AlbaranLine> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/${albaranId}/lines/${lineId}/match`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error al quitar el artículo' }));
    throw new Error(errorMessage(error, 'Error al quitar el artículo'));
  }
  return response.json();
}

export async function dismissSuggestion(albaranId: string, lineId: string): Promise<AlbaranLine> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/${albaranId}/lines/${lineId}/dismiss-suggestion`, {
    method: 'PUT',
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error dismissing suggestion' }));
    throw new Error(errorMessage(error, 'Error dismissing suggestion'));
  }
  return response.json();
}

// Delete albaran
export async function deleteAlbaran(id: string): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/${id}`, {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error deleting albaran' }));
    throw new Error(errorMessage(error, 'Error deleting albaran'));
  }
}

export interface AlbaranDuplicateMatch {
  id: string;
  albaranNumber: string;
  date: string;
  status: AlbaranStatus;
  total: number;
}

/**
 * Advisory-only: comprueba si ya existe un albarán del mismo proveedor con
 * el mismo número. No bloquea el alta. El backend descarta números
 * autogenerados (MANUAL-/OCR-/FALLBACK-) para no avisar en falso cuando
 * todavía no hay número real.
 */
export async function checkAlbaranDuplicate(
  supplierId: string,
  albaranNumber: string,
  excludeId?: string,
): Promise<AlbaranDuplicateMatch | null> {
  const params = new URLSearchParams({ supplierId, albaranNumber });
  if (excludeId) params.append('excludeId', excludeId);
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/check-duplicate?${params.toString()}`, {
    method: 'GET',
    headers: getAuthHeaders(),
  });
  if (!response.ok) {
    return null;
  }
  const json = await response.json();
  return json.data ?? null;
}

/** Add a manual line to an existing albarán. En uno CONFIRMADO exige
 *  matchedProductId: la línea nace confirmada y asienta stock/precios. */
export async function addAlbaranLine(
  albaranId: string,
  data: { description: string; quantity: number; unit: string; unitPrice: number; vatPercent?: number; lot?: string; matchedProductId?: string },
): Promise<{ success: boolean; data: AlbaranLine }> {
  const response = await fetch(`${API_BASE_URL}/v1/albaranes/${albaranId}/lines`, {
    method: 'POST',
    headers: { ...getAuthHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Error adding line' }));
    throw new Error(errorMessage(error, 'Error adding line'));
  }
  return response.json();
}
