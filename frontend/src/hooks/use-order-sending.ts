'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';
import { useInvalidateOrders, type PurchaseOrder } from './use-purchase-orders';

export type SendChannel = 'EMAIL' | 'WHATSAPP' | 'PHONE' | 'WEB';

export interface SendPreview {
  orderNumber: string;
  status: string;
  channels: SendChannel[];
  text: string;
  email: string | null;
  phone: string | null;
  /** Enlace directo a la app (whatsapp://): no deja pestaña abierta. */
  whatsappAppUrl: string | null;
  /** Respaldo web (wa.me → WhatsApp Web), solo si no hay app. */
  whatsappUrl: string | null;
}

const ORDERS_URL = '/v1/compras/pedidos';

export function useSendPreview(orderId: string, enabled: boolean) {
  return useQuery<SendPreview, Error>({
    queryKey: ['purchase-orders', orderId, 'send-preview'],
    queryFn: async () =>
      (await apiClient.get(`${ORDERS_URL}/${orderId}/envio`)).data,
    enabled,
  });
}

export function useSendOrder() {
  const invalidate = useInvalidateOrders();
  return useMutation<
    PurchaseOrder,
    Error,
    { orderId: string; channel: SendChannel }
  >({
    mutationFn: async ({ orderId, channel }) =>
      (
        await apiClient.post(
          `${ORDERS_URL}/${orderId}/enviar`,
          { channel },
          // Al saltar a WhatsApp el móvil suspende la página: keepalive deja
          // que la petición termine.
          channel === 'WHATSAPP'
            ? { adapter: 'fetch', fetchOptions: { keepalive: true } }
            : undefined,
        )
      ).data,
    // También si falla: la petición pudo llegar aunque se perdiera la respuesta.
    onSettled: invalidate,
  });
}

/** «No lo he enviado»: devuelve a Borrador un pedido marcado al abrir WhatsApp. */
export function useUndoWhatsappSend() {
  const invalidate = useInvalidateOrders();
  return useMutation<PurchaseOrder, Error, string>({
    mutationFn: async (orderId) =>
      (await apiClient.patch(`${ORDERS_URL}/${orderId}/deshacer-envio`)).data,
    onSettled: invalidate,
  });
}

/** Enviado por WhatsApp y sin albarán: aún se puede decir que no salió. */
export function canUndoWhatsappSend(order: PurchaseOrder) {
  return (
    order.status === 'ENVIADO' &&
    order.sentVia === 'WHATSAPP' &&
    (order.albaranes ?? []).length === 0
  );
}

/** Abre el PDF del pedido en una pestaña nueva (blob autenticado). */
export async function openOrderPdf(orderId: string) {
  const response = await apiClient.get(`${ORDERS_URL}/${orderId}/pdf`, {
    responseType: 'blob',
  });
  const url = URL.createObjectURL(
    new Blob([response.data], { type: 'application/pdf' }),
  );
  window.open(url, '_blank');
}
