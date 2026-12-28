'use client';

import { Fragment, useState, useEffect } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useInvalidateOrders } from '@/hooks/use-purchase-orders';
import { useAuth } from '@/contexts/auth.context';
import { useNotification } from '@/components/notification-system';
import { useConfirm } from '@/contexts/confirm.context';
import { AlbaranWarehouseSelect } from '@/components/albaranes/albaran-warehouse-select';
import { useAlbaranDetail } from '@/hooks/use-albaran-detail';
import { confirmLine, rejectLine, updateStatus, updateAlbaran, matchLine as assignMatchedProduct, unmatchLine, dismissSuggestion, correctLineVat, correctLineQuantity } from '@/lib/api-albaran';
import { AlbaranReturnsPanel, returnLineIds } from '@/components/albaranes/returns/albaran-returns-panel';
import { useAlbaranReturns } from '@/hooks/use-albaran-returns';
import { LineMatchBadge } from '@/components/albaranes/line-match-badge';
import { formatQuantity } from '@/lib/utils';
import { resolveAlbaranLineCost } from '@/lib/albaran-line-cost';
import { linePriceChange } from '@/lib/albaran-line-price-change';
import { buildAlbaranConfirmSummary } from '@/lib/albaran-confirm-summary';
import { AlbaranConfirmReviewDetails, AlbaranConfirmSummaryLine } from '@/components/albaranes/albaran-confirm-summary-text';
import { LinePriceChangeBadge } from '@/components/albaranes/line-price-change-badge';
import { LinePricePreviewNote } from '@/components/albaranes/line-price-preview';
import { LineDestinationSelect, useAlbaranWarehouseOptions } from '@/components/albaranes/line-destination-select';
import { LineUnitBasisChoice } from '@/components/albaranes/line-unit-basis-choice';
import { OcrMethodBadge } from '@/components/albaranes/ocr-method-badge';
import { ProductPickerDialog } from '@/components/albaranes/product-picker-dialog';
import { SupplierPickerDialog } from '@/components/albaranes/supplier-picker-dialog';
import { CreateProductInline } from '@/components/albaranes/create-product-inline';
import { AddLineForm } from '@/components/albaranes/add-line-form';
import { EditableLineCell } from '@/components/albaranes/editable-line-cell';
import { CorrectPriceDialog } from '@/components/albaranes/correct-price-dialog';
import { AlbaranTotalMismatchNotice } from '@/components/albaranes/albaran-total-mismatch-notice';
import { getDisplayTotals } from '@/lib/albaran-total-check';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Loader2, CheckCircle, CheckCircle2, XCircle, Package, Search, Plus, Check, X, Clock, Pencil, Undo2, ArrowLeftRight } from 'lucide-react';
import { ALBARANES_LIST_PATH, safeReturnTo } from '@/lib/albaran-list-url';
import type { AlbaranLine, AlbaranStatus, LineStatus } from '@/lib/api-albaran';

// Móvil: la tabla de 10 columnas no cabe (quedaba recortada tras un scroll
// horizontal), así que por debajo de md cada fila se apila como una tarjeta
// de dos columnas. Son las mismas celdas —y sus editores inline—, solo cambia
// el display; la etiqueta de cada dato sale de data-label porque el thead se
// oculta.
const MOBILE_ROW = 'max-md:grid max-md:grid-cols-2 max-md:gap-x-4 max-md:gap-y-3 max-md:p-4';
const MOBILE_CELL =
  'max-md:block max-md:min-w-0 max-md:p-0 max-md:whitespace-normal max-md:before:mb-0.5 max-md:before:block max-md:before:text-xs max-md:before:text-muted-foreground max-md:before:content-[attr(data-label)]';
const MOBILE_CELL_FULL =
  'max-md:col-span-2 max-md:block max-md:min-w-0 max-md:p-0 max-md:whitespace-normal';
// Acciones: en escritorio iconos compactos con tooltip; en móvil no hay hover,
// así que ocupan el ancho, ganan altura táctil y muestran su nombre.
const LINE_ACTIONS_GRID =
  'grid grid-cols-2 gap-1 w-fit max-md:w-full max-md:gap-2 max-md:[&>button]:h-11 max-md:[&>button]:w-full max-md:[&>button]:gap-1.5';
const MOBILE_ACTION_LABEL = 'text-xs md:hidden';

export default function AlbaranLineasPage() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const id = params.id as string;
  // Si se llegó desde un Pedido (ver ReceptionSection), "Confirmar" y "Volver"
  // deben regresar allí en vez de al listado de Albaranes por defecto.
  const returnTo = searchParams.get('returnTo');
  const backHref = safeReturnTo(returnTo) ?? ALBARANES_LIST_PATH;
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const { albaran, loading, error, refetch } = useAlbaranDetail(id);
  const { data: albaranReturns } = useAlbaranReturns(id);
  const pendingReturnsCount = (albaranReturns ?? []).filter((r) => r.status === 'PENDIENTE').length;
  const returnRowIds = returnLineIds(albaranReturns);
  const [updating, setUpdating] = useState<string | null>(null);
  const showDestination = useAlbaranWarehouseOptions().length > 1;
  const addNotification = useNotification();
  const confirm = useConfirm();
  const queryClient = useQueryClient();
  const invalidateOrders = useInvalidateOrders();

  // Product picker dialog state
  const [pickerOpen, setPickerOpen] = useState(false);
  const [selectedLine, setSelectedLine] = useState<AlbaranLine | null>(null);

  // Inline product creation state
  const [creatingLine, setCreatingLine] = useState<string | null>(null);

  // Add manual line state
  const [showAddLine, setShowAddLine] = useState(false);

  // Corrección de precio post-confirmación: la línea abierta + un seq para
  // el key-reset (remonta el diálogo y rehidrata los drafts en cada apertura).
  const [correction, setCorrection] = useState<{ line: AlbaranLine; seq: number } | null>(null);

  // Cambio de estado (marcar mercancía recibida o confirmar) desde esta pestaña
  const [statusUpdating, setStatusUpdating] = useState(false);
  const [supplierPickerOpen, setSupplierPickerOpen] = useState(false);

  // Misma opción que la pestaña Resumen, también aquí porque el camino más
  // natural es confirmar desde Líneas. Los artículos con descuento fijo no
  // bloquean el resto: su línea se queda en el precio unitario.
  const hasStandingDiscount = (albaran?.lines ?? []).some(
    (l) => (l.matchedProduct?.discountPercentage ?? 0) > 0,
  );
  const hasLineDiscount = (albaran?.lines ?? []).some(
    (l) =>
      l.totalPrice !== null &&
      l.totalPrice < l.lineAmount &&
      Math.abs(l.totalPrice - l.lineAmount) > 0.005,
  );

  const handleToggleDiscount = async (checked: boolean) => {
    setStatusUpdating(true);
    try {
      await updateAlbaran(id, { applyDiscountToCost: checked });
      void queryClient.invalidateQueries({ queryKey: ['albaran', id] });
      refetch();
    } catch (err) {
      addNotification({
        type: 'error',
        title: 'No se pudo actualizar',
        message: err instanceof Error ? err.message : 'Error al actualizar el albarán',
      });
    } finally {
      setStatusUpdating(false);
    }
  };

  const handleAlbaranStatusChange = async (nextStatus: AlbaranStatus) => {
    setStatusUpdating(true);
    try {
      await updateStatus(id, nextStatus);
      // El estado cambió en BD: invalida la caché del listado Y del detalle
      // (staleTime global 5min) para que tanto el badge del listado como el
      // propio detalle (si se reabre este albarán) muestren el estado nuevo
      // en vez de servir el snapshot congelado de antes de confirmar — sin
      // esto el CTA "Confirmar Albarán" seguía apareciendo tras confirmar.
      void queryClient.invalidateQueries({ queryKey: ['albaranes'] });
      void queryClient.invalidateQueries({ queryKey: ['albaran', id] });
      // El pedido vinculado pasa a recibido: que Compras no lo siga mostrando.
      invalidateOrders();
      addNotification({
        type: 'success',
        title: nextStatus === 'CONFIRMADO' ? 'Albarán confirmado' : 'Mercancía recibida',
        message:
          nextStatus === 'CONFIRMADO'
            ? 'Precios actualizados. La mercancía ya cuenta en el almacén.'
            : 'La mercancía ya cuenta en el almacén. La oficina pondrá los precios al confirmar.',
        // Confirmar no se deshace y la pantalla vuelve al listado: el aviso se
        // queda con un enlace para revisar lo que se asentó.
        ...(nextStatus === 'CONFIRMADO' && {
          persistent: true,
          action: { label: 'Ver el albarán confirmado', href: `/dashboard/albaranes/${id}` },
        }),
      });
      // Confirmado = fin del flujo de revisión: vuelve directo al listado (o
      // al Pedido si llegó desde allí; paridad con la pestaña Resumen) en vez
      // de dejar al usuario varado en Líneas con que tenga que navegar
      // manualmente.
      if (nextStatus === 'CONFIRMADO') {
        router.push(backHref);
        return;
      }
      refetch();
    } catch (err) {
      // El fallo puede llegar con el cambio ya aplicado en BD (red caída tras
      // escribir, otro dispositivo, revert del backend): sin refrescar, la
      // caché de 5 min seguía mostrando "Confirmar Albarán" y el reintento
      // chocaba con "CONFIRMADO → CONFIRMADO".
      void queryClient.invalidateQueries({ queryKey: ['albaranes'] });
      void queryClient.invalidateQueries({ queryKey: ['albaran', id] });
      invalidateOrders();
      refetch();
      addNotification({
        type: 'error',
        title: 'No se pudo actualizar',
        message: err instanceof Error ? err.message : 'Error al actualizar estado',
      });
    } finally {
      setStatusUpdating(false);
    }
  };

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isAuthenticated, authLoading, router]);

  const handleConfirmLine = async (lineId: string) => {
    setUpdating(lineId);
    try {
      await confirmLine(id, lineId);
      refetch();
    } catch (err) {
      console.error('Error confirming line:', err);
      addNotification({
        type: 'error',
        title: 'No se pudo confirmar',
        message: err instanceof Error ? err.message : 'Error al confirmar línea',
      });
    } finally {
      setUpdating(null);
    }
  };

  const handleRejectLine = async (lineId: string) => {
    setUpdating(lineId);
    try {
      await rejectLine(id, lineId);
      refetch();
    } catch (err) {
      console.error('Error rejecting line:', err);
      addNotification({
        type: 'error',
        title: 'No se pudo rechazar',
        message: err instanceof Error ? err.message : 'Error al rechazar línea',
      });
    } finally {
      setUpdating(null);
    }
  };

  /**
   * Recupera una línea rechazada. El stock y los precios se aplican al
   * confirmar el albarán, así que en uno ya confirmado la línea recuperada
   * cuenta para el total pero no mueve almacén: se avisa antes.
   */
  const handleRecoverLine = async (line: AlbaranLine) => {
    if (albaran?.status === 'CONFIRMADO') {
      const ok = await confirm({
        title: 'Recuperar línea',
        description: `«${line.description}» volverá a contar en el total del albarán, pero no entrará en stock ni actualizará precios porque el albarán ya está confirmado.`,
        confirmText: 'Recuperar',
        variant: 'warning',
      });
      if (!ok) return;
    }
    await handleConfirmLine(line.id);
  };

  const handleAcceptSuggestion = async (line: AlbaranLine) => {
    if (!line.suggestedProductId) return;
    setUpdating(line.id);
    try {
      await assignMatchedProduct(id, line.id, line.suggestedProductId);
      refetch();
    } catch (err) {
      addNotification({
        type: 'error',
        title: 'No se pudo asignar',
        message: err instanceof Error ? err.message : 'Error al asignar la sugerencia',
      });
    } finally {
      setUpdating(null);
    }
  };

  const handleUnmatchLine = async (line: AlbaranLine) => {
    setUpdating(line.id);
    try {
      await unmatchLine(id, line.id);
      refetch();
    } catch (err) {
      addNotification({
        type: 'error',
        title: 'No se pudo quitar el artículo',
        message: err instanceof Error ? err.message : 'Error al quitar el artículo',
      });
    } finally {
      setUpdating(null);
    }
  };

  const handleDismissSuggestion = async (line: AlbaranLine) => {
    setUpdating(line.id);
    try {
      await dismissSuggestion(id, line.id);
      refetch();
    } catch (err) {
      addNotification({
        type: 'error',
        title: 'No se pudo descartar',
        message: err instanceof Error ? err.message : 'Error al descartar la sugerencia',
      });
    } finally {
      setUpdating(null);
    }
  };

  const handleOpenPicker = (line: AlbaranLine) => {
    setSelectedLine(line);
    setPickerOpen(true);
  };

  const handleOpenCreate = (line: AlbaranLine) => {
    setCreatingLine(line.id);
  };

  const handleCreateSuccess = () => {
    setCreatingLine(null);
    refetch();
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(amount);
  };

  /** Whether a line can be edited (only PENDIENTE lines) */
  const isEditable = (line: AlbaranLine) => line.lineStatus === 'PENDIENTE';

  /** Cantidad y unidad: también en líneas ya ✓ mientras el albarán no esté
   *  confirmado. Confirmar la línea solo marca el vínculo; stock, lote y coste
   *  se asientan al confirmar el albarán, así que corregir el peso o las
   *  unidades leídas (manuscritos) antes de eso no deja nada descuadrado. */
  const canEditQuantity = (line: AlbaranLine) =>
    line.lineStatus !== 'RECHAZADO' &&
    albaran?.status !== 'CONFIRMADO' &&
    albaran?.status !== 'ARCHIVADO';

  /** Cambiar o quitar el artículo enlazado (enlace equivocado) mientras el
   *  albarán no esté confirmado: hasta entonces el enlace no ha movido stock
   *  ni precio. Quitarlo también olvida el alias aprendido del proveedor. */
  const canRelink = (line: AlbaranLine) =>
    !!line.matchedProduct &&
    line.lineStatus !== 'RECHAZADO' &&
    albaran?.status !== 'CONFIRMADO' &&
    albaran?.status !== 'ARCHIVADO';

  /** Corrección de precio: solo en albaranes confirmados, líneas confirmadas
   *  con artículo vinculado (sin artículo no hay coste que re-sincronizar). */
  const canCorrectPrice = (line: AlbaranLine) =>
    albaran?.status === 'CONFIRMADO' &&
    line.lineStatus === 'CONFIRMADO' &&
    !!line.matchedProduct;

  /** Corrección de IVA: en albaranes confirmados, cualquier línea que cuente
   *  para el total. El IVA no afecta a stock ni costes, así que no exige
   *  artículo vinculado como el precio. */
  const canCorrectVat = (line: AlbaranLine) =>
    albaran?.status === 'CONFIRMADO' && line.lineStatus !== 'RECHAZADO';

  /** Corrección de cantidad: en albaranes confirmados, líneas confirmadas
   *  (son las que dieron entrada a stock). Ajusta stock y lote por la
   *  diferencia en el servidor. */
  const canCorrectQuantity = (line: AlbaranLine) =>
    albaran?.status === 'CONFIRMADO' && line.lineStatus === 'CONFIRMADO';

  const handleLineCorrected = () => {
    void queryClient.invalidateQueries({ queryKey: ['albaran', id] });
    // La tarjeta de envío a Cuiner recalcula el total con el IVA nuevo.
    void queryClient.invalidateQueries({ queryKey: ['cuiner', 'albaran', id] });
    refetch();
  };

  const getLineStatusBadge = (status: LineStatus) => {
    // Badge de solo icono (con tooltip) en vez de texto: la palabra completa
    // ("Pendiente"/"Confirmado"/"Rechazado") era una de las columnas que más
    // ensanchaba la fila y la sacaba del viewport en iPad.
    const config: Record<LineStatus, { icon: typeof Clock; className: string; label: string }> = {
      PENDIENTE: { icon: Clock, className: 'bg-warning/10 text-warning', label: 'Pendiente' },
      CONFIRMADO: { icon: Check, className: 'bg-success/10 text-success', label: 'Confirmado' },
      RECHAZADO: { icon: X, className: 'bg-error/10 text-error', label: 'Rechazado' },
    };
    const { icon: Icon, className, label } = config[status];
    return (
      <span
        className={`inline-flex h-6 w-6 items-center justify-center rounded-full ${className}`}
        title={label}
        aria-label={label}
      >
        <Icon className="h-3.5 w-3.5" />
      </span>
    );
  };

  const renderLineActions = (line: AlbaranLine) => {
    // Sin texto para estados terminales: la columna Estado ya lo muestra
    // (icono con tooltip) y repetirlo aquí era la causa principal de que la
    // fila no cupiera entera en iPad.
    if (line.lineStatus === 'CONFIRMADO' || albaran?.status === 'ARCHIVADO') {
      return <span className="text-on-surface-variant" aria-label="Sin acciones">—</span>;
    }

    // Línea rechazada: se puede recuperar (p. ej. un cargo de logística que se
    // quitó y hace falta para que el total cuadre). Primero necesita artículo.
    if (line.lineStatus === 'RECHAZADO') {
      return (
        <div className={LINE_ACTIONS_GRID}>
          <Button
            size="icon-sm"
            variant="outline"
            onClick={() => handleOpenPicker(line)}
            title="Elegir artículo existente"
            className="text-primary border-primary/30 hover:bg-secondary-container/60"
          >
            <Search className="h-3.5 w-3.5" />
            <span className={MOBILE_ACTION_LABEL}>Elegir artículo</span>
          </Button>
          <Button
            size="icon-sm"
            variant="outline"
            onClick={() => handleRecoverLine(line)}
            disabled={updating === line.id || !line.matchedProduct}
            title={line.matchedProduct ? 'Recuperar línea' : 'Elige antes un artículo para recuperar la línea'}
            className="text-success hover:bg-success/10"
          >
            {updating === line.id ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Undo2 className="h-3.5 w-3.5" />
            )}
            <span className={MOBILE_ACTION_LABEL}>Recuperar</span>
          </Button>
        </div>
      );
    }

    // PENDIENTE lines - show actions based on matchStatus. Icon-only (con
    // title) y en grid de 2 columnas: en MATCH_DUDOSO/NUEVO caben hasta 4
    // botones (Elegir/Crear + Confirmar/Rechazar) en la misma celda, y en
    // fila única no cabían en el viewport de iPad.
    return (
      <div className={LINE_ACTIONS_GRID}>
        {(line.matchStatus === 'MATCH_DUDOSO' || line.matchStatus === 'NUEVO') &&
          creatingLine !== line.id && (
            <>
              {/* Puede ser un existente que el OCR no casó (o casó mal): ofrecer
                  vincular antes de crear un artículo paralelo (duplicado). */}
              <Button
                size="icon-sm"
                variant="outline"
                onClick={() => handleOpenPicker(line)}
                title="Elegir artículo existente"
                className={
                  line.matchStatus === 'MATCH_DUDOSO'
                    ? 'text-warning border-warning/30 hover:bg-warning/10'
                    : 'text-primary border-primary/30 hover:bg-secondary-container/60'
                }
              >
                <Search className="h-3.5 w-3.5" />
                <span className={MOBILE_ACTION_LABEL}>Elegir artículo</span>
              </Button>
              <Button
                size="icon-sm"
                variant="outline"
                onClick={() => handleOpenCreate(line)}
                title="Crear artículo nuevo"
                className="text-error border-error/30 hover:bg-error/10"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className={MOBILE_ACTION_LABEL}>Crear artículo</span>
              </Button>
            </>
          )}

        {/* Confirm/Reject buttons for all PENDIENTE lines */}
        {creatingLine !== line.id && (
          <>
            <Button
              size="icon-sm"
              variant="outline"
              onClick={() => handleConfirmLine(line.id)}
              disabled={updating === line.id}
              title="Confirmar línea"
              className="text-success hover:bg-success/10"
            >
              {updating === line.id ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle className="h-3.5 w-3.5" />
              )}
              <span className={MOBILE_ACTION_LABEL}>Confirmar</span>
            </Button>
            <Button
              size="icon-sm"
              variant="outline"
              onClick={() => handleRejectLine(line.id)}
              disabled={updating === line.id}
              title="Rechazar línea"
              className="text-error hover:bg-error/10"
            >
              <XCircle className="h-3.5 w-3.5" />
              <span className={MOBILE_ACTION_LABEL}>Rechazar</span>
            </Button>
          </>
        )}
      </div>
    );
  };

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
        <p className="text-error">
          {error
            ? 'No se pudo abrir el albarán. Comprueba la conexión y vuelve a intentarlo.'
            : 'Este albarán no existe o se ha borrado.'}
        </p>
        {error && <p className="mt-1 text-xs text-text-muted">Detalle: {error}</p>}
        <Button variant="outline" size="sm" onClick={refetch} className="mt-2">
          Reintentar
        </Button>
      </div>
    );
  }

  const lines = albaran.lines || [];
  const totals = getDisplayTotals(albaran);
  const confirmedCount = lines.filter((l) => l.lineStatus === 'CONFIRMADO').length;
  const confirmSummary = buildAlbaranConfirmSummary(albaran, lines);

  // Confirmar es un clic, salvo que algo merezca una segunda mirada: una subida
  // grande de precio o artículos que se van a crear.
  const handleConfirmAlbaran = async () => {
    if (confirmSummary.needsReview) {
      const ok = await confirm({
        title: 'Revisa antes de confirmar',
        variant: 'warning',
        description: confirmSummary.alreadyInStock
          ? 'Confirmar actualiza los precios, y no se puede deshacer.'
          : 'Confirmar actualiza precios y stock, y no se puede deshacer.',
        confirmText: 'Confirmar igualmente',
        cancelText: 'Revisar líneas',
        children: <AlbaranConfirmReviewDetails summary={confirmSummary} />,
      });
      if (!ok) return;
    }
    await handleAlbaranStatusChange('CONFIRMADO');
  };
  const pendingCount = lines.filter((l) => l.lineStatus === 'PENDIENTE').length;
  const rejectedCount = lines.filter((l) => l.lineStatus === 'RECHAZADO').length;
  // Confirmables en lote: solo las pendientes con producto ya asignado (el
  // backend rechaza confirmar una línea sin matchedProductId).
  const confirmableLines = lines.filter(
    (l) => l.lineStatus === 'PENDIENTE' && l.matchedProductId,
  );

  /** Confirmar en lote desde la cabecera (antes vivía en una barra bajo ella
   *  que repetía exactamente estos mismos contadores). */
  const handleConfirmAll = async () => {
    const unresolved = pendingCount - confirmableLines.length;
    await confirm({
      title: `Confirmar ${confirmableLines.length} línea${confirmableLines.length === 1 ? '' : 's'}`,
      description:
        'Se marcarán como confirmadas todas las líneas con producto asignado, sin tener que hacerlo una a una.',
      confirmText: 'Confirmar todas',
      variant: 'info',
      children:
        unresolved > 0 ? (
          <div className="rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-3 text-sm text-[var(--on-surface-variant)]">
            Quedarán <strong>{unresolved}</strong> línea{unresolved === 1 ? '' : 's'} pendiente
            {unresolved === 1 ? '' : 's'} sin producto asignado. Elígelas o créalas antes de
            confirmar el albarán.
          </div>
        ) : undefined,
      onConfirm: async () => {
        try {
          await Promise.all(confirmableLines.map((line) => confirmLine(id, line.id)));
          refetch();
        } catch (err) {
          console.error('Error confirming lines:', err);
          addNotification({
            type: 'error',
            title: 'No se pudieron confirmar',
            message: err instanceof Error ? err.message : 'Error al confirmar líneas',
          });
          throw err;
        }
      },
    });
  };

  return (
    <div>

      <Card className="mb-6">
        <CardHeader>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle className="text-lg">Líneas</CardTitle>
              <p className="text-sm text-text-muted mt-1">
                {lines.length} líneas
              </p>
              <div className="mt-2">
                <AlbaranWarehouseSelect albaran={albaran} onChanged={refetch} />
              </div>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-2 whitespace-nowrap">
              <OcrMethodBadge
                extractionMethod={albaran.ocrRawData?.extraction_method}
                extractionModel={albaran.ocrRawData?.extraction_model}
              />
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <AlbaranTotalMismatchNotice albaran={albaran} />
          {/* Contadores + confirmación en lote en un solo sitio: la barra que
              había justo debajo repetía estos mismos contadores. */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex flex-col gap-y-2">
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-warning" />
                  <span>{pendingCount} pendientes</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-success" />
                  <span>{confirmedCount} confirmadas</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full bg-error" />
                  <span>{rejectedCount} rechazadas</span>
                </div>
              </div>
              {/* Totales del albarán, los mismos que en Resumen, para revisar
                  IVA y total sin salir de las líneas. */}
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <span className="text-text-muted">
                  Base <span className="font-medium text-foreground">{formatCurrency(totals.base)}</span>
                </span>
                <span className="text-text-muted">
                  IVA <span className="font-medium text-foreground">{formatCurrency(totals.vatTotal)}</span>
                </span>
                <span className="font-semibold">
                  Total <span className="text-primary">{formatCurrency(totals.total)}</span>
                </span>
              </div>
            </div>
            {confirmableLines.length > 0 && (
              <Button onClick={handleConfirmAll} size="sm" className="max-sm:h-11 max-sm:w-full">
                <CheckCircle2 className="mr-2 h-4 w-4" />
                Confirmar {confirmableLines.length} línea{confirmableLines.length === 1 ? '' : 's'}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <div className="mb-4">
        <AlbaranReturnsPanel albaran={albaran} onChanged={refetch} />
      </div>

      {lines.length === 0 ? (
        <Card className="p-12 text-center">
          <div className="w-16 h-16 rounded-full bg-surface-subtle flex items-center justify-center mx-auto mb-4">
            <Package className="h-8 w-8 text-text-muted" />
          </div>
          <h3 className="text-lg font-semibold text-text-strong mb-2">Sin líneas</h3>
          <p className="text-text-soft">Este albarán no tiene líneas registradas</p>
        </Card>
      ) : (
        <>
          {/* Add manual line button + form. También en CONFIRMADO (tasa o
              cargo que el OCR no leyó): ahí el formulario exige el artículo
              porque la línea nace asentada. */}
          {albaran.status !== 'ARCHIVADO' && (
            <div className="mt-4">
              {showAddLine ? (
                <AddLineForm
                  albaranId={id}
                  albaranStatus={albaran.status}
                  onSuccess={() => { setShowAddLine(false); refetch(); }}
                  onCancel={() => setShowAddLine(false)}
                />
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowAddLine(true)}
                  className="text-primary border-primary/30 hover:bg-secondary-container/60"
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Añadir línea
                </Button>
              )}
            </div>
          )}

          <Card className="mt-4">
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table className="max-md:block">
                  <TableHeader className="max-md:hidden">
                    <TableRow>
                      <TableHead>Descripción</TableHead>
                      <TableHead>Lote</TableHead>
                      <TableHead>Cantidad</TableHead>
                      <TableHead>Precio</TableHead>
                      <TableHead>IVA</TableHead>
                      <TableHead>Total</TableHead>
                      {showDestination && <TableHead>Se guarda en</TableHead>}
                      <TableHead>Variación</TableHead>
                      <TableHead>Coincidencia</TableHead>
                      <TableHead>Estado</TableHead>
                      <TableHead>Acciones</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="max-md:block">
                    {lines.map((line) => (
                      <Fragment key={line.id}>
                      <TableRow className={`${MOBILE_ROW} ${line.lineStatus === 'RECHAZADO' ? 'opacity-50' : ''} ${returnRowIds.has(line.id) ? 'bg-error/10 text-error' : ''}`}>
                        <TableCell className={MOBILE_CELL_FULL}>
                          <div>
                            {isEditable(line) ? (
                              <EditableLineCell
                                albaranId={id}
                                lineId={line.id}
                                field="description"
                                value={line.description}
                                className={`font-medium ${line.lineStatus === 'RECHAZADO' ? 'line-through' : ''}`}
                                onSave={refetch}
                              />
                            ) : (
                              <p className={`font-medium ${line.lineStatus === 'RECHAZADO' ? 'line-through' : ''}`}>
                                {line.description}
                              </p>
                            )}
                            {isEditable(line) && line.articleNumber ? (
                              <p className="text-xs text-text-muted">
                                Art:{' '}
                                <EditableLineCell
                                  albaranId={id}
                                  lineId={line.id}
                                  field="articleNumber"
                                  value={line.articleNumber}
                                  className="text-xs text-text-muted"
                                  onSave={refetch}
                                />
                              </p>
                            ) : line.articleNumber ? (
                              <p className="text-xs text-text-muted">Art: {line.articleNumber}</p>
                            ) : null}
                            {line.matchedProduct && (
                              <div className="mt-1 flex items-center gap-1.5 text-xs text-primary">
                                <span>→ {line.matchedProduct.name}</span>
                                {/* Visibles siempre (no solo al pasar el ratón): en iPad no hay hover. */}
                                {canRelink(line) && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenPicker(line)}
                                      disabled={updating === line.id}
                                      className="rounded p-0.5 text-primary hover:bg-secondary-container/60"
                                      title="Cambiar artículo"
                                      aria-label="Cambiar artículo"
                                    >
                                      <ArrowLeftRight className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleUnmatchLine(line)}
                                      disabled={updating === line.id}
                                      className="rounded p-0.5 text-text-muted hover:bg-surface-hover hover:text-text-soft"
                                      title="Quitar artículo (no es este)"
                                      aria-label="Quitar artículo"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                            {line.matchedProduct && line.lineStatus !== 'RECHAZADO' && (
                              <LineUnitBasisChoice
                                albaranId={id}
                                line={line}
                                editable={canRelink(line)}
                                onSaved={refetch}
                              />
                            )}
                            {/* Candidato de baja confianza (MATCH_DUDOSO o NUEVO): antes se
                                calculaba y se tiraba sin mostrar nada. Aceptar reutiliza el
                                mismo endpoint que "Elegir"; descartar persiste (no vuelve a
                                aparecer en un re-match del mismo documento). */}
                            {!line.matchedProduct &&
                              line.suggestedProduct &&
                              !line.suggestionDismissed &&
                              isEditable(line) && (
                                <div className="mt-1 flex items-center gap-1.5 text-xs text-warning">
                                  <span>¿Es &quot;{line.suggestedProduct.name}&quot;?</span>
                                  <button
                                    type="button"
                                    onClick={() => handleAcceptSuggestion(line)}
                                    disabled={updating === line.id}
                                    className="rounded p-0.5 text-success hover:bg-success/10"
                                    title="Usar este artículo"
                                  >
                                    <Check className="h-3 w-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDismissSuggestion(line)}
                                    disabled={updating === line.id}
                                    className="rounded p-0.5 text-text-muted hover:bg-surface-hover hover:text-text-soft"
                                    title="No es este artículo"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </div>
                              )}
                          </div>
                        </TableCell>
                        <TableCell className={MOBILE_CELL} data-label="Lote">
                          {isEditable(line) ? (
                            <EditableLineCell
                              albaranId={id}
                              lineId={line.id}
                              field="lot"
                              value={line.lot ?? ''}
                              onSave={refetch}
                            />
                          ) : (
                            line.lot || '—'
                          )}
                        </TableCell>
                        <TableCell className={MOBILE_CELL} data-label="Cantidad">
                          {canEditQuantity(line) ? (
                            <div className="flex items-center gap-1">
                              <EditableLineCell
                                albaranId={id}
                                lineId={line.id}
                                field="quantity"
                                value={line.quantity}
                                type="number"
                                step="any"
                                className="font-medium"
                                onSave={refetch}
                              />
                              <EditableLineCell
                                albaranId={id}
                                lineId={line.id}
                                field="unit"
                                value={line.unit}
                                suffix=""
                                className="text-text-muted"
                                onSave={refetch}
                              />
                            </div>
                          ) : canCorrectQuantity(line) ? (
                            <div className="flex items-center gap-1">
                              <EditableLineCell
                                albaranId={id}
                                lineId={line.id}
                                field="quantity"
                                value={line.quantity}
                                type="number"
                                className="font-medium"
                                variant="correction"
                                onSubmit={(v) => correctLineQuantity(id, line.id, Number(v))}
                                onSave={handleLineCorrected}
                                onError={(err) =>
                                  addNotification({
                                    type: 'error',
                                    title: 'No se pudo corregir la cantidad',
                                    message: err instanceof Error ? err.message : 'Error al corregir la cantidad',
                                  })
                                }
                              />
                              <span className="text-text-muted">{line.unit}</span>
                            </div>
                          ) : (
                            <>
                              <span className="font-medium">{formatQuantity(Number(line.quantity))}</span>
                              <span className="text-text-muted ml-1">{line.unit}</span>
                            </>
                          )}
                        </TableCell>
                        <TableCell className={MOBILE_CELL} data-label="Precio">
                          {isEditable(line) ? (
                            <EditableLineCell
                              albaranId={id}
                              lineId={line.id}
                              field="unitPrice"
                              value={line.unitPrice}
                              type="number"
                              step="any"
                              format={(v) => formatCurrency(Number(v))}
                              onSave={refetch}
                            />
                          ) : canCorrectPrice(line) ? (
                            // Precio ya asentado: mismo gesto que la edición
                            // inline (lápiz sobre el valor), pero abre el
                            // diálogo de corrección — cambia coste, oferta e
                            // histórico, no es una edición silenciosa.
                            <span
                              className="group cursor-pointer inline-flex items-center gap-1"
                              onClick={() => setCorrection({ line, seq: Date.now() })}
                              title="Corregir precio asentado"
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setCorrection({ line, seq: Date.now() });
                                }
                              }}
                            >
                              {formatCurrency(line.unitPrice)}
                              <Pencil className="h-3 w-3 text-warning opacity-70 transition-opacity group-hover:opacity-100" />
                            </span>
                          ) : (
                            formatCurrency(line.unitPrice)
                          )}
                        </TableCell>
                        <TableCell className={MOBILE_CELL} data-label="IVA">
                          {isEditable(line) ? (
                            <EditableLineCell
                              albaranId={id}
                              lineId={line.id}
                              field="vatPercent"
                              value={line.vatPercent}
                              type="number"
                              step="1"
                              suffix="%"
                              onSave={refetch}
                            />
                          ) : canCorrectVat(line) ? (
                            <EditableLineCell
                              albaranId={id}
                              lineId={line.id}
                              field="vatPercent"
                              value={line.vatPercent}
                              type="number"
                              suffix="%"
                              variant="correction"
                              onSubmit={(v) => correctLineVat(id, line.id, Number(v))}
                              onSave={handleLineCorrected}
                              onError={(err) =>
                                addNotification({
                                  type: 'error',
                                  title: 'No se pudo corregir el IVA',
                                  message: err instanceof Error ? err.message : 'Error al corregir el IVA',
                                })
                              }
                            />
                          ) : (
                            `${line.vatPercent}%`
                          )}
                        </TableCell>
                        <TableCell className={MOBILE_CELL} data-label="Total">
                          {(() => {
                            // lineAmount = bruto (qty × precio). totalPrice = neto
                            // del papel (con descuento). Mostramos el neto cuando
                            // el proveedor aplicó descuento y no cuadra con el bruto.
                            const gross = line.lineAmount;
                            const net = line.totalPrice;
                            const hasNet =
                              net !== null && Math.abs(net - gross) > 0.005;
                            const isDiscount = hasNet && net! < gross && gross > 0;
                            if (!hasNet) {
                              return (
                                <span className="font-semibold">
                                  {formatCurrency(gross)}
                                </span>
                              );
                            }
                            const discountPct = isDiscount
                              ? Math.round((1 - (net! / gross)) * 1000) / 10
                              : 0;
                            // Señales de importe leído en la fila equivocada:
                            // un importe mayor que cantidad × precio no tiene
                            // explicación, y un importe igual al precio de una
                            // sola unidad suele ser el precio copiado como importe.
                            const qty = Number(line.quantity);
                            const looksMisread =
                              gross >= 0 &&
                              (net! > gross + 0.005 ||
                                (isDiscount &&
                                  qty > 1 &&
                                  Math.abs(net! - line.unitPrice) <= 0.005));
                            return (
                              <div className="flex flex-col leading-tight">
                                <span className="font-semibold">
                                  {formatCurrency(net!)}
                                </span>
                                {looksMisread && (
                                  <span className="text-[11px] font-medium text-warning">
                                    No cuadra con {formatCurrency(gross)} (cant. × precio). Revisa el papel
                                  </span>
                                )}
                                {isDiscount && !looksMisread && (
                                  <>
                                    <span className="text-xs text-text-muted line-through">
                                      {formatCurrency(gross)}
                                    </span>
                                    <span className="text-[11px] font-medium text-success">
                                      Dto. −{formatCurrency(gross - net!)} (−{discountPct}%)
                                    </span>
                                  </>
                                )}
                              </div>
                            );
                          })()}
                        </TableCell>
                        {showDestination && (
                          <TableCell className={`${MOBILE_CELL} max-md:col-span-2`} data-label="Se guarda en">
                            {line.lineStatus !== 'RECHAZADO' && (
                              <LineDestinationSelect
                                albaranId={id}
                                line={line}
                                editable={albaran.status === 'PENDIENTE' || albaran.status === 'REVISADO'}
                                onSaved={refetch}
                              />
                            )}
                          </TableCell>
                        )}
                        <TableCell className={MOBILE_CELL} data-label="Variación">
                          {(() => {
                            // Precio por formato que quedará en la ficha frente al de
                            // ahora. Regalo o abono: no cambia el precio del artículo.
                            const change = albaran ? linePriceChange(albaran, line) : null;
                            if (!change || !line.matchedProduct) return null;
                            const lineUnitCost = resolveAlbaranLineCost({
                              applyDiscountToCost: !!albaran?.applyDiscountToCost,
                              quantity: Number(line.quantity),
                              unitPrice: line.unitPrice,
                              totalPrice: line.totalPrice,
                              discountPercentage: line.matchedProduct.discountPercentage,
                            });
                            return (
                              <div className="flex flex-col items-start gap-0.5">
                                <LinePriceChangeBadge
                                  effectivePrice={change.next}
                                  previousPrice={change.previous}
                                />
                                {line.pricePreview && (
                                  <LinePricePreviewNote preview={line.pricePreview} lineUnitCost={lineUnitCost} />
                                )}
                              </div>
                            );
                          })()}
                        </TableCell>
                        <TableCell className={MOBILE_CELL} data-label="Coincidencia">
                          <LineMatchBadge matchStatus={line.matchStatus} confidence={line.confidence} />
                        </TableCell>
                        <TableCell className={MOBILE_CELL} data-label="Estado">
                          {getLineStatusBadge(line.lineStatus)}
                        </TableCell>
                        <TableCell className={MOBILE_CELL_FULL}>{renderLineActions(line)}</TableCell>
                      </TableRow>
                      {creatingLine === line.id && (
                        <TableRow className="max-md:block">
                          {/* Fila a ancho completo: el formulario (varios campos por fila)
                              no cabe en la columna "Acciones" sin solaparse. */}
                          <TableCell colSpan={showDestination ? 11 : 10} className="bg-surface-sunken p-0 max-md:block max-md:whitespace-normal">
                            <CreateProductInline
                              albaranId={id}
                              line={line}
                              supplierId={albaran?.supplierId}
                              onSuccess={handleCreateSuccess}
                              onCancel={() => setCreatingLine(null)}
                            />
                          </TableCell>
                        </TableRow>
                      )}
                      </Fragment>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>

          {/* Avance de estado sin volver al Resumen: aparece cuando ya no
              quedan líneas pendientes de confirmar/rechazar. Sin proveedor
              asignado se bloquea: los productos/ofertas nacerían huérfanos. */}
          {pendingCount === 0 &&
            (albaran.status === 'PENDIENTE' || albaran.status === 'REVISADO') &&
            (!albaran.supplier ? (
              <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-3 rounded-lg border border-warning/30 bg-warning/10 p-4">
                <p className="text-sm text-warning flex-1">
                  Todas las líneas están revisadas, pero el albarán no tiene proveedor
                  asignado. Asígnalo antes de continuar para que los precios y los
                  productos nuevos queden vinculados a él.
                </p>
                <Button
                  variant="outline"
                  onClick={() => setSupplierPickerOpen(true)}
                  className="border-warning/30 text-warning hover:bg-warning/10"
                >
                  Asignar proveedor
                </Button>
              </div>
            ) : (
              // En móvil se queda fijo encima de la barra de navegación: el botón
              // de confirmar no se pierde al final de una lista larga.
              <div className="mt-4 flex flex-col gap-3 rounded-lg border border-success/30 bg-success/10 p-4 max-md:sticky max-md:bottom-[calc(4rem+env(safe-area-inset-bottom))] max-md:z-10 max-md:bg-surface-raised max-md:shadow-lg">
                {hasLineDiscount && (
                  <label
                    className="flex items-start gap-2 text-xs text-success cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 rounded border-success/30"
                      checked={!!albaran.applyDiscountToCost}
                      disabled={statusUpdating}
                      onChange={(e) => handleToggleDiscount(e.target.checked)}
                    />
                    <span>
                      Usar el precio con descuento del papel como <strong>coste</strong> al confirmar.
                      {hasStandingDiscount &&
                        ' Los artículos con descuento fijo mantienen el suyo, para no descontar dos veces.'}
                    </span>
                  </label>
                )}
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex items-center gap-2 flex-1">
                    <CheckCircle className="h-5 w-5 text-success flex-shrink-0" />
                    {albaran.status === 'REVISADO' && pendingReturnsCount === 0 ? (
                      <AlbaranConfirmSummaryLine summary={confirmSummary} />
                    ) : (
                      <p className="text-sm text-success">
                        {albaran.status === 'PENDIENTE'
                          ? 'Todas las líneas están revisadas. Puedes marcar la mercancía como recibida.'
                          : 'Antes de confirmar, aplica o descarta la devolución anotada en recepción (arriba).'}
                      </p>
                    )}
                  </div>
                  <Button
                    onClick={() =>
                      albaran.status === 'PENDIENTE'
                        ? handleAlbaranStatusChange('REVISADO')
                        : handleConfirmAlbaran()
                    }
                    disabled={statusUpdating || (albaran.status === 'REVISADO' && pendingReturnsCount > 0)}
                    title={
                      albaran.status === 'REVISADO' && pendingReturnsCount > 0
                        ? 'Aplica o descarta la devolución anotada en recepción'
                        : undefined
                    }
                    className="bg-success text-on-success hover:bg-success/90"
                  >
                    {statusUpdating ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle className="mr-2 h-4 w-4" />
                    )}
                    {albaran.status === 'PENDIENTE' ? 'Marcar mercancía recibida' : 'Confirmar albarán'}
                  </Button>
                </div>
              </div>
            ))}
        </>
      )}

      {/* Product Picker Dialog */}
      {selectedLine && (
        <ProductPickerDialog
          key={selectedLine.id}
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          albaranId={id}
          line={selectedLine}
          onSuccess={refetch}
        />
      )}

      {/* Supplier Picker (desde el aviso de proveedor sin asignar) */}
      <SupplierPickerDialog
        open={supplierPickerOpen}
        onOpenChange={setSupplierPickerOpen}
        albaranId={id}
        currentSupplierId={albaran?.supplier?.id}
        onSuccess={refetch}
      />

      {/* Corrección de precio de una línea ya confirmada */}
      {correction && (
        <CorrectPriceDialog
          key={`${correction.line.id}-${correction.seq}`}
          open
          onOpenChange={(v) => {
            if (!v) setCorrection(null);
          }}
          albaran={albaran}
          line={correction.line}
          onSuccess={refetch}
        />
      )}
    </div>
  );
}
