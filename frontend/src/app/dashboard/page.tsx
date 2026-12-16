'use client';

import { useState, useEffect, type ReactNode } from 'react';
import Link from 'next/link';
import { useStockUnitReviewCount } from '@/hooks/use-stock-unit-review';
import { useQueryClient } from '@tanstack/react-query';
import {
  DndContext,
  closestCenter,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import { useAuth } from '@/contexts/auth.context';
import { useRouter } from 'next/navigation';
import {
  useDashboardKPIs,
  useCompleteProductionTask,
  useReorderProductionTasks,
} from '@/hooks/use-dashboard-kpis';
import type { UpcomingProductionTask } from '@/hooks/use-dashboard-kpis';
import {
  compareSalaTasksByEventDate,
  groupSalaTasksByWeek,
  useSalaTasks,
  type SalaTask,
} from '@/hooks/use-sala-tasks';
import { SalaTaskSection } from '@/components/sala-tasks/sala-task-week-markers';
import { useRowsThatFit } from '@/hooks/use-rows-that-fit';
import { useModules } from '@/features/modules/hooks/use-modules';
import { useSectionAccess } from '@/features/modules/hooks/use-section-access';
import { PostponeTaskDialog } from './production/tasks/postpone-task-dialog';
import { UpcomingTaskRow } from './upcoming-task-row';
import { SalaTaskRow } from './sala-task-row';
import { SictedDashboardCard } from './sicted-dashboard-card';
import { RacionesDashboardCard } from './raciones-dashboard-card';
import { PersonalDashboardCard } from './personal-dashboard-card';
import { canManageCheckIn } from './check-in/components/check-in-form-styles';
import { NotasDashboardCard } from './notas-dashboard-card';
import { KitchenListScreen } from './kitchen-list-screen';
import { ManagerListScreen } from './manager-list-screen';
import { groupManagerAlerts, type AlertGroup } from './manager-alert-groups';
import { useAlerts } from '@/hooks/use-alerts';
import type { NotificationEvent } from '@/lib/websocket-client';
import { AttentionListScreen } from './attention-list-screen';
import { useDelayedTaskComplete } from '@/hooks/use-delayed-task-complete';
import { AllNotificationsDialog, DashboardNotificationRow } from './dashboard-notifications';
import { SalaTaskModal } from '@/components/sala-tasks/sala-task-modal';
import { useMyDashboardLayout, useSaveDeviceLayout } from '@/features/dashboard-layout/use-dashboard-layout';
import { ConfiguredDashboardGrid } from './configured-dashboard-grid';
import { useNotification } from '@/components/notification-system';
import { useConfirm } from '@/contexts/confirm.context';
import { dashboardPreviewUrl, useDashboardPreview } from '@/features/dashboard-layout/use-dashboard-preview';
import { DEFAULT_DASHBOARD_TITLE, type DashboardLayout } from '@/features/dashboard-layout/dashboard-widgets';
import { resolveNotificationRoute } from '@/lib/notification-routes';
import {
  useWebSocketNotifications,
  useWebSocketRooms,
} from '@/hooks/use-websocket';
import { ArrowRight, BookOpen, ChartLine, CircleCheck, ClipboardPlus, Clock, Eye, IdCard, LoaderCircle, Plus, Scale, ShoppingCart, Tag, Truck } from 'lucide-react';

export const dynamic = 'force-dynamic';

// Regla de las cards con lista: sin scroll. En escritorio cada card ocupa el
// alto que le da el bento y muestra solo las filas que caben enteras
// (useRowsThatFit; si no cabe ni una entera en Alertas, ninguna y solo el
// botón); en móvil, las primeras N. Lo que no cabe se ofrece con "MOSTRAR
// TODAS" (página completa, o diálogo si no la hay). N = filas en móvil y
// antes de medir en escritorio.
// Excepción, Notificaciones de Sala (decisión del usuario): lista completa con
// scroll en la card para verlas todas desde el dashboard, y "MOSTRAR TODAS"
// siempre visible como acceso al tablero.
const PRODUCTION_TASKS_LIMIT = 4;
const NOTIFICATIONS_LIMIT = 4;

export default function DashboardPage() {
  const { isLoading, isAuthenticated, user } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: kpis, isLoading: kpisLoading } = useDashboardKPIs();
  const completeTask = useCompleteProductionTask();
  const reorderTasks = useReorderProductionTasks();
  const [postponingTask, setPostponingTask] = useState<UpcomingProductionTask | null>(null);
  const { isEnabled, modules } = useModules();
  const ownAccess = useSectionAccess();
  // Vista previa de un dispositivo (administración): sus permisos y su pantalla.
  const preview = useDashboardPreview();
  const { canSee, canEnter } = preview ?? ownAccess;
  // Cards de módulo: solo cuando ya se sabe que el módulo está activo (isEnabled
  // devuelve true mientras carga, pensado para el menú) — si no, la card se
  // pinta un instante y su consulta da 403 en tenants sin ese módulo.
  const moduleOn = (moduleId: string) => modules !== null && isEnabled(moduleId);
  // Pantalla del dispositivo compartido (Configuración → Pantallas de
  // dispositivos): solo resta cards a lo que ya permiten los permisos. Sin
  // configuración (cuentas personales y dispositivos sin configurar) se ve el
  // dashboard completo de siempre. Mientras carga no se pinta ninguna card
  // para que la pantalla de Sala no enseñe un instante las de cocina.
  const ownLayout = useMyDashboardLayout();
  // Vista previa: lo que el administrador mueve o redimensiona encima de la
  // pantalla, hasta que lo guarda (null = tal cual llegó del editor).
  const [previewEdits, setPreviewEdits] = useState<DashboardLayout | null>(null);
  const savePreview = useSaveDeviceLayout();
  const notify = useNotification();
  const confirm = useConfirm();
  const layout = preview ? (previewEdits ?? preview.layout) : ownLayout.layout;
  const layoutLoading = preview ? preview.isLoading : ownLayout.isLoading;
  // Lista de cocina: no elige cards; enseña lo suyo según permisos y módulos.
  const isKitchenList = layout?.view === 'kitchen-list';
  const isManagerList = layout?.view === 'manager-list';
  // Pantalla configurada de una cuenta personal: aprovecha los monitores
  // anchos. Los dispositivos compartidos (cocina, sala) y la vista previa de
  // uno conservan su rejilla de 3 columnas tal cual se diseñó.
  const wideScreen = !!layout && !isKitchenList && !preview && !user?.isSharedAccount;
  // Las listas no eligen cards: enseñan lo suyo según permisos y módulos.
  const isListView = isKitchenList || isManagerList;
  const showWidget = (id: string) =>
    !layoutLoading && (!layout || isListView || layout.widgets.some((w) => w.id === id));
  const salaNotificacionesEnabled =
    moduleOn('sala-notificaciones') && canSee('sala-notificaciones') && showWidget('sala-notificaciones');
  // Producción oculta pero "ver tareas" activo → board de solo lectura.
  const canSeeProduction = canSee('production');
  const canSeePrepTasks = canSeeProduction || canSee('production.tasks');
  const canSeeRecipes = canSee('recipes');
  const canSeeCompras = canSee('compras');
  // Pedidos pendientes y acceso a Compras: también con el permiso de pedidos.
  const canEnterCompras = canEnter('compras');
  const canSeeCosts = canSee('recipes.cost');
  const canSeeEtiquetado = moduleOn('etiquetado') && canSee('etiquetado');
  const canLabel = moduleOn('etiquetado') && canSee('etiquetado.emit');
  const canSeeSicted = moduleOn('sicted') && canSee('sicted');
  // Card de notificaciones/alertas: mayormente avisos de precio y compras.
  const canSeeAlerts = canSeeCosts || canSeeCompras;
  // Lo que pinta el dashboard: permiso Y pantalla del dispositivo.
  const showPrepTasks = canSeePrepTasks && showWidget('prep-tasks');
  const showPedidos = canEnterCompras && showWidget('pedidos-pendientes');
  const showAlerts = canSeeAlerts && showWidget('alertas');
  const showCaducidades = canSeeEtiquetado && showWidget('caducidades');
  const showSicted = canSeeSicted && showWidget('sicted');
  const showRecetas = canSeeRecipes && showWidget('recetas');
  const showEtiquetado = canSeeEtiquetado && showWidget('etiquetado');
  const showCompras = canEnterCompras && showWidget('compras');
  const showCrearOrden = canSeeProduction && showWidget('crear-orden');
  // Solo en pantallas configuradas (el bento por defecto no las incluye).
  const showRaciones = !!layout && moduleOn('raciones') && canSee('raciones') && showWidget('raciones');
  const showFichar = !!layout && moduleOn('check-in') && canSee('check-in') && showWidget('fichar');
  const showNotas = !!layout && moduleOn('notas') && canSee('notas') && showWidget('notas');
  // Aviso de stock con dudas de unidades: para quien gestiona almacenes, no en
  // dispositivos compartidos ni en la vista previa de una pantalla.
  const canReviewUnits =
    moduleOn('almacenes') && canSee('almacenes') && !preview && !user?.isSharedAccount;
  const { data: pendingUnitReview = 0 } = useStockUnitReviewCount(canReviewUnits);
  const showUnitReview = canReviewUnits && pendingUnitReview > 0;
  const { data: salaTasks, isLoading: salaTasksLoading } = useSalaTasks(salaNotificacionesEnabled);
  const [editingSalaTask, setEditingSalaTask] = useState<SalaTask | null>(null);
  const dndSensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  );
  // Escritorio: nº de tareas de prep. que caben enteras en el alto de la card
  // (la impone la columna izquierda). En móvil / card oculta mide 0 → PRODUCTION_TASKS_LIMIT.
  const { ref: prepListRef, rows: prepRowsThatFit } = useRowsThatFit(PRODUCTION_TASKS_LIMIT, 1);
  const { ref: notifListRef, rows: notifRowsThatFit } = useRowsThatFit(NOTIFICATIONS_LIMIT, 0);
  const [allNotificationsOpen, setAllNotificationsOpen] = useState(false);
  // Lista de gerencia: todos los avisos sin leer, para contarlos y agruparlos;
  // al pulsar un grupo se abre la lista de ese tipo.
  const unreadAlerts = useAlerts(1000, { unreadOnly: true, enabled: isManagerList && canSeeAlerts });
  // Se guarda la clave del grupo, no una copia: así lo descartado sale de la ventana al instante.
  const [openAlertGroupKey, setOpenAlertGroupKey] = useState<string | null>(null);

  // WebSocket hooks
  const { notifications, markAsRead, markManyAsRead, markAllAsRead } = useWebSocketNotifications();
  const { joinDashboard } = useWebSocketRooms();
  const [showAllNotifications, setShowAllNotifications] = useState(false);

  // Redirección si no está autenticado
  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isLoading, isAuthenticated, router]);

  // Unirse a rooms de WebSocket
  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      joinDashboard();
    }
  }, [isLoading, isAuthenticated, joinDashboard]);

  const saveTaskDone = (task: UpcomingProductionTask) =>
    completeTask.mutateAsync({ orderId: task.id, actualTime: task.estimatedTime ?? 0 });
  // «Hecho» con unos segundos para deshacer (también en la lista de cocina).
  const taskDone = useDelayedTaskComplete(saveTaskDone);
  const handleCompleteTask = (e: React.MouseEvent, task: UpcomingProductionTask) => {
    e.stopPropagation();
    taskDone.markDone(task);
  };

  // Etiquetar desde la tarea: abre Nueva etiqueta con la receta ya elegida;
  // si la tarea es de título libre, sin tipo elegido y con ese nombre listo
  // por si se etiqueta como plato sin receta.
  const labelTaskUrl = (task: UpcomingProductionTask) =>
    task.recipeId
      ? `/dashboard/etiquetado/nueva?recipeId=${task.recipeId}`
      : `/dashboard/etiquetado/nueva?itemName=${encodeURIComponent(task.title)}`;
  const handleLabelTask = (e: React.MouseEvent, task: UpcomingProductionTask) => {
    e.stopPropagation();
    router.push(labelTaskUrl(task));
  };

  const handlePostponeClick = (e: React.MouseEvent, task: UpcomingProductionTask) => {
    e.stopPropagation();
    setPostponingTask(task);
  };

  const handleTaskDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id || !kpis) return;

    const allTasks = kpis.upcomingProductionTasks ?? [];
    const visibleCount = Math.min(prepRowsThatFit, allTasks.length);
    const visible = allTasks.slice(0, visibleCount);
    const oldIndex = visible.findIndex((t) => t.id === active.id);
    const newIndex = visible.findIndex((t) => t.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    const reordered = arrayMove(visible, oldIndex, newIndex);
    queryClient.setQueryData(['dashboard-kpis'], {
      ...kpis,
      upcomingProductionTasks: [...reordered, ...allTasks.slice(visibleCount)],
    });
    reorderTasks.mutate(reordered.map((t) => t.id));
  };

  // Evitar renderizado mientras se valida la sesión
  if (!isAuthenticated || isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
        <div className="flex flex-col items-center gap-4">
          <LoaderCircle aria-hidden className="h-9 w-9 animate-spin text-secondary" />
          <div className="font-label-md text-label-md tracking-wider">VALIDANDO ACCESO...</div>
        </div>
      </div>
    );
  }

  // Mapeo de valores dinámicos
  const formatKPIValue = (value: number | undefined, loading: boolean) => {
    if (loading) return '--';
    if (value === undefined || value === null) return '0';
    return String(value);
  };

  // 'YYYY-MM-DD' -> 'DD/MM' para la card de Pedidos Pendientes.
  const formatNextScheduledDate = (dateKey: string, isToday: boolean) => {
    if (isToday) return 'HOY';
    const [, month, day] = dateKey.split('-');
    return `${day}/${month}`;
  };

  // Las tarjetas que navegan son enlaces reales (Tab + Enter) con un anillo de
  // foco visible, en vez de <div onClick>.
  const cardLinkFocus =
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background';

  // Fragmentos reutilizados en el orden móvil (pedido por el usuario) y en el
  // bento grid de escritorio, que agrupa las cards de otra forma.
  const pedidosPendientesCard = (
    <Link
      href="/dashboard/compras"
      className={`relative tonal-layer-2 p-stack-lg rounded-xl flex items-center justify-between border border-border hover:border-secondary transition-colors shrink-0 ${cardLinkFocus}`}
    >
      {!!kpis?.scheduledDraftOrders && kpis.scheduledDraftOrders > 0 && (
        <span
          className="absolute -top-1 -right-1 bg-error text-on-error text-[9px] font-bold rounded-full w-4 h-4 flex items-center justify-center"
          title={`${kpis.scheduledDraftOrders} pedido(s) programado(s) por revisar`}
        >
          {kpis.scheduledDraftOrders > 9 ? '9+' : kpis.scheduledDraftOrders}
        </span>
      )}
      <div>
        <p className="font-label-md text-label-md text-on-surface-variant mb-stack-xs uppercase">Pedidos Pendientes</p>
        <span className="font-headline-lg text-headline-lg text-primary">
          {formatKPIValue(kpis?.pendingOrders, kpisLoading)}
        </span>
        {kpis?.nextScheduledPurchase && (
          <p
            className={`text-[11px] mt-stack-xs ${
              kpis.nextScheduledPurchase.isPendingDraft
                ? 'text-error font-bold'
                : 'text-error font-medium'
            }`}
          >
            {kpis.nextScheduledPurchase.isPendingDraft ? (
              <>
                Pendiente de enviar · {kpis.nextScheduledPurchase.supplierName} ·{' '}
                {formatNextScheduledDate(
                  kpis.nextScheduledPurchase.dateKey,
                  kpis.nextScheduledPurchase.isToday,
                )}{' '}
                {kpis.nextScheduledPurchase.timeOfDay}
              </>
            ) : (
              <>
                {kpis.nextScheduledPurchase.isToday && (
                  <span className="mr-1 inline-flex items-center rounded-full bg-primary px-1.5 py-0.5 align-middle text-[10px] font-bold text-primary-foreground">
                    HOY
                  </span>
                )}
                Programado: {kpis.nextScheduledPurchase.supplierName} ·{' '}
                {formatNextScheduledDate(
                  kpis.nextScheduledPurchase.dateKey,
                  kpis.nextScheduledPurchase.isToday,
                )}{' '}
                {kpis.nextScheduledPurchase.timeOfDay}
              </>
            )}
          </p>
        )}
      </div>
      <div className="w-12 h-12 bg-surface-variant rounded-full flex items-center justify-center">
        <Truck aria-hidden className="h-6 w-6 text-secondary" />
      </div>
    </Link>
  );

  const filteredNotifications = showAllNotifications ? notifications : notifications.filter((notif) => !notif.read);
  // Marcar como leídos no tiene vuelta atrás: se pregunta antes, con cuántos son.
  const confirmMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.read).length;
    if (unread === 0) return;
    const accepted = await confirm({
      title: `¿Marcar ${unread === 1 ? 'el aviso' : `los ${unread} avisos`} como ${unread === 1 ? 'leído' : 'leídos'}?`,
      description: 'Dejarán de salir en el inicio. Se pueden volver a ver con «Incluir leídas».',
      confirmText: 'Marcar como leídos',
    });
    if (accepted) markAllAsRead();
  };
  const openNotification = (notif: (typeof notifications)[number]) => {
    markAsRead(notif.id);
    const route = resolveNotificationRoute(notif.entityType, notif.entityId);
    if (route) router.push(route);
  };

  // fillContainer: escritorio, la card vive en un panel flex-1 dentro de la
  // columna izquierda (mismo hueco que Sala) y muestra los avisos que caben;
  // móvil: card a contenido con los primeros NOTIFICATIONS_LIMIT.
  const renderNotificacionesCard = (fillContainer: boolean) => {
    const visibleCount = fillContainer
      ? Math.min(notifRowsThatFit, filteredNotifications.length)
      : NOTIFICATIONS_LIMIT;
    const visibleNotifications = filteredNotifications.slice(0, visibleCount);
    const hasMore = filteredNotifications.length > visibleNotifications.length;
    return (
    <div
      className={`tonal-layer-2 rounded-xl border border-border overflow-hidden flex flex-col${
        fillContainer ? ' flex-[2_1_0%] min-h-[150px]' : ''
      }`}
    >
      <div className={`p-stack-lg pb-0 flex justify-between items-center mb-stack-md${fillContainer ? ' shrink-0' : ''}`}>
        <p className="text-xs font-semibold text-on-surface-variant uppercase tracking-wider">Notificaciones y Alertas</p>
        <div className="flex items-center gap-stack-md shrink-0">
          <button
            type="button"
            onClick={confirmMarkAllRead}
            className="min-h-[44px] px-1 text-secondary text-[13px] hover:underline cursor-pointer"
          >
            Marcar todas
          </button>
          <button
            type="button"
            onClick={() => setShowAllNotifications((prev) => !prev)}
            className="min-h-[44px] px-1 text-secondary text-[13px] hover:underline cursor-pointer"
          >
            {showAllNotifications ? 'Solo no leídas' : 'Incluir leídas'}
          </button>
        </div>
      </div>
      {/* scrollbar-gutter estable (aquí y en Tareas de preparación): con barras que
          ocupan sitio (Windows, Mac con ratón), si la barra aparecía al
          desbordar, el texto se estrechaba, la fila crecía, cabía una menos,
          la barra se iba y volvía a caber otra: la lista parpadeaba sin parar
          entre N y N+1 filas. Reservando el hueco, el ancho no cambia.
          Escritorio: flex-basis 0px (no flex-1) para que la lista no aporte
          alto intrínseco y no infle el bento (bug real: la card llegó a
          ~1880px con 20 avisos); el alto real lo da la columna. Móvil: max-h-80
          defensivo. overflow-y-auto solo como red si ni una fila cabe. */}
      <div
        ref={fillContainer ? notifListRef : undefined}
        key={fillContainer ? (filteredNotifications.length === 0 ? 'empty' : 'rows') : undefined}
        className={`space-y-stack-sm px-stack-lg pb-stack-lg${
          fillContainer ? ' flex-[1_1_0px] min-h-0 overflow-y-auto [scrollbar-gutter:stable]' : ' max-h-80'
        }`}
      >
        {filteredNotifications.length === 0 ? (
          <div className="flex items-center gap-stack-sm p-2 bg-secondary-container/10 rounded">
            <CircleCheck aria-hidden className="h-[16px] w-[16px] text-secondary" />
            <p className="text-xs text-on-surface-variant">
              {showAllNotifications ? 'No hay notificaciones' : 'No hay notificaciones sin leer'}
            </p>
          </div>
        ) : (
          visibleNotifications.map((notif) => (
            <DashboardNotificationRow key={notif.id} notification={notif} onOpen={() => openNotification(notif)} />
          ))
        )}
      </div>
      {hasMore && (
        <div className="p-stack-md bg-surface-container-high text-center border-t border-surface-variant shrink-0">
          <button
            onClick={() => setAllNotificationsOpen(true)}
            className="text-label-md font-label-md text-on-surface-variant hover:text-primary transition-colors cursor-pointer"
          >
            MOSTRAR TODAS ({filteredNotifications.length})
          </button>
        </div>
      )}
    </div>
    );
  };

  const allPrepTasks = kpis?.upcomingProductionTasks ?? [];

  // Avisos sin leer de la lista de gerencia, con la forma de la campana.
  const unreadNotifications: NotificationEvent[] = unreadAlerts.alerts.map((a) => ({
    id: a.id,
    type: a.type,
    title: a.title,
    message: a.message,
    tenantId: a.tenantId,
    read: false,
    createdAt: new Date(a.createdAt),
    timestamp: new Date(a.createdAt),
    entityType: a.entityType,
    entityId: a.entityId,
  }));
  const alertGroups = groupManagerAlerts(unreadNotifications);
  const openAlertGroup: AlertGroup | null =
    openAlertGroupKey === null
      ? null
      : openAlertGroupKey === 'todos'
        ? { key: 'todos', label: 'Avisos sin leer', urgent: false, items: unreadNotifications, names: [] }
        : (alertGroups.find((g) => g.key === openAlertGroupKey) ?? null);
  const confirmMarkAllUnread = async () => {
    const count = unreadNotifications.length;
    if (count === 0) return;
    const accepted = await confirm({
      title: `¿Marcar ${count === 1 ? 'el aviso' : `los ${count} avisos`} como ${count === 1 ? 'leído' : 'leídos'}?`,
      description: 'Dejarán de salir en el inicio. Se pueden volver a ver con «Incluir leídas» en la campana.',
      confirmText: 'Marcar como leídos',
    });
    if (accepted) markManyAsRead(unreadNotifications.map((n) => n.id));
  };

  // fillContainer: escritorio, la card estira su alto → mostrar tantas tareas
  // como quepan (prepRowsThatFit). Móvil: card a contenido → tope fijo.
  const renderPrepTasksBoard = (fillContainer: boolean) => {
    const visibleCount = fillContainer
      ? Math.min(prepRowsThatFit, allPrepTasks.length)
      : PRODUCTION_TASKS_LIMIT;
    const visibleTasks = allPrepTasks.slice(0, visibleCount);
    const hasMoreTasks = allPrepTasks.length > visibleTasks.length;
    // Fase del contenido de la lista: mientras es "loading" o "empty" se mide
    // contra un placeholder, no una fila real. Cambiar el `key` con la fase
    // fuerza un remount del contenedor (re-attach del ref) justo cuando la
    // primera fila real aparece (o la lista vuelve a vaciarse), para que la
    // medición no se quede pegada a la altura del placeholder.
    const listPhase = kpisLoading ? 'loading' : allPrepTasks.length === 0 ? 'empty' : 'rows';

    return (
    <div className="tonal-layer-2 rounded-xl overflow-hidden h-full flex flex-col border border-border @container">
      <div className="p-stack-lg border-b border-surface-variant flex justify-between items-center bg-surface-container-low">
        <h3 className="font-headline-md text-headline-md text-primary">Tareas de preparación</h3>
        {/* Mientras carga no hay número: un «0» diría que no hay tareas. */}
        {!kpisLoading && (
          <span className="font-label-sm text-label-sm text-on-surface-variant px-stack-md py-1 bg-surface-variant rounded-full">
            {allPrepTasks.length}
          </span>
        )}
      </div>
      <div
        ref={fillContainer ? prepListRef : undefined}
        key={fillContainer ? listPhase : undefined}
        // flex-basis explícito en px (no flex-1/0%): con altura de card indefinida
        // durante el cálculo intrínseco del grid, una base en "0%" cae a "auto" y
        // el panel crece con su contenido, inflando la fila del grid entero (bug
        // real: dejaba un hueco bajo la columna izquierda). "0px" no tiene ese
        // fallback, así que el panel no aporta altura intrínseca y el sobrante
        // real se resuelve con overflow-y-auto en vez de crecer la card.
        className={`divide-y divide-surface-variant${
          fillContainer ? ' flex-[1_1_0px] min-h-0 overflow-y-auto [scrollbar-gutter:stable]' : ' flex-1'
        }`}
      >
        {kpisLoading ? (
          <div className="p-stack-lg text-center text-on-surface-variant font-label-md text-label-md">
            Cargando tareas...
          </div>
        ) : visibleTasks.length > 0 ? (
          canSeeProduction ? (
            <DndContext sensors={dndSensors} collisionDetection={closestCenter} onDragEnd={handleTaskDragEnd}>
              <SortableContext items={visibleTasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
                {visibleTasks.map((task) => (
                  <UpcomingTaskRow
                    key={task.id}
                    task={task}
                    onNavigate={() => router.push(`/dashboard/production?batchId=${task.batchId}&orderId=${task.id}`)}
                    onComplete={(e) => handleCompleteTask(e, task)}
                    pendingDone={taskDone.isPending(task.id)}
                    onUndo={() => taskDone.undo(task.id)}
                    onPostpone={(e) => handlePostponeClick(e, task)}
                    onLabel={canLabel ? (e) => handleLabelTask(e, task) : undefined}
                    completeDisabled={completeTask.isPending}
                  />
                ))}
              </SortableContext>
            </DndContext>
          ) : (
            // Rol restringido: puede ver y completar tareas, sin navegar a
            // Producción, sin reordenar ni posponer.
            visibleTasks.map((task) => (
              <UpcomingTaskRow
                key={task.id}
                task={task}
                onComplete={(e) => handleCompleteTask(e, task)}
                pendingDone={taskDone.isPending(task.id)}
                onUndo={() => taskDone.undo(task.id)}
                onLabel={canLabel ? (e) => handleLabelTask(e, task) : undefined}
                completeDisabled={completeTask.isPending}
                readOnly
              />
            ))
          )
        ) : (
          <div className="p-stack-lg text-center text-on-surface-variant font-label-md text-label-md">
            No hay tareas de producción pendientes
          </div>
        )}
      </div>
      {hasMoreTasks && canSeeProduction && (
        <div className="p-stack-md bg-surface-container-high text-center border-t border-surface-variant">
          <button
            onClick={() => router.push('/dashboard/production/tasks')}
            className="text-label-md font-label-md text-on-surface-variant hover:text-primary transition-colors cursor-pointer"
          >
            MOSTRAR TODAS ({allPrepTasks.length})
          </button>
        </div>
      )}
    </div>
    );
  };

  // Orden cronológico por fecha del evento (más próximo primero, sin separar
  // por estado); completadas quedan fuera del resumen (solo en el Kanban).
  const activeSalaTasks = (salaTasks ?? [])
    .filter((t) => t.status !== 'COMPLETADO')
    .sort(compareSalaTasksByEventDate);
  const salaSections = groupSalaTasksByWeek(activeSalaTasks);

  // fillContainer: escritorio, panel flex-1 dentro de la columna izquierda
  // (mismo hueco disponible que Alertas). Todas las notificaciones, con scroll
  // interno; móvil igual con tope max-h-80.
  const renderSalaTasksBoard = (fillContainer: boolean) => (
    <div
      // flex-grow 3 frente al 2 de Alertas: Sala se lee entera aquí (con
      // scroll), así que se lleva más alto de la columna.
      className={`tonal-layer-2 rounded-xl overflow-hidden flex flex-col border border-border @container${
        fillContainer ? ' flex-[3_1_0%] min-h-[200px]' : ''
      }`}
    >
      <div className="p-stack-lg border-b border-surface-variant flex justify-between items-center bg-surface-container-low">
        <h3 className="font-headline-md text-headline-md text-primary">Notificaciones de Sala</h3>
        {!salaTasksLoading && (
          <span className="font-label-sm text-label-sm text-on-surface-variant px-stack-md py-1 bg-surface-variant rounded-full">
            {activeSalaTasks.length}
          </span>
        )}
      </div>
      {/* Escritorio: flex-basis 0px como Alertas y Tareas (sin alto
          intrínseco: la lista larga no infla el bento, hace scroll). */}
      <div
        className={`divide-y divide-surface-variant overflow-y-auto${
          fillContainer ? ' flex-[1_1_0px] min-h-0' : ' flex-1 max-h-80'
        }`}
      >
        {salaTasksLoading ? (
          <div className="p-stack-lg text-center text-on-surface-variant font-label-md text-label-md">
            Cargando notificaciones...
          </div>
        ) : activeSalaTasks.length > 0 ? (
          <>
          {/* Solo quedan pasadas (plegadas): se dice que no hay nada por
              delante en vez de dejar la card vacía bajo «Pasadas». */}
          {salaSections.every((section) => section.key === 'past') && (
            <div className="flex items-center gap-stack-sm px-stack-md @md:px-stack-lg py-stack-md text-on-surface-variant">
              <CircleCheck aria-hidden className="h-[16px] w-[16px] shrink-0 text-secondary" />
              <p className="text-sm">Nada pendiente de hoy en adelante</p>
            </div>
          )}
          {salaSections.map((section) => (
            <SalaTaskSection
              key={section.key}
              label={section.label}
              count={section.tasks.length}
              collapsible={section.key === 'past'}
              className="divide-y divide-surface-variant"
              headerClassName="px-stack-md @md:px-stack-lg pt-stack-md pb-stack-xs"
            >
              {section.tasks.map((task) => (
                <SalaTaskRow key={task.id} task={task} onClick={() => setEditingSalaTask(task)} />
              ))}
            </SalaTaskSection>
          ))}
          </>
        ) : (
          <div className="p-stack-lg text-center text-on-surface-variant font-label-md text-label-md">
            Sin reservas, menús o encargos de sala
          </div>
        )}
      </div>
      <div className="p-stack-md bg-surface-container-high text-center border-t border-surface-variant shrink-0">
        <button
          onClick={() => router.push('/dashboard/sala-notificaciones')}
          className="text-label-md font-label-md text-on-surface-variant hover:text-primary transition-colors cursor-pointer"
        >
          MOSTRAR TODAS
        </button>
      </div>
    </div>
  );

  // Sin foto de stock: la tarjeta es un acceso directo al listado y no debe
  // aparentar un plato del restaurante que no existe.
  const recetasCard = (
    <Link
      href="/dashboard/recipes"
      className={`group tonal-layer-2 rounded-xl h-48 md:h-32 p-stack-lg md:p-stack-md flex items-end justify-between gap-stack-md border border-border hover:border-secondary hover:bg-surface-container-low transition-colors duration-200 ${cardLinkFocus}`}
    >
      <div>
        <p className="font-label-md text-label-md text-primary uppercase">Recetas</p>
        <p className="font-label-sm text-label-sm text-on-surface-variant">Fichas, escandallos y alérgenos</p>
      </div>
      <BookOpen aria-hidden className="h-[32px] w-[32px] text-on-surface-variant group-hover:text-secondary transition-colors" />
    </Link>
  );

  // Teaser de alertas de caducidad (FoodLabel próximas a caducar/caducadas,
  // umbral configurable en Settings → Etiquetado). Sin popup — decisión del
  // usuario: el aviso vive aquí, título en rojo cuando count > 0. Con
  // count === 0 sigue visible en tono neutral (no deja hueco en el grid).
  const hasExpiringLabels = (kpis?.expiringLabels?.count ?? 0) > 0;
  const caducidadesAlertCard = (
    <Link
      href="/dashboard/appcc/caducidades"
      className={`relative tonal-layer-2 p-stack-lg md:p-stack-md rounded-xl flex items-center justify-between border border-border hover:border-secondary transition-colors ${cardLinkFocus}`}
    >
      <div>
        <p
          className={`font-label-md text-label-md mb-stack-xs uppercase ${
            hasExpiringLabels ? 'text-error font-bold' : 'text-on-surface-variant'
          }`}
        >
          Caducidades
        </p>
        <span className="font-headline-lg text-headline-lg text-primary">
          {formatKPIValue(kpis?.expiringLabels?.count, kpisLoading)}
        </span>
        {hasExpiringLabels && kpis?.expiringLabels?.nearest && (
          <p className="text-[11px] mt-stack-xs text-error font-medium">
            {kpis.expiringLabels.nearest.itemName}
          </p>
        )}
        {!hasExpiringLabels && !kpisLoading && (
          <p className="text-[11px] mt-stack-xs text-on-surface-variant">
            Sin avisos
          </p>
        )}
      </div>
      <div className="w-12 h-12 bg-surface-variant rounded-full flex items-center justify-center">
        <Clock aria-hidden className="h-6 w-6 text-secondary" />
      </div>
    </Link>
  );

  const comprasCard = (
    <Link
      href="/dashboard/compras"
      className={`group tonal-layer-2 rounded-xl p-stack-lg border border-border border-dashed flex flex-col items-center justify-center gap-stack-md hover:border-secondary hover:bg-surface-container-low transition-colors duration-200 ${cardLinkFocus}`}
    >
      <ShoppingCart aria-hidden className="h-[40px] w-[40px] text-on-surface-variant group-hover:text-secondary transition-colors" />
      <p className="font-label-md text-label-md text-on-surface-variant">Compras</p>
    </Link>
  );

  const etiquetadoCard = (
    <Link
      href="/dashboard/etiquetado/nueva"
      className={`group relative tonal-layer-2 rounded-xl p-stack-lg md:p-stack-md flex flex-col justify-between gap-stack-md md:gap-stack-sm border border-border overflow-hidden hover:border-secondary hover:bg-surface-container-low transition-colors duration-200 ${cardLinkFocus}`}
    >
      {/* Motivo de etiqueta impresa: esquina troquelada + perforación */}
      <div
        aria-hidden
        className="pointer-events-none absolute -right-7 -top-7 h-16 w-16 rotate-45 border border-dashed border-border/70 group-hover:border-secondary/60 transition-colors"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute right-3 top-3 h-1.5 w-1.5 rounded-full border border-border group-hover:border-secondary/70 transition-colors"
      />

      <div className="flex items-center gap-stack-md">
        <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary-container/40 text-secondary transition-transform duration-300 group-hover:-rotate-6">
          <Tag aria-hidden className="h-[22px] w-[22px]" />
        </span>
        <div>
          <h5 className="font-label-md text-label-md text-primary uppercase tracking-wide">Etiquetado</h5>
          <p className="font-label-sm text-label-sm text-on-surface-variant">Trazabilidad y caducidades</p>
        </div>
      </div>

      <div className="flex items-center gap-stack-sm text-on-surface-variant group-hover:text-secondary transition-colors">
        <span className="font-label-sm text-label-sm">Crear etiqueta</span>
        <Plus aria-hidden className="h-[16px] w-[16px] transition-transform duration-300 group-hover:rotate-90" />
      </div>
    </Link>
  );

  // Fichar en este mismo dispositivo: /fichar abre el kiosco en las cuentas compartidas.
  const ficharCard = (
    <Link
      href="/fichar"
      className={`group tonal-layer-2 rounded-xl p-stack-lg md:p-stack-md flex items-center justify-between gap-stack-md border border-border hover:border-secondary hover:bg-surface-container-low transition-colors duration-200 ${cardLinkFocus}`}
    >
      <div className="flex items-center gap-stack-md">
        <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-secondary-container/40 text-secondary">
          <IdCard aria-hidden className="h-[22px] w-[22px]" />
        </span>
        <div>
          <h5 className="font-label-md text-label-md text-primary uppercase tracking-wide">Fichar</h5>
          <p className="font-label-sm text-label-sm text-on-surface-variant">Entrada, pausas y salida</p>
        </div>
      </div>
      <ArrowRight aria-hidden className="h-6 w-6 text-on-surface-variant group-hover:text-secondary transition-colors" />
    </Link>
  );

  const crearOrdenButton = (extraClassName: string) => (
    <button
      onClick={() => router.push('/dashboard/production')}
      className={`bg-primary text-primary-foreground px-stack-lg py-stack-md md:py-stack-sm rounded-lg font-label-md text-label-md hover:opacity-90 active:scale-95 transition-all items-center gap-stack-sm cursor-pointer ${extraClassName}`}
    >
      <ClipboardPlus aria-hidden className="h-[18px] w-[18px]" />
      CREAR ORDEN DE PRODUCCIÓN
    </button>
  );

  // Cards de un dispositivo configurado, por id (el botón Crear orden va en la
  // cabecera). Cada una sigue exigiendo su permiso.
  // fill: la card llena su celda de la rejilla (escritorio) y sus listas
  // muestran lo que cabe; false: alto natural (móvil).
  const renderConfiguredCard = (id: string, fill: boolean): ReactNode => ({
    'prep-tasks': showPrepTasks && renderPrepTasksBoard(fill),
    'sala-notificaciones': salaNotificacionesEnabled && renderSalaTasksBoard(fill),
    'pedidos-pendientes': showPedidos && pedidosPendientesCard,
    alertas: showAlerts && renderNotificacionesCard(fill),
    caducidades: showCaducidades && caducidadesAlertCard,
    sicted: showSicted && <SictedDashboardCard fitToHeight={fill} />,
    recetas: showRecetas && recetasCard,
    etiquetado: showEtiquetado && etiquetadoCard,
    compras: showCompras && comprasCard,
    personal: canManageCheckIn(user) && <PersonalDashboardCard />,
    raciones: showRaciones && <RacionesDashboardCard fitToHeight={fill} />,
    fichar: showFichar && ficharCard,
    // Vista previa de un dispositivo: lo que vería él, sin notas privadas.
    notas: showNotas && <NotasDashboardCard sharedDevice={Boolean(preview)} />,
  })[id];

  // Móvil y tablet (<1280px): lista de lo que pide atención en vez de cards,
  // con lo que la pantalla tenga activado.
  const attentionScreen = (
    <div className={preview && layout ? 'md:hidden' : 'xl:hidden'}>
      <AttentionListScreen
        tasks={
          showPrepTasks
            ? {
                list: allPrepTasks,
                isLoading: kpisLoading,
                onComplete: saveTaskDone,
                onPostpone: canSeeProduction ? (task) => setPostponingTask(task) : undefined,
                onLabel: canLabel ? (task) => router.push(labelTaskUrl(task)) : undefined,
              }
            : null
        }
        sictedEnabled={showSicted}
        expiringLabels={kpis?.expiringLabels}
        showExpiring={showCaducidades}
        dishesEnabled={layout ? showRaciones : moduleOn('raciones') && canSee('raciones')}
        staffEnabled={!layout || showWidget('personal')}
        pendingOrders={showPedidos ? (kpis?.pendingOrders ?? null) : null}
        unreadNotices={
          showAlerts
            ? { count: notifications.filter((n) => !n.read).length, onOpen: () => setAllNotificationsOpen(true) }
            : null
        }
        salaTasks={salaNotificacionesEnabled ? (salaTasks ?? []) : null}
        kpisLoading={kpisLoading}
        shortcuts={[
          ...(showFichar ? [{ href: '/fichar', label: 'Fichar', icon: 'fichar' as const }] : []),
          ...(showNotas ? [{ href: '/dashboard/notas', label: 'Notas', icon: 'notas' as const }] : []),
          ...(showCrearOrden ? [{ href: '/dashboard/production', label: 'Crear orden', icon: 'orden' as const }] : []),
          ...(showEtiquetado ? [{ href: '/dashboard/etiquetado/nueva', label: 'Etiquetar', icon: 'etiquetar' as const }] : []),
          ...(showRecetas ? [{ href: '/dashboard/recipes', label: 'Recetas', icon: 'recetas' as const }] : []),
          ...(showCompras ? [{ href: '/dashboard/compras', label: 'Compras', icon: 'compras' as const }] : []),
        ]}
      />
    </div>
  );

  return (
    <>
    {/* Por debajo de xl (1280px) el dashboard usa la vista apilada de una
        columna (mismo orden que en móvil), con las cards a ancho completo:
        el bento de 12 columnas solo se activa en xl, donde hay ancho
        suficiente para su split 4/8 y sus franjas de 3 columnas. A 1024
        (tablet / portátil pequeño) las cards quedaban en ~190–300px y se
        cortaba el texto.
        h- (no min-h) a propósito en xl: flex-1 en el bento de abajo
        necesita una altura DEFINIDA en este contenedor para repartir el
        hueco sobrante — con min-h (indefinida mientras el contenido no la
        supere) el navegador no tiene referencia y cada rama de flex/grid
        cae a su tamaño de contenido en cascada (probado: infla la página
        en vez de encajar). Con h- fija, si todo cabe con el mínimo legible
        de cada panel (min-h-[150px] en Sala/Alertas), el bento se estira
        exacto; si no cabe, sus hijos simplemente desbordan esta caja (sin
        overflow:hidden en ningún nivel) y es el documento quien hace scroll
        normal — nunca se recorta contenido a mitad de fila.
        Chrome fijo restado: solo lo de fuera de esta caja — header pt-16(64)
        + md:pb-8(32) del layout.tsx = 6rem. Su propio md:pt-stack-md ya va
        dentro del alto (border-box); restarlo otra vez dejaba un hueco bajo
        las cards. Sin pb propio en xl: el margen inferior es el del
        layout. */}
    <div className={`px-margin-mobile md:px-margin-desktop max-w-container-max-width mx-auto pb-24 md:pb-0 pt-8 md:pt-stack-md${
      // Monitor ancho con cuenta personal: la rejilla de 4 columnas usa el ancho.
      wideScreen ? ' min-[1680px]:max-w-[1920px]' : ''
    }${
      // Pantalla configurada: cabe entera en el alto de la pantalla desde md.
      layout ? ' md:flex md:flex-col md:h-[calc(100dvh-6rem)]' : ' xl:flex xl:flex-col xl:h-[calc(100dvh-6rem)]'
    }`}>
      {showUnitReview && (
        <Link
          href="/dashboard/warehouse?tab=revisar"
          className={`mb-stack-md flex items-center justify-between gap-stack-md rounded-xl border border-warning/40 bg-warning/10 px-stack-lg py-stack-sm md:shrink-0 ${cardLinkFocus}`}
        >
          <span className="font-label-md text-label-md text-warning">
            <Scale aria-hidden className="h-[18px] w-[18px] mr-2 inline align-middle" />
            {pendingUnitReview === 1
              ? '1 artículo con dudas en las unidades de su stock'
              : `${pendingUnitReview} artículos con dudas en las unidades de su stock`}
          </span>
          <span className="font-label-md text-label-md text-warning underline">Revisar</span>
        </Link>
      )}
      {preview && (
        <div className="mb-stack-md flex flex-wrap items-center justify-between gap-stack-md rounded-xl border border-secondary bg-secondary-container/20 px-stack-lg py-stack-sm md:shrink-0">
          <p className="font-label-md text-label-md text-primary">
            <Eye aria-hidden className="h-[18px] w-[18px] mr-1 align-middle" />
            {isListView
              ? `Vista previa de la ${isKitchenList ? 'lista de cocina' : 'lista de gerencia'}, con los permisos del dispositivo.`
              : 'Vista previa: arrastra las tarjetas para ordenarlas y cambia su tamaño (ancho × alto).'}
            {previewEdits && <span className="ml-1 text-error">Cambios sin guardar.</span>}
          </p>
          <div className="flex items-center gap-stack-md">
          <button
            type="button"
            disabled={!previewEdits || savePreview.isPending}
            onClick={async () => {
              if (!previewEdits) return;
              try {
                await savePreview.mutateAsync({ userId: preview.deviceId, layout: previewEdits });
              } catch (e) {
                notify({
                  type: 'error',
                  title: 'No se pudo guardar',
                  message: e instanceof Error ? e.message : 'Inténtalo de nuevo.',
                });
                return;
              }
              notify({ type: 'success', title: 'Pantalla guardada', message: previewEdits.title });
              setPreviewEdits(null);
              // Lo guardado pasa a ser la nueva base de la vista previa.
              router.replace(dashboardPreviewUrl(preview.deviceId, previewEdits));
            }}
            className="rounded-lg bg-primary px-stack-lg py-1.5 font-label-md text-label-md text-primary-foreground disabled:opacity-40 cursor-pointer"
          >
            {savePreview.isPending ? 'Guardando…' : 'Guardar en el dispositivo'}
          </button>
          <button
            type="button"
            // Abierta desde el editor se cierra; si se llegó por enlace, vuelve a Configuración.
            onClick={() => {
              window.close();
              router.push('/dashboard/settings#pantallas');
            }}
            className="font-label-md text-label-md text-secondary underline cursor-pointer"
          >
            Cerrar vista previa
          </button>
          </div>
        </div>
      )}
      {/* Header Section (la lista de cocina trae el suyo) */}
      {!isListView && (
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-stack-md md:shrink-0">
        <div>
          <h2 className="font-headline-lg text-headline-lg text-primary">
            {layoutLoading ? '\u00a0' : (layout?.title ?? DEFAULT_DASHBOARD_TITLE)}
          </h2>
          <p className="mt-stack-xs text-base text-on-surface-variant first-letter:uppercase">
            {new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
        </div>
        {showCrearOrden && crearOrdenButton('hidden md:flex')}
      </section>
      )}

      {layoutLoading ? null : layout && isManagerList ? (
        <ManagerListScreen
          title={layout.title}
          tasks={
            canSeePrepTasks
              ? { list: allPrepTasks, isLoading: kpisLoading, onComplete: saveTaskDone, canOpenProduction: canSeeProduction }
              : null
          }
          sala={
            salaNotificacionesEnabled
              ? { tasks: salaTasks, isLoading: salaTasksLoading, onOpen: setEditingSalaTask }
              : null
          }
          attention={
            canSeeAlerts
              ? {
                  groups: alertGroups,
                  unread: unreadNotifications.length,
                  isLoading: unreadAlerts.isLoading,
                  onOpenGroup: (group: AlertGroup) => setOpenAlertGroupKey(group.key),
                  onSeeAll: () => setOpenAlertGroupKey('todos'),
                  onMarkAll: confirmMarkAllUnread,
                }
              : null
          }
          pendingOrders={canEnterCompras ? (kpis?.pendingOrders ?? null) : null}
          expiringLabels={
            canSeeEtiquetado ? { count: kpis?.expiringLabels?.count ?? 0, isLoading: kpisLoading } : null
          }
          showSicted={canSeeSicted}
          showRaciones={moduleOn('raciones') && canSee('raciones')}
          showNotas={moduleOn('notas') && canSee('notas') && !preview}
          showCompras={canEnterCompras}
          showCrearOrden={canSeeProduction}
        />
      ) : layout && isKitchenList ? (
        <KitchenListScreen
          title={layout.title}
          tasks={allPrepTasks}
          tasksLoading={kpisLoading}
          showTasks={canSeePrepTasks}
          onComplete={saveTaskDone}
          onPostpone={canSeeProduction ? (task) => setPostponingTask(task) : undefined}
          onLabel={canLabel ? (task) => router.push(labelTaskUrl(task)) : undefined}
          sala={
            salaNotificacionesEnabled
              ? { tasks: salaTasks, isLoading: salaTasksLoading, onOpen: setEditingSalaTask }
              : null
          }
          expiringLabels={
            canSeeEtiquetado ? { count: kpis?.expiringLabels?.count ?? 0, isLoading: kpisLoading } : null
          }
          showSicted={canSeeSicted}
          showRaciones={showRaciones}
          showRecipes={canSeeRecipes}
          showLabels={canSeeEtiquetado}
        />
      ) : layout ? (
        <>
        {attentionScreen}
        {/* Dispositivo con pantalla configurada: sus cards, en su orden y a su
            tamaño (el bento de abajo está ajustado a mano para el juego
            completo de cards y no admite huecos arbitrarios). */}
        <ConfiguredDashboardGrid
          slots={layout.widgets}
          renderCard={renderConfiguredCard}
          onChange={preview ? (widgets) => setPreviewEdits({ ...layout, widgets }) : undefined}
          wide={wideScreen}
        />
        </>
      ) : (
      <>
      {/* Gerencia: incidencias del personal, lo primero (también en móvil). */}
      {attentionScreen}
      <div className="mt-stack-md hidden empty:hidden xl:block xl:shrink-0">
        <PersonalDashboardCard />
      </div>


      {/* Bento Grid Content (solo xl / escritorio ≥1280px). grid-rows minmax(0,1fr): si hay
          hueco de sobra, la fila lo llena entero (cards estiradas). Sin
          min-h-0 aquí ni en las columnas a propósito: cada nivel debe
          seguir respetando el mínimo real de su contenido (Sala/Alertas
          con min-h-[150px] más abajo). Si ese mínimo no cabe en el hueco
          disponible, la fila — y con ella toda la página — crece por
          encima del viewport en vez de recortar contenido; forzar
          min-h-0 aquí lo evitaba, pero a costa de que el contenido se
          desbordara por detrás de la franja inferior en vez de empujarla
          hacia abajo (bug real, visto en pantalla: Caducidades solapada
          sobre Notificaciones y Alertas). */}
      <div className="hidden xl:grid xl:grid-cols-12 gap-gutter mt-stack-md xl:flex-1 xl:grid-rows-[minmax(0,1fr)]">
        {/* Key Indicators Column */}
        <div className="md:col-span-4 md:flex md:flex-col md:gap-gutter">
          {canEnterCompras && pedidosPendientesCard}
          {salaNotificacionesEnabled && renderSalaTasksBoard(true)}
          {canSeeAlerts && renderNotificacionesCard(true)}
        </div>

        {/* Main Task Board. min-h-0 SÍ hace falta aquí (a diferencia del
            resto del bento): el `h-full` de renderPrepTasksBoard resuelve
            contra un ancestro de altura indefinida durante el cálculo de
            tamaño mínimo intrínseco del grid, y eso infla esta columna a
            un valor absurdo (visto en pantalla: ~1880px con el board
            vacío). min-h-0 neutraliza esa contribución sin afectar al
            stretch real una vez la fila del grid ya está resuelta. */}
        <div className="md:col-span-8 md:min-h-0 md:flex md:flex-col md:gap-gutter">
          <div className="md:flex-1 md:min-h-0">{canSeePrepTasks && renderPrepTasksBoard(true)}</div>
          {/* Con SICTED, Caducidades + SICTED van bajo Tareas de preparación (que
              encoge) en vez de en la franja inferior: la columna izquierda ya
              fija el alto de la fila, así crecen sin alargar la página. */}
          {canSeeSicted && (
            <div className="grid grid-cols-3 gap-gutter md:h-60 md:shrink-0">
              {canSeeEtiquetado && caducidadesAlertCard}
              <div className={canSeeEtiquetado ? 'col-span-2' : 'col-span-3'}>
                <SictedDashboardCard />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Atmospheric Secondary Layer (solo xl / escritorio ≥1280px). Las 3 columnas usan ternarios
          (no `&&`) para que ninguna quede vacía cuando falta un permiso —
          un tenant con recetas activo pero etiquetado desactivado (o
          viceversa) no debe ver un hueco en el grid.
          Con SICTED no se pinta: Caducidades sube junto a la card SICTED
          (arriba) y Etiquetado y Recetas siguen en el menú. */}
      <section className={`hidden mt-gutter xl:grid-cols-3 gap-gutter xl:shrink-0 ${canSeeSicted ? '' : 'xl:grid'}`}>
        {canSeeEtiquetado ? (
          caducidadesAlertCard
        ) : (
          <div className="tonal-layer-2 rounded-xl p-stack-lg border border-border border-dashed flex flex-col items-center justify-center gap-stack-md">
            <Clock aria-hidden className="h-[40px] w-[40px] text-on-surface-variant" />
            <p className="font-label-md text-label-md text-on-surface-variant">Caducidades no disponible</p>
          </div>
        )}

        {canSeeEtiquetado ? (
          etiquetadoCard
        ) : (
          <Link
            href="/dashboard/dashboard-interactivo"
            className={`group tonal-layer-2 rounded-xl p-stack-lg border border-border border-dashed flex flex-col items-center justify-center gap-stack-md hover:border-secondary hover:bg-surface-container-low transition-colors duration-200 ${cardLinkFocus}`}
          >
            <ChartLine aria-hidden className="h-[40px] w-[40px] text-on-surface-variant group-hover:text-secondary transition-colors" />
            <p className="font-label-md text-label-md text-on-surface-variant">Dashboard interactivo</p>
          </Link>
        )}

        {canSeeRecipes ? (
          recetasCard
        ) : (
          <div className="tonal-layer-2 rounded-xl p-stack-lg border border-border border-dashed flex flex-col items-center justify-center gap-stack-md">
            <BookOpen aria-hidden className="h-[40px] w-[40px] text-on-surface-variant" />
            <p className="font-label-md text-label-md text-on-surface-variant">Recetas no disponible</p>
          </div>
        )}
      </section>
      </>
      )}
    </div>
    {postponingTask && (
      <PostponeTaskDialog
        task={postponingTask}
        open={Boolean(postponingTask)}
        onOpenChange={(open) => {
          if (!open) setPostponingTask(null);
        }}
      />
    )}
    <AllNotificationsDialog
      open={Boolean(openAlertGroup)}
      onOpenChange={(open) => {
        if (!open) setOpenAlertGroupKey(null);
      }}
      title={openAlertGroup?.label}
      notifications={openAlertGroup?.items ?? []}
      onOpenNotification={openNotification}
      onMarkRead={markManyAsRead}
    />
    <AllNotificationsDialog
      open={allNotificationsOpen}
      onOpenChange={setAllNotificationsOpen}
      notifications={filteredNotifications}
      onOpenNotification={openNotification}
      onMarkRead={markManyAsRead}
    />
    <SalaTaskModal
      open={Boolean(editingSalaTask)}
      onOpenChange={(open) => {
        if (!open) setEditingSalaTask(null);
      }}
      task={editingSalaTask}
    />
    </>
  );
}