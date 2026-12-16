'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, LoaderCircle, Scale } from 'lucide-react';
import { useStockUnitReviewCount } from '@/hooks/use-stock-unit-review';
import { useAuth } from '@/contexts/auth.context';
import { useDashboardKPIs, useCompleteProductionTask } from '@/hooks/use-dashboard-kpis';
import type { UpcomingProductionTask } from '@/hooks/use-dashboard-kpis';
import { useSalaTasks, type SalaTask } from '@/hooks/use-sala-tasks';
import { useModules } from '@/features/modules/hooks/use-modules';
import { useSectionAccess } from '@/features/modules/hooks/use-section-access';
import { PostponeTaskDialog } from './production/tasks/postpone-task-dialog';
import { canManageCheckIn } from './check-in/components/check-in-form-styles';
import { KitchenListScreen } from './kitchen-list-screen';
import { ManagerListScreen } from './manager-list-screen';
import { groupManagerAlerts, type AlertGroup } from './manager-alert-groups';
import { useAlerts } from '@/hooks/use-alerts';
import type { NotificationEvent } from '@/lib/websocket-client';
import { AllNotificationsDialog } from './dashboard-notifications';
import { SalaTaskModal } from '@/components/sala-tasks/sala-task-modal';
import { useMyDashboardLayout } from '@/features/dashboard-layout/use-dashboard-layout';
import { useConfirm } from '@/contexts/confirm.context';
import { useDashboardPreview } from '@/features/dashboard-layout/use-dashboard-preview';
import { DEFAULT_DASHBOARD_TITLE, homeView } from '@/features/dashboard-layout/dashboard-widgets';
import { resolveNotificationRoute } from '@/lib/notification-routes';
import { useWebSocketNotifications, useWebSocketRooms } from '@/hooks/use-websocket';

export const dynamic = 'force-dynamic';

/**
 * Inicio. Hay dos: la lista del personal (tareas en grande, Sala y lo que
 * caduca) y la de gerencia (avisos agrupados, Sala de la semana y cifras).
 * Cada cuenta ve siempre el mismo: se adaptan al ancho apilando columnas, sin
 * cambiar de estructura ni de botones al girar la tablet.
 */
export default function DashboardPage() {
  const { isLoading, isAuthenticated, user } = useAuth();
  const router = useRouter();
  const confirm = useConfirm();
  const { data: kpis, isLoading: kpisLoading } = useDashboardKPIs();
  const completeTask = useCompleteProductionTask();
  const [postponingTask, setPostponingTask] = useState<UpcomingProductionTask | null>(null);
  const { isEnabled, modules } = useModules();
  const ownAccess = useSectionAccess();
  // Vista previa de un dispositivo (administración): sus permisos y su pantalla.
  const preview = useDashboardPreview();
  const { canSee, canEnter } = preview ?? ownAccess;
  // Solo cuando ya se sabe que el módulo está activo: isEnabled devuelve true
  // mientras carga y la consulta del módulo daría 403 en tenants sin él.
  const moduleOn = (moduleId: string) => modules !== null && isEnabled(moduleId);

  // Pantalla configurada en Configuración → Pantallas. Una de las antiguas de
  // tarjetas conserva su selección de piezas; las listas y las cuentas sin
  // configurar enseñan todo lo que permiten los permisos.
  const ownLayout = useMyDashboardLayout();
  const layout = preview ? preview.layout : ownLayout.layout;
  const layoutLoading = preview ? preview.isLoading : ownLayout.isLoading;
  const view = homeView(layout, preview ? { isSharedAccount: true } : user);
  const isManagerView = view === 'manager-list';
  const pickedWidgets = layout && (layout.view ?? 'cards') === 'cards' ? layout.widgets : null;
  const showWidget = (id: string) => !pickedWidgets || pickedWidgets.some((w) => w.id === id);

  const canSeeProduction = canSee('production');
  const canSeePrepTasks = (canSeeProduction || canSee('production.tasks')) && showWidget('prep-tasks');
  const canEnterCompras = canEnter('compras');
  const canSeeAlerts = (canSee('recipes.cost') || canSee('compras')) && showWidget('alertas');
  const canSeeEtiquetado = moduleOn('etiquetado') && canSee('etiquetado');
  const canLabel = moduleOn('etiquetado') && canSee('etiquetado.emit');
  const salaEnabled =
    moduleOn('sala-notificaciones') && canSee('sala-notificaciones') && showWidget('sala-notificaciones');
  const showSicted = moduleOn('sicted') && canSee('sicted') && showWidget('sicted');
  const showRaciones = moduleOn('raciones') && canSee('raciones') && showWidget('raciones');
  const showExpiring = canSeeEtiquetado && showWidget('caducidades');
  const showPedidos = canEnterCompras && showWidget('pedidos-pendientes');
  const showCrearOrden = canSeeProduction && showWidget('crear-orden');
  // Fichar y Notas: accesos de las pantallas configuradas (los dispositivos).
  const showFichar = !!layout && moduleOn('check-in') && canSee('check-in') && showWidget('fichar');
  const showNotas = moduleOn('notas') && canSee('notas') && showWidget('notas');

  // Aviso de stock con dudas de unidades: para quien gestiona almacenes, no en
  // dispositivos compartidos ni en la vista previa de una pantalla.
  const canReviewUnits = moduleOn('almacenes') && canSee('almacenes') && !preview && !user?.isSharedAccount;
  const { data: pendingUnitReview = 0 } = useStockUnitReviewCount(canReviewUnits);
  const showUnitReview = canReviewUnits && pendingUnitReview > 0;

  const { data: salaTasks, isLoading: salaTasksLoading } = useSalaTasks(salaEnabled);
  const [editingSalaTask, setEditingSalaTask] = useState<SalaTask | null>(null);
  // Gerencia: todos los avisos sin leer, para contarlos y agruparlos; al pulsar
  // un grupo se abre la lista de ese tipo.
  const unreadAlerts = useAlerts(1000, { unreadOnly: true, enabled: isManagerView && canSeeAlerts });
  // Se guarda la clave del grupo, no una copia: así lo descartado sale de la ventana al instante.
  const [openAlertGroupKey, setOpenAlertGroupKey] = useState<string | null>(null);
  const { markAsRead, markManyAsRead } = useWebSocketNotifications();
  const { joinDashboard } = useWebSocketRooms();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.push('/login');
  }, [isLoading, isAuthenticated, router]);

  useEffect(() => {
    if (!isLoading && isAuthenticated) joinDashboard();
  }, [isLoading, isAuthenticated, joinDashboard]);

  if (!isAuthenticated || isLoading) {
    return (
      <div role="status" className="min-h-screen flex items-center justify-center bg-background text-on-surface">
        <div className="flex flex-col items-center gap-4">
          <LoaderCircle aria-hidden className="h-9 w-9 animate-spin text-secondary" strokeWidth={1.5} />
          <p className="text-base">Comprobando la sesión…</p>
        </div>
      </div>
    );
  }

  const saveTaskDone = (task: UpcomingProductionTask) =>
    completeTask.mutateAsync({ orderId: task.id, actualTime: task.estimatedTime ?? 0 });
  // Etiquetar desde la tarea: Nueva etiqueta con la receta ya elegida o, si la
  // tarea es de título libre, con ese nombre listo para un plato sin receta.
  const labelTaskUrl = (task: UpcomingProductionTask) =>
    task.recipeId
      ? `/dashboard/etiquetado/nueva?recipeId=${task.recipeId}`
      : `/dashboard/etiquetado/nueva?itemName=${encodeURIComponent(task.title)}`;

  const openNotification = (notif: NotificationEvent) => {
    markAsRead(notif.id);
    const route = resolveNotificationRoute(notif.entityType, notif.entityId);
    if (route) router.push(route);
  };
  // Avisos sin leer con la forma de la campana.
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
  // Marcar como leídos no tiene vuelta atrás: se pregunta antes, con cuántos son.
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

  const title = layout?.title ?? DEFAULT_DASHBOARD_TITLE;
  const tasks = kpis?.upcomingProductionTasks ?? [];
  const sala = salaEnabled ? { tasks: salaTasks, isLoading: salaTasksLoading, onOpen: setEditingSalaTask } : null;
  const expiringLabels = showExpiring ? { count: kpis?.expiringLabels?.count ?? 0, isLoading: kpisLoading } : null;
  const pendingOrders = showPedidos ? (kpis?.pendingOrders ?? null) : null;

  return (
    <>
      <div className="px-margin-mobile md:px-margin-desktop max-w-container-max-width mx-auto pb-24 md:pb-0 pt-8 md:pt-stack-md md:flex md:flex-col md:h-[calc(100dvh-6rem)]">
        {showUnitReview && (
          <Link
            href="/dashboard/warehouse?tab=revisar"
            className="mb-stack-md flex items-center justify-between gap-stack-md rounded-xl border border-warning/40 bg-warning/10 px-stack-lg py-stack-sm md:shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="font-label-md text-label-md text-warning">
              <Scale aria-hidden className="h-[18px] w-[18px] mr-2 inline align-middle" strokeWidth={1.5} />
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
              <Eye aria-hidden className="h-[18px] w-[18px] mr-1 inline align-middle" strokeWidth={1.5} />
              {`Vista previa de la ${isManagerView ? 'lista de gerencia' : 'lista del personal'}, con los permisos del dispositivo.`}
            </p>
            <button
              type="button"
              // Abierta desde el editor se cierra; si se llegó por enlace, vuelve a Configuración.
              onClick={() => {
                window.close();
                router.push('/dashboard/settings#pantallas');
              }}
              className="min-h-11 font-label-md text-label-md text-secondary underline cursor-pointer"
            >
              Cerrar vista previa
            </button>
          </div>
        )}

        {layoutLoading ? null : isManagerView ? (
          <ManagerListScreen
            title={title}
            tasks={
              canSeePrepTasks
                ? { list: tasks, isLoading: kpisLoading, onComplete: saveTaskDone, canOpenProduction: canSeeProduction }
                : null
            }
            sala={sala}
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
            pendingOrders={pendingOrders}
            expiringLabels={expiringLabels}
            showSicted={showSicted}
            showRaciones={showRaciones}
            showNotas={showNotas && !preview}
            showPersonal={canManageCheckIn(user) && !preview && showWidget('personal')}
            showCompras={canEnterCompras && showWidget('compras')}
            showCrearOrden={showCrearOrden}
          />
        ) : (
          <KitchenListScreen
            title={title}
            tasks={tasks}
            tasksLoading={kpisLoading}
            showTasks={canSeePrepTasks}
            onComplete={saveTaskDone}
            onPostpone={canSeeProduction ? (task) => setPostponingTask(task) : undefined}
            onLabel={canLabel ? (task) => router.push(labelTaskUrl(task)) : undefined}
            sala={sala}
            expiringLabels={expiringLabels}
            pendingOrders={pendingOrders}
            showSicted={showSicted}
            showRaciones={showRaciones}
            showRecipes={canSee('recipes') && showWidget('recetas')}
            showLabels={canSeeEtiquetado && showWidget('etiquetado')}
            showFichar={showFichar}
            showNotas={showNotas}
            showCrearOrden={showCrearOrden}
          />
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
