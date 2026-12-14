/**
 * Resuelve a qué ruta navegar al hacer click en una notificación de la
 * campana, a partir de la entidad de origen (`Alert.entityType`/`entityId`
 * en backend). La URL se calcula aquí, no se guarda en BD, para no acoplar
 * filas de BD a la estructura de rutas de Next.js.
 *
 * PRODUCTION_ORDER queda fuera a propósito: no existe página de detalle hoy
 * (módulo de Producción en rework). Un tipo sin entrada aquí simplemente no
 * navega (comportamiento actual de la campana).
 */
const ENTITY_ROUTES: Record<string, (id: string) => string> = {
  PRODUCT: (id) => `/dashboard/articulos?productId=${id}&tab=historial-precios`,
  // Formato dudoso: se corrige en la oferta de cada proveedor.
  PRODUCT_OFFERS: (id) => `/dashboard/articulos?productId=${id}&tab=proveedor-stock`,
  PURCHASE_ORDER: (id) => `/dashboard/compras/pedidos/${id}`,
  // Turnos publicados: cada persona ve los suyos en Mi espacio (el id es el lunes).
  SCHEDULE_WEEK: () => '/dashboard/mi-espacio',
  // Aquí el estado sale arriba; Configuración es larga y su ancla falla al cargar.
  SERVER_BACKUP: () => '/dashboard/backups',
  BACKUP_DESTINATION: () => '/dashboard/backups',
  // Alguien fichó un día de cierre: «Hoy abrimos» está en las hojas de hoy.
  SICTED_CLOSED_DAY: () => '/dashboard/sicted/hoy',
};

export function resolveNotificationRoute(
  entityType?: string,
  entityId?: string,
): string | null {
  if (!entityType || !entityId) {
    return null;
  }
  return ENTITY_ROUTES[entityType]?.(entityId) ?? null;
}
