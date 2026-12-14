'use client';

import { useState, useEffect } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useInvalidateOrders } from '@/hooks/use-purchase-orders';
import { useAuth } from '@/contexts/auth.context';
import { AlbaranWarehouseSelect } from '@/components/albaranes/albaran-warehouse-select';
import { useAlbaranDetail } from '@/hooks/use-albaran-detail';
import { buildAlbaranConfirmSummary } from '@/lib/albaran-confirm-summary';
import { AlbaranConfirmReviewDetails, AlbaranConfirmSummaryLine } from '@/components/albaranes/albaran-confirm-summary-text';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useAlbaranDuplicateCheck } from '@/hooks/use-albaran-duplicate-check';
import { updateStatus, deleteAlbaran, updateAlbaran, updateAlbaranDate } from '@/lib/api-albaran';
import { useNotification } from '@/components/notification-system';
import { useConfirm } from '@/contexts/confirm.context';
import { AlbaranStatusBadge } from '@/components/albaranes/albaran-status-badge';
import { OcrMethodBadge } from '@/components/albaranes/ocr-method-badge';
import { SupplierMatchBadge } from '@/components/albaranes/supplier-match-badge';
import { SupplierPickerDialog } from '@/components/albaranes/supplier-picker-dialog';
import { PurchaseOrderPickerDialog } from '@/components/albaranes/purchase-order-picker-dialog';
import { CuinerSendCard } from '@/components/albaranes/cuiner-send-card';
import { AlbaranTotalMismatchNotice } from '@/components/albaranes/albaran-total-mismatch-notice';
import { AlbaranReturnsPanel } from '@/components/albaranes/returns/albaran-returns-panel';
import { getDisplayTotals } from '@/lib/albaran-total-check';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2, ArrowLeft, Building2, Calendar, FileText, Trash2, CheckCircle, Archive, Eye, Edit2, ShoppingCart, ArrowUpRight, MoreHorizontal } from 'lucide-react';
import type { AlbaranStatus } from '@/lib/api-albaran';
import { albaranLabel } from '@/lib/albaran-display-number';

export default function AlbaranResumenPage() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const id = params.id as string;
  // Si se llegó desde un Pedido (ver ReceptionSection), "Confirmar" y "Volver"
  // deben regresar allí en vez de al listado de Albaranes por defecto.
  const returnTo = searchParams.get('returnTo');
  const backHref = returnTo || '/dashboard/albaranes';
  const backLabel = returnTo ? 'Volver al Pedido' : 'Volver a Albaranes';
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const { albaran, loading, error, refetch } = useAlbaranDetail(id);
  // Solo mientras se puede actuar sobre el albarán (borrarlo, cambiarlo de
  // proveedor): una vez CONFIRMADO/ARCHIVADO el stock ya está asentado y el
  // aviso ya no ayuda a evitar la duplicación.
  const isEditableStatus = albaran?.status === 'PENDIENTE' || albaran?.status === 'REVISADO';
  const { match: duplicateMatch } = useAlbaranDuplicateCheck(
    isEditableStatus ? albaran?.supplier?.id : undefined,
    albaran?.albaranNumber ?? '',
    id,
  );
  const [updating, setUpdating] = useState(false);
  const [supplierPickerOpen, setSupplierPickerOpen] = useState(false);
  const [orderPickerOpen, setOrderPickerOpen] = useState(false);
  const addNotification = useNotification();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const invalidateOrders = useInvalidateOrders();

  // Solo para el texto de la opción: las líneas de artículos con descuento
  // fijo se quedan en el precio unitario, para no descontar dos veces.
  const hasStandingDiscount = (albaran?.lines ?? []).some(
    (l) => (l.matchedProduct?.discountPercentage ?? 0) > 0,
  );

  // Marca el query del listado como stale. Sin esto, al volver a /albaranes
  // react-query sirve la caché anterior (staleTime global de 5 min) y el badge
  // de estado queda congelado en el valor previo hasta un refresco manual.
  // Los pedidos también: marcar la mercancía recibida, borrar el albarán o
  // cambiar su pedido mueven el pedido vinculado entre «en curso» e histórico.
  const invalidateList = () => {
    void queryClient.invalidateQueries({ queryKey: ['albaranes'] });
    invalidateOrders();
  };
  // Mutaciones que afectan al detalle Y al listado (proveedor, pedido):
  // refresca el detalle visible y marca el listado como stale.
  const handleDetailMutationSuccess = () => {
    invalidateList();
    refetch();
  };

  // "Usar el neto como coste" (marcado por defecto): solo visible si alguna línea trae un
  // neto del papel inferior al bruto (descuento real). Persiste el flag en la
  // cabecera; el stock service lo lee al confirmar para usar el precio neto.
  const handleToggleDiscount = async (checked: boolean) => {
    setUpdating(true);
    try {
      await updateAlbaran(id, { applyDiscountToCost: checked });
      handleDetailMutationSuccess();
    } catch (err) {
      addNotification({
        type: 'error',
        title: 'No se pudo actualizar',
        message: err instanceof Error ? err.message : 'Error al actualizar el albarán',
      });
    } finally {
      setUpdating(false);
    }
  };

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isAuthenticated, authLoading, router]);

  const handleStatusChange = async (newStatus: AlbaranStatus) => {
    if (!albaran) return;
    setUpdating(true);
    try {
      await updateStatus(id, newStatus);
      // El estado cambió en BD: invalida la caché del listado para que al
      // volver se muestre el nuevo estado.
      invalidateList();
      // Y la del propio detalle: sin esto, reabrir este albarán dentro del
      // staleTime global (5min) sirve el snapshot de antes de confirmar y la
      // pestaña Líneas sigue mostrando el CTA "Confirmar Albarán".
      void queryClient.invalidateQueries({ queryKey: ['albaran', id] });
      // Al confirmar, el usuario vuelve directamente al listado (o al Pedido
      // si llegó desde allí) en vez de quedarse en el resumen ya confirmado.
      if (newStatus === 'CONFIRMADO') {
        router.push(backHref);
        return;
      }
      refetch();
    } catch (err) {
      console.error('Error updating status:', err);
      // Refresca el estado real: el fallo puede llegar con el cambio ya
      // aplicado en BD y la caché (5 min) dejaría el CTA obsoleto visible.
      invalidateList();
      void queryClient.invalidateQueries({ queryKey: ['albaran', id] });
      refetch();
      addNotification({
        type: 'error',
        title: 'No se pudo actualizar',
        message: err instanceof Error ? err.message : 'Error al actualizar estado',
      });
    } finally {
      setUpdating(false);
    }
  };

  // Corrección de la fecha (en cualquier estado): el OCR a veces lee mal el
  // año escrito a mano. null = no se está editando.
  const [dateDraft, setDateDraft] = useState<string | null>(null);
  const [savingDate, setSavingDate] = useState(false);

  const handleSaveDate = async () => {
    if (!dateDraft) return;
    setSavingDate(true);
    try {
      await updateAlbaranDate(id, dateDraft);
      setDateDraft(null);
      // La tarjeta Cuiner muestra y avisa de la fecha: refrescarla también.
      void queryClient.invalidateQueries({ queryKey: ['cuiner', 'albaran', id] });
      handleDetailMutationSuccess();
    } catch (err) {
      addNotification({
        type: 'error',
        title: 'No se pudo corregir la fecha',
        message: err instanceof Error ? err.message : '',
      });
    } finally {
      setSavingDate(false);
    }
  };

  const handleDelete = async () => {
    if (!albaran) return;
    const number = albaran.albaranNumber || '';
    const ok = await confirm({
      title: 'Eliminar albarán',
      description: number
        ? `¿Estás seguro de eliminar el albarán ${number}? Esta acción no se puede deshacer.`
        : '¿Estás seguro de eliminar este albarán? Esta acción no se puede deshacer.',
      confirmText: 'Eliminar',
      variant: 'destructive',
    });
    if (!ok) return;

    setUpdating(true);
    try {
      await deleteAlbaran(id);
      // Marca el listado stale antes de navegar: sin esto, el albarán borrado
      // seguiría apareciendo en la caché hasta un refresco manual.
      invalidateList();
      router.push('/dashboard/albaranes');
    } catch (err) {
      console.error('Error deleting albaran:', err);
      addNotification({
        type: 'error',
        title: 'No se pudo eliminar',
        message: err instanceof Error ? err.message : 'Error al eliminar albarán',
      });
      setUpdating(false);
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('es-ES', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(amount);
  };

  const getNextStatusAction = (status: AlbaranStatus): { label: string; nextStatus: AlbaranStatus; icon: typeof CheckCircle } | null => {
    switch (status) {
      case 'PENDIENTE':
        return { label: 'Marcar como recibido', nextStatus: 'REVISADO', icon: Eye };
      case 'REVISADO':
        return { label: 'Confirmar albarán', nextStatus: 'CONFIRMADO', icon: CheckCircle };
      case 'CONFIRMADO':
        return { label: 'Archivar', nextStatus: 'ARCHIVADO', icon: Archive };
      default:
        return null;
    }
  };

  const canDelete = albaran?.status === 'PENDIENTE' || albaran?.status === 'REVISADO';
  const confirmSummary = albaran ? buildAlbaranConfirmSummary(albaran, albaran.lines ?? []) : null;

  // Misma regla que en Líneas: un clic, salvo subidas grandes o artículos nuevos.
  const handleConfirmAlbaran = async () => {
    if (confirmSummary?.needsReview) {
      const ok = await confirm({
        title: 'Revisa antes de confirmar',
        variant: 'warning',
        description: 'Confirmar actualiza precios y stock, y no se puede deshacer.',
        confirmText: 'Confirmar igualmente',
        cancelText: 'Revisar',
        children: <AlbaranConfirmReviewDetails summary={confirmSummary} />,
      });
      if (!ok) return;
    }
    await handleStatusChange('CONFIRMADO');
  };
  const canChangeSupplier = albaran?.status === 'PENDIENTE' || albaran?.status === 'REVISADO';

  if (authLoading || !isAuthenticated || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-text-muted" />
      </div>
    );
  }

  if (error || !albaran) {
    return (
      <div className="bg-error/10 border border-error/30 rounded-lg p-4">
        <p className="text-error">{error || 'Albarán no encontrado'}</p>
        <Button variant="outline" size="sm" onClick={refetch} className="mt-2">
          Reintentar
        </Button>
      </div>
    );
  }

  const nextAction = getNextStatusAction(albaran.status);
  const totals = getDisplayTotals(albaran);

  return (
    <div>
      <Button variant="ghost" onClick={() => router.push(backHref)} className="mb-4">
        <ArrowLeft className="mr-2 h-4 w-4" />
        {backLabel}
      </Button>

      <div className="mb-6">
        <AlbaranReturnsPanel albaran={albaran} onChanged={refetch} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Info */}
        <div className="lg:col-span-2">
          <Card>
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <CardTitle className="text-xl sm:text-2xl break-words">Albarán {albaranLabel(albaran)}</CardTitle>
                  {albaran.internalNumber && (
                    <p className="text-sm text-text-muted mt-1">Ref: {albaran.internalNumber}</p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2 whitespace-nowrap">
                  <AlbaranStatusBadge status={albaran.status} />
                  <OcrMethodBadge
                    extractionMethod={albaran.ocrRawData?.extraction_method}
                    extractionModel={albaran.ocrRawData?.extraction_model}
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              {duplicateMatch && (
                <div className="rounded-md border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">
                  Ya existe un albarán <strong>{duplicateMatch.albaranNumber}</strong> de este
                  proveedor ({formatDate(duplicateMatch.date)}, {duplicateMatch.status.toLowerCase()},{' '}
                  {formatCurrency(duplicateMatch.total)}). Revisa que no sea el mismo antes de confirmar.
                </div>
              )}
              <AlbaranTotalMismatchNotice albaran={albaran}>
                <button
                  type="button"
                  className="mt-1 font-medium underline"
                  onClick={() => router.push(`/dashboard/albaranes/${id}/lineas`)}
                >
                  Revisar líneas
                </button>
              </AlbaranTotalMismatchNotice>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-secondary-container/50 flex items-center justify-center">
                    <Building2 className="h-5 w-5 text-primary" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm text-text-muted">Proveedor</p>
                    <div className="flex items-center gap-2">
                      <p className="font-semibold">{albaran.supplier?.name || '-'}</p>
                      {canChangeSupplier && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setSupplierPickerOpen(true)}
                          aria-label="Cambiar proveedor"
                          className="h-6 px-2 text-primary hover:text-primary hover:bg-secondary-container/60"
                        >
                          <Edit2 className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                    {albaran.supplier?.cifNif && (
                      <p className="text-xs text-text-muted">CIF: {albaran.supplier.cifNif}</p>
                    )}
                    <SupplierMatchBadge
                      hasSupplier={!!albaran.supplier}
                      hasOcrData={!!albaran.ocrRawData}
                      ocrSupplierName={albaran.ocrRawData?.supplier_name}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-secondary-container/50 flex items-center justify-center">
                    <Calendar className="h-5 w-5 text-primary" />
                  </div>
                  <div>
                    <p className="text-sm text-text-muted">Fecha</p>
                    {dateDraft === null ? (
                      <div className="flex items-center gap-2">
                        <p className="font-semibold">{formatDate(albaran.date)}</p>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDateDraft(albaran.date.slice(0, 10))}
                          className="h-6 px-2 text-primary hover:text-primary hover:bg-secondary-container/60"
                          title="Corregir la fecha"
                        >
                          <Edit2 className="h-3 w-3" />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="date"
                          value={dateDraft}
                          onChange={(e) => setDateDraft(e.target.value)}
                          className="rounded-md border border-line bg-transparent px-2 py-1 text-base"
                        />
                        <Button size="sm" onClick={handleSaveDate} disabled={savingDate || !dateDraft}>
                          {savingDate ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar'}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setDateDraft(null)} disabled={savingDate}>
                          Cancelar
                        </Button>
                      </div>
                    )}
                  </div>
                </div>

                <AlbaranWarehouseSelect albaran={albaran} onChanged={refetch} />

                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-secondary-container/50 flex items-center justify-center">
                    <FileText className="h-5 w-5 text-primary" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm text-text-muted">Líneas</p>
                    <div className="flex items-center gap-2">
                      <p className="font-semibold">{albaran.lines?.length || 0} líneas</p>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => router.push(`/dashboard/albaranes/${id}/lineas`)}
                        aria-label="Ver líneas del albarán"
                        className="h-6 px-2 text-primary hover:text-primary hover:bg-secondary-container/60"
                      >
                        <ArrowUpRight className="h-3 w-3" />
                      </Button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-warning/10 flex items-center justify-center">
                    <ShoppingCart className="h-5 w-5 text-warning" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm text-text-muted">Pedido vinculado</p>
                    <div className="flex items-center gap-2">
                      <p className="font-semibold">
                        {albaran.purchaseOrder?.orderNumber || 'Sin vincular'}
                      </p>
                      {canChangeSupplier && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setOrderPickerOpen(true)}
                          aria-label="Cambiar pedido vinculado"
                          className="h-6 px-2 text-primary hover:text-primary hover:bg-secondary-container/60"
                        >
                          <Edit2 className="h-3 w-3" />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {albaran.notes && (
                <div className="pt-4 border-t border-line-soft">
                  <p className="text-sm text-text-muted mb-1">Notas</p>
                  <p className="text-text-default">{albaran.notes}</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Sidebar - Totals and Actions */}
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Totales</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex justify-between text-sm">
                <span className="text-text-muted">Base imponible</span>
                <span className="font-medium">{formatCurrency(totals.base)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-text-muted">IVA</span>
                <span className="font-medium">{formatCurrency(totals.vatTotal)}</span>
              </div>
              {(albaran.lines || []).some(
                (l) =>
                  l.totalPrice !== null &&
                  l.totalPrice < l.lineAmount &&
                  Math.abs(l.totalPrice - l.lineAmount) > 0.005,
              ) &&
                albaran.status !== 'CONFIRMADO' &&
                albaran.status !== 'ARCHIVADO' && (
                  <label
                    className="flex items-start gap-2 pt-2 text-xs text-text-soft cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 rounded border-line"
                      checked={!!albaran.applyDiscountToCost}
                      disabled={updating}
                      onChange={(e) => handleToggleDiscount(e.target.checked)}
                    />
                    <span>
                      Usar el precio con descuento del papel como{" "}
                      <strong>coste</strong> al confirmar.
                      {hasStandingDiscount &&
                        " Los artículos con descuento fijo mantienen el suyo, para no descontar dos veces."}
                    </span>
                  </label>
                )}
              <div className="flex justify-between text-lg font-bold pt-3 border-t border-line-soft">
                <span>Total</span>
                <span className="text-primary">{formatCurrency(totals.total)}</span>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Acciones</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {nextAction?.nextStatus === 'CONFIRMADO' && confirmSummary && (
                <AlbaranConfirmSummaryLine
                  summary={confirmSummary}
                  warehouseName={albaran.warehouse?.name ?? null}
                />
              )}
              <div className="flex gap-2">
                {nextAction && (
                  <Button
                    className="flex-1"
                    onClick={() =>
                      nextAction.nextStatus === 'CONFIRMADO'
                        ? handleConfirmAlbaran()
                        : handleStatusChange(nextAction.nextStatus)
                    }
                    disabled={updating}
                  >
                    <nextAction.icon className="mr-2 h-4 w-4" />
                    {nextAction.label}
                  </Button>
                )}
                {/* Eliminar va aparte, en «⋯»: junto al botón principal y con el
                    mismo peso se pulsaba por error. */}
                {canDelete && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={<Button variant="outline" size="icon" aria-label="Más acciones" disabled={updating} />}
                    >
                      <MoreHorizontal className="h-4 w-4" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-44">
                      <DropdownMenuItem variant="destructive" onClick={handleDelete}>
                        <Trash2 className="h-4 w-4" />
                        Eliminar albarán
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            </CardContent>
          </Card>

          <CuinerSendCard albaranId={id} confirmed={albaran.status === 'CONFIRMADO'} />
        </div>
      </div>

      {/* Supplier Picker Dialog */}
      <SupplierPickerDialog
        open={supplierPickerOpen}
        onOpenChange={setSupplierPickerOpen}
        albaranId={id}
        currentSupplierId={albaran.supplier?.id}
        onSuccess={handleDetailMutationSuccess}
      />

      {/* Purchase Order Picker Dialog */}
      <PurchaseOrderPickerDialog
        open={orderPickerOpen}
        onOpenChange={setOrderPickerOpen}
        albaranId={id}
        supplierId={albaran.supplier?.id}
        albaranDate={albaran.date}
        currentPurchaseOrderId={albaran.purchaseOrderId}
        onSuccess={handleDetailMutationSuccess}
      />
    </div>
  );
}
