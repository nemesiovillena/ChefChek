'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';

export type PurchaseOrderStatus =
  | 'BORRADOR'
  | 'PENDIENTE_ENVIO'
  | 'ENVIADO'
  | 'RECIBIDO_PARCIAL'
  | 'RECIBIDO'
  | 'CANCELADO';

export interface PurchaseOrderLine {
  id: string;
  productId: string;
  quantity: number;
  unit?: string | null;
  expectedPrice?: number | null;
  receivedQuantity?: number | null;
  receivedPrice?: number | null;
  receivedSourceQuantity?: number | null;
  receivedSourceUnit?: string | null;
  /** Solo en el detalle: lo recibido cubre lo pedido (con tolerancias). */
  covered?: boolean;
  /** Solo en el detalle: viene en un albarán vinculado aún sin confirmar. */
  inUnconfirmedAlbaran?: boolean;
  /**
   * Solo en el detalle: false si el artículo se vende a peso y se pidió en
   * piezas/bolsas/cajas; entonces no se habla de faltas ni sobras.
   */
  quantityComparable?: boolean;
  lineNotes?: string | null;
  product?: {
    id: string;
    name: string;
    referenceUnit: string;
    purchaseFormat: string;
  };
}

export type IncidentKind = 'NO_LLEGADO' | 'CANTIDAD' | 'MAL_ESTADO' | 'EQUIVOCADO' | 'OTRO';
export type IncidentResolution = 'LO_TRAEN' | 'ABONO' | 'DEVUELTO' | 'OTRA';

/** Incidencia del pedido: abierta hasta que alguien la cierra. */
export interface PurchaseOrderIncident {
  id: string;
  productId: string | null;
  product?: { id: string; name: string } | null;
  kind: IncidentKind;
  resolution: IncidentResolution | null;
  note: string | null;
  photoUrl: string | null;
  status: 'ABIERTA' | 'RESUELTA';
  createdAt: string;
  resolvedAt: string | null;
  resolutionNote: string | null;
}

export interface PurchaseOrderEvent {
  id: string;
  type: string;
  channel?: string | null;
  userId?: string | null;
  payload?: Record<string, unknown> | null;
  createdAt: string;
}

export interface LinkedAlbaran {
  id: string;
  internalNumber: string;
  albaranNumber?: string | null;
  status: string;
  date: string;
}

export interface PurchaseInvoice {
  id: string;
  invoiceNumber: string;
  supplier: string;
  totalAmount: number;
  status: string;
  issuedAt: string;
  dueDate?: string | null;
  fileUrl?: string | null;
  albaranId?: string | null;
  purchaseOrderId?: string | null;
}

export interface PurchaseOrder {
  id: string;
  orderNumber: string;
  status: PurchaseOrderStatus;
  supplierId: string;
  locationId?: string | null;
  notes?: string | null;
  additionalItems?: string | null;
  sentAt?: string | null;
  sentVia?: string | null;
  expectedTotal: number;
  receivedTotal?: number | null;
  createdAt: string;
  supplier?: { id: string; name: string; orderMethods?: string[] };
  location?: { id: string; name: string } | null;
  lines?: PurchaseOrderLine[];
  events?: PurchaseOrderEvent[];
  albaranes?: LinkedAlbaran[];
  invoices?: PurchaseInvoice[];
  /** Solo en el listado: líneas e incidencias aún abiertas. */
  _count?: { lines: number; incidents?: number };
  /** Solo en el detalle: incidencias del pedido, recientes primero. */
  incidents?: PurchaseOrderIncident[];
}

export interface PurchaseOrderLineInput {
  productId: string;
  quantity: number;
  expectedPrice?: number;
  unit?: string;
  lineNotes?: string;
}

export interface PurchaseOrdersParams {
  page?: number;
  limit?: number;
  status?: PurchaseOrderStatus | '';
  view?: 'active' | 'history';
  supplierId?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
}

interface PaginatedOrders {
  data: PurchaseOrder[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const BASE_URL = '/v1/compras/pedidos';
const QUERY_KEY = 'purchase-orders';

export function usePurchaseOrders(params: PurchaseOrdersParams) {
  return useQuery<PaginatedOrders, Error>({
    queryKey: [QUERY_KEY, params],
    queryFn: async () => {
      // Solo params con valor: el DTO backend rechaza campos vacíos/extra
      const clean = Object.fromEntries(
        Object.entries(params).filter(([, v]) => v !== '' && v != null),
      );
      const response = await apiClient.get<PaginatedOrders>(BASE_URL, {
        params: clean,
      });
      return response.data;
    },
    placeholderData: (prev) => prev,
  });
}

export function usePurchaseOrder(id: string | null) {
  return useQuery<PurchaseOrder, Error>({
    queryKey: [QUERY_KEY, id],
    queryFn: async () => (await apiClient.get(`${BASE_URL}/${id}`)).data,
    enabled: !!id,
  });
}

/**
 * Invalidación común a toda mutación que cambia el estado de un pedido:
 * enviar/revertir modifica el estado "Pendiente de enviar" de su programación
 * y la card del dashboard que lo anuncia (además del badge de pedidos). Sin
 * esto, ambas se quedan stale hasta el siguiente refetch. Lo usan también
 * los hooks de otras vías (p. ej. use-order-sending, el diálogo "Enviar al
 * proveedor"), que cambian el estado por fuera de las transiciones.
 */
export function useInvalidateOrders() {
  const queryClient = useQueryClient();
  return () => {
    queryClient.invalidateQueries({ queryKey: [QUERY_KEY] });
    queryClient.invalidateQueries({ queryKey: ['purchase-schedules'] });
    queryClient.invalidateQueries({ queryKey: ['dashboard-kpis'] });
  };
}

export function useCreatePurchaseOrder() {
  const invalidate = useInvalidateOrders();
  return useMutation<
    PurchaseOrder,
    Error,
    {
      supplierId: string;
      locationId?: string;
      notes?: string;
      additionalItems?: string;
      lines: PurchaseOrderLineInput[];
    }
  >({
    mutationFn: async (data) => (await apiClient.post(BASE_URL, data)).data,
    onSuccess: invalidate,
  });
}

export function useUpdatePurchaseOrder() {
  const invalidate = useInvalidateOrders();
  return useMutation<
    PurchaseOrder,
    Error,
    {
      id: string;
      data: {
        locationId?: string;
        notes?: string;
        additionalItems?: string;
        lines?: PurchaseOrderLineInput[];
      };
    }
  >({
    mutationFn: async ({ id, data }) =>
      (await apiClient.patch(`${BASE_URL}/${id}`, data)).data,
    onSuccess: invalidate,
  });
}

export function useTransitionPurchaseOrder() {
  const invalidate = useInvalidateOrders();
  return useMutation<
    PurchaseOrder,
    Error,
    { id: string; status: PurchaseOrderStatus; reason?: string }
  >({
    mutationFn: async ({ id, status, reason }) =>
      (await apiClient.patch(`${BASE_URL}/${id}/estado`, { status, reason })).data,
    onSuccess: invalidate,
  });
}

export function useReportOrderIncident() {
  const invalidate = useInvalidateOrders();
  return useMutation<PurchaseOrder, Error, { id: string; formData: FormData }>({
    mutationFn: async ({ id, formData }) =>
      (await apiClient.post(`${BASE_URL}/${id}/incidencias`, formData)).data,
    onSuccess: invalidate,
  });
}

export function useUpdateOrderIncident() {
  const invalidate = useInvalidateOrders();
  return useMutation<
    PurchaseOrder,
    Error,
    {
      orderId: string;
      incidentId: string;
      resolution?: IncidentResolution;
      close?: boolean;
      resolutionNote?: string;
    }
  >({
    mutationFn: async ({ orderId, incidentId, ...body }) =>
      (await apiClient.patch(`${BASE_URL}/${orderId}/incidencias/${incidentId}`, body)).data,
    onSuccess: invalidate,
  });
}

export function useRevertPurchaseOrderStatus() {
  const invalidate = useInvalidateOrders();
  return useMutation<PurchaseOrder, Error, { id: string; reason: string }>({
    mutationFn: async ({ id, reason }) =>
      (await apiClient.patch(`${BASE_URL}/${id}/revertir`, { reason })).data,
    onSuccess: invalidate,
  });
}

export function useDeletePurchaseOrder() {
  const invalidate = useInvalidateOrders();
  return useMutation<PurchaseOrder, Error, string>({
    // URL con id a mano (la rama DELETE de useApiMutation descarta variables)
    mutationFn: async (id) => (await apiClient.delete(`${BASE_URL}/${id}`)).data,
    onSuccess: invalidate,
  });
}

// Pedidos "en curso" (aún requieren acción) vs "histórico" (cerrados, solo consulta).
export const ACTIVE_ORDER_STATUSES: PurchaseOrderStatus[] = [
  'BORRADOR',
  'PENDIENTE_ENVIO',
  'ENVIADO',
  'RECIBIDO_PARCIAL',
];
export const HISTORY_ORDER_STATUSES: PurchaseOrderStatus[] = [
  'RECIBIDO',
  'CANCELADO',
];

/** Etiquetas y colores M3 por estado, compartidos por tabla y detalle. */
export const ORDER_STATUS_META: Record<
  PurchaseOrderStatus,
  { label: string; className: string }
> = {
  BORRADOR: {
    label: 'Borrador',
    className:
      'bg-[var(--surface-container-high)] text-[var(--on-surface-variant)]',
  },
  PENDIENTE_ENVIO: {
    label: 'Pendiente de envío',
    className: 'bg-[var(--secondary-container)] text-[var(--on-surface)]',
  },
  ENVIADO: {
    // Verde: pedido ya enviado al proveedor; solo borde, para no confundirlo con RECIBIDO.
    label: 'Enviado',
    className: 'border border-success/40 text-success',
  },
  RECIBIDO_PARCIAL: {
    // Ámbar: señala desfase (recibido no coincide con lo pedido) sin ser un error bloqueante.
    label: 'Recibido parcial',
    className: 'bg-warning/10 text-warning',
  },
  RECIBIDO: {
    // Verde: recepción completa sin discrepancias, distinguible de "parcial".
    label: 'Recibido',
    className: 'bg-success/10 text-success',
  },
  CANCELADO: {
    label: 'Cancelado',
    className: 'bg-[var(--error-container)] text-[var(--on-error-container)]',
  },
};
