'use client';

import { useRouter } from 'next/navigation';
import {
  ExternalLink,
  Loader2,
  Mail,
  MessageCircle,
  Phone,
  Send,
  Undo2,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useNotification } from '@/components/notification-system';
import {
  canUndoWhatsappSend,
  useSendOrder,
  useSendPreview,
  useUndoWhatsappSend,
  type SendChannel,
} from '@/hooks/use-order-sending';
import type { PurchaseOrder } from '@/hooks/use-purchase-orders';

/**
 * Diálogo "Enviar pedido": ofrece solo los canales declarados en
 * Supplier.orderMethods. EMAIL envía de verdad (SMTP + PDF adjunto);
 * WhatsApp abre la app (whatsapp://, sin pestaña; wa.me como respaldo web) y
 * marca el pedido como enviado en ese momento, con «No lo he enviado» para
 * deshacerlo; teléfono/web son registro manual.
 */
export function SendOrderDialog({
  order,
  open,
  onOpenChange,
}: {
  order: PurchaseOrder;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const addNotification = useNotification();
  const { data: preview, isLoading, error } = useSendPreview(order.id, open);
  const sendMut = useSendOrder();
  const undoMut = useUndoWhatsappSend();
  const isSent = order.status === 'ENVIADO';

  const send = async (channel: SendChannel) => {
    try {
      await sendMut.mutateAsync({ orderId: order.id, channel });
      addNotification({
        type: 'success',
        title: `Pedido ${order.orderNumber} enviado`,
        message:
          channel === 'EMAIL'
            ? `Email con PDF enviado a ${preview?.email}`
            : `Registrado como enviado por ${channel}`,
      });
      onOpenChange(false);
      router.push('/dashboard/compras');
    } catch (e) {
      addNotification({
        type: 'error',
        title: 'No se pudo enviar',
        message: e instanceof Error ? e.message : 'Error desconocido',
      });
    }
  };

  // El diálogo sigue abierto: al volver de WhatsApp se puede deshacer o abrir
  // WhatsApp Web si la aplicación no estaba instalada.
  const markOnWhatsappOpen = () => {
    if (isSent || sendMut.isPending) return;
    sendMut.mutate(
      { orderId: order.id, channel: 'WHATSAPP' },
      {
        onError: (e) =>
          addNotification({
            type: 'error',
            title: 'El pedido no se ha marcado como enviado',
            message: `${e.message}. Si has mandado el mensaje, pulsa «Marcar enviado».`,
          }),
      },
    );
  };

  const undoSend = async () => {
    try {
      await undoMut.mutateAsync(order.id);
      addNotification({
        type: 'info',
        title: `Pedido ${order.orderNumber} en Borrador`,
        message: 'Sigue pendiente de enviar al proveedor.',
      });
    } catch (e) {
      addNotification({
        type: 'error',
        title: 'No se pudo deshacer el envío',
        message: e instanceof Error ? e.message : 'Error desconocido',
      });
    }
  };

  const channelRow =
    'flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--outline-variant)] px-4 py-3';
  const primaryBtn =
    'flex min-h-11 items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50';
  const outlineBtn =
    'flex min-h-11 items-center gap-2 rounded-xl border border-[var(--outline-variant)] px-4 py-2 text-sm font-medium text-[var(--on-surface)] hover:bg-[var(--surface-container-low)] disabled:opacity-50';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Enviar {order.orderNumber}</DialogTitle>
          <DialogDescription>
            {order.supplier?.name}
            {isSent ? '' : ' · elige el canal del proveedor'}
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-[var(--on-surface-variant)]">
            <Loader2 className="h-5 w-5 animate-spin" /> Preparando envío...
          </div>
        ) : error ? (
          <div className="rounded-xl bg-[var(--error-container)] p-4 text-sm text-[var(--on-error-container)]">
            {error.message}
          </div>
        ) : preview ? (
          <div className="space-y-4">
            {isSent && (
              <div
                role="status"
                className="rounded-xl border border-success/40 px-4 py-3 text-sm text-[var(--on-surface)]"
              >
                <p className="font-medium">Pedido marcado como enviado</p>
                <p className="mt-1 text-[var(--on-surface-variant)]">
                  ChefChek no puede saber si el mensaje salió. Si no llegaste a
                  mandarlo, pulsa «No lo he enviado».
                </p>
              </div>
            )}
            <div>
              <p className="mb-1 text-xs font-medium text-[var(--on-surface-variant)]">
                Mensaje para el proveedor
              </p>
              <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl bg-[var(--surface-container-low)] p-3 text-sm leading-relaxed text-[var(--on-surface)]">
                {preview.text}
              </pre>
            </div>

            {preview.channels.length === 0 && (
              <p className="text-sm text-[var(--on-surface-variant)]">
                El proveedor no tiene canales de pedido configurados. Edítalo en
                la gestión de proveedores.
              </p>
            )}

            {!isSent && preview.channels.includes('EMAIL') && (
              <div className={channelRow}>
                <div className="flex items-center gap-2 text-sm text-[var(--on-surface)]">
                  <Mail className="h-4 w-4 text-[var(--primary)]" />
                  {preview.email ?? 'Sin email en el proveedor'}
                </div>
                <button
                  onClick={() => send('EMAIL')}
                  disabled={!preview.email || sendMut.isPending}
                  className={primaryBtn}
                >
                  {sendMut.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  Enviar email con PDF
                </button>
              </div>
            )}

            {preview.channels.includes('WHATSAPP') && (
              <div className={channelRow}>
                <div className="flex items-center gap-2 text-sm text-[var(--on-surface)]">
                  <MessageCircle className="h-4 w-4 text-[var(--primary)]" />
                  WhatsApp
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {preview.whatsappAppUrl ? (
                    <a
                      href={preview.whatsappAppUrl}
                      onClick={markOnWhatsappOpen}
                      className={isSent ? outlineBtn : primaryBtn}
                    >
                      <ExternalLink className="h-4 w-4" />
                      {isSent ? 'Abrir otra vez' : 'Abrir WhatsApp'}
                    </a>
                  ) : (
                    <span className="text-sm text-[var(--on-surface-variant)]">
                      Sin número de WhatsApp en el proveedor
                    </span>
                  )}
                  {preview.whatsappUrl && (
                    <a
                      href={preview.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={markOnWhatsappOpen}
                      className="inline-flex min-h-11 items-center text-xs text-[var(--on-surface-variant)] underline"
                    >
                      ¿Sin app? WhatsApp Web
                    </a>
                  )}
                  {!isSent && (
                    <button
                      onClick={() => send('WHATSAPP')}
                      disabled={sendMut.isPending}
                      title="Si ya lo mandaste, márcalo sin abrir WhatsApp"
                      className={outlineBtn}
                    >
                      Marcar enviado
                    </button>
                  )}
                </div>
              </div>
            )}

            {!isSent && preview.channels.includes('PHONE') && (
              <div className={channelRow}>
                <div className="flex items-center gap-2 text-sm text-[var(--on-surface)]">
                  <Phone className="h-4 w-4 text-[var(--primary)]" />
                  {preview.phone ?? 'Sin teléfono en el proveedor'}
                </div>
                <div className="flex gap-2">
                  {preview.phone && (
                    <a href={`tel:${preview.phone}`} className={outlineBtn}>
                      Llamar
                    </a>
                  )}
                  <button
                    onClick={() => send('PHONE')}
                    disabled={sendMut.isPending}
                    className={primaryBtn}
                  >
                    Pedido comunicado
                  </button>
                </div>
              </div>
            )}

            {!isSent && preview.channels.includes('WEB') && (
              <div className={channelRow}>
                <span className="text-sm text-[var(--on-surface)]">
                  Pedido hecho en la web del proveedor
                </span>
                <button
                  onClick={() => send('WEB')}
                  disabled={sendMut.isPending}
                  className={primaryBtn}
                >
                  Marcar enviado
                </button>
              </div>
            )}

            {isSent && (
              <div className="flex flex-wrap justify-end gap-2">
                {canUndoWhatsappSend(order) && (
                  <button
                    onClick={undoSend}
                    disabled={undoMut.isPending}
                    className={outlineBtn}
                  >
                    <Undo2 className="h-4 w-4" /> No lo he enviado
                  </button>
                )}
                <button
                  onClick={() => {
                    onOpenChange(false);
                    router.push('/dashboard/compras');
                  }}
                  className={primaryBtn}
                >
                  Volver a Compras
                </button>
              </div>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
