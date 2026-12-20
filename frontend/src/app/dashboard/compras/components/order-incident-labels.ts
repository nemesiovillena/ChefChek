import type { IncidentKind, IncidentResolution } from '@/hooks/use-purchase-orders';

/** Qué ha ido mal con el producto (espejo de INCIDENT_KINDS del backend). */
export const INCIDENT_KIND_LABELS: Record<IncidentKind, string> = {
  NO_LLEGADO: 'No ha llegado',
  CANTIDAD: 'Cantidad incorrecta',
  MAL_ESTADO: 'Mal estado',
  EQUIVOCADO: 'Producto equivocado',
  OTRO: 'Otro problema',
};

/** Solución acordada con el proveedor (espejo de INCIDENT_RESOLUTIONS). */
export const INCIDENT_RESOLUTION_LABELS: Record<IncidentResolution, string> = {
  LO_TRAEN: 'Lo traen más tarde',
  ABONO: 'Abono',
  DEVUELTO: 'Devuelto, no recibido',
  OTRA: 'Otra solución',
};
