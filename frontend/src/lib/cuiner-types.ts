/** Tipos del módulo Cuiner (conector con el TPV y la gestión de Cuiner). */

/** Usan Cuiner; la configuración del conector solo la cambian ADMIN/OWNER/SUPERADMIN. */
export const CUINER_ROLES: string[] = ['ADMIN', 'OWNER', 'SUPERADMIN', 'USER_CUINER'];

export type CuinerMode = 'DRY_RUN' | 'LIVE';
export type CuinerExportStatus = 'PENDIENTE' | 'SIMULADO' | 'ENVIADO' | 'ERROR';
export type CuinerDishTipo = 'P' | 'I' | 'M';

export interface CuinerConfig {
  id: string;
  tenantId: string;
  enabled: boolean;
  mode: CuinerMode;
  empresa: string;
  centro: string;
  almacen: string;
  actUsuario: string | null;
  warehouseId: string | null;
  autoApplySales: boolean;
  hasConnectorToken: boolean;
  lastVentasCabId: number;
  lastSeenAt: string | null;
}

export interface CuinerStatus {
  config: CuinerConfig | null;
  catalog: { suppliers: number; articles: number; articleSuppliers: number; dishes: number };
  sales: Partial<Record<'PENDIENTE' | 'APLICADA' | 'SIN_MAPEO' | 'IGNORADA' | 'HISTORICO', number>>;
}

export interface UpdateCuinerConfigInput {
  enabled?: boolean;
  mode?: CuinerMode;
  centro?: string;
  almacen?: string;
  actUsuario?: string | null;
  warehouseId?: string | null;
  autoApplySales?: boolean;
}

export interface CuinerCodeRef {
  codigo: string;
  nombre: string;
}

export interface CuinerSuggestion extends CuinerCodeRef {
  reason: 'cif' | 'nombre';
}

export interface CuinerSupplierRow {
  supplierId: string;
  name: string;
  cifNif: string | null;
  mapped: CuinerCodeRef | null;
  suggestion: CuinerSuggestion | null;
}

export interface CuinerProductRow {
  productId: string;
  name: string;
  mapped: CuinerCodeRef | null;
  suggestion: CuinerSuggestion | null;
}

export interface CuinerDishRow {
  tipo: CuinerDishTipo;
  producto: string;
  nombre: string;
  sold: number;
  mapped:
    | { kind: 'recipe'; id: string; name: string }
    /** Marcado «No descontar»: sus ventas no tocan el stock. */
    | { kind: 'none' }
    | {
        kind: 'product';
        id: string;
        name: string;
        referenceUnit: string;
        servingMeasure: Pick<ServingMeasure, 'id' | 'name' | 'quantity' | 'unit'> | null;
      }
    | null;
}

/** Lo que sale de un artículo en cada venta: chupito 4 cl, caña 20 cl, café 7 g. */
export interface ServingMeasure {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  /** Palabras del nombre del plato en el TPV que delatan la medida. */
  keywords: string[];
  /** Platos enlazados que la usan. */
  linkedDishes: number;
}

/** Con qué enlazar un plato vendido que aún no descuenta stock. */
export type CuinerLinkTarget =
  | { kind: 'recipe'; id: string; name: string }
  | {
      kind: 'product';
      id: string;
      name: string;
      referenceUnit: string;
      avgUnitWeight: number | null;
      /** null: cada venta descuenta 1 unidad entera. */
      servingMeasure: Pick<ServingMeasure, 'id' | 'name' | 'quantity' | 'unit'> | null;
    }
  | { kind: 'none' };

export interface CuinerLinkSuggestion {
  tipo: CuinerDishTipo;
  producto: string;
  nombre: string;
  familia: string | null;
  /** Unidades vendidas en los últimos 6 meses. */
  sold: number;
  group: 'clear' | 'doubt' | 'none';
  target: CuinerLinkTarget | null;
  reason: string | null;
  /** Falta decir cuánto sale en cada venta: no se puede aceptar tal cual. */
  needsMeasure: boolean;
}

export interface CuinerDishLinkInput {
  tipo: CuinerDishTipo;
  producto: string;
  recipeId?: string | null;
  productId?: string | null;
  servingMeasureId?: string | null;
  noStock?: boolean;
}

/** Platos servidos a 0 € dentro de un menú, y para cuántos es cada ración. */
export interface CuinerMenu {
  tipo: 'M' | 'P';
  producto: string;
  nombre: string;
  dishes: CuinerMenuDish[];
}

export interface CuinerMenuDish {
  producto: string;
  nombre: string;
  /** Servidos en los últimos 90 días: Cuiner manda uno por comensal. */
  served: number;
  share: { recipe: { id: string; name: string }; people: number } | null;
  /** Receta con la que está enlazado en la carta. */
  usualRecipe: { id: string; name: string } | null;
}

export interface CuinerMenuShareInput {
  menuTipo: 'M' | 'P';
  menuProducto: string;
  producto: string;
  recipeId: string;
  people: number;
}

export type ServingMeasureInput = Pick<ServingMeasure, 'name' | 'quantity' | 'unit' | 'keywords'>;

export interface CuinerPage<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CuinerCatalogHit {
  codigo: string;
  nombre: string;
  detalle: string | null;
}

export interface CuinerDocLine {
  articulo: string;
  descripcion: string;
  unidades: number;
  importe: number;
  descuentoP: number;
  base: number;
  costeUM: number;
  tipoIva: string;
  iva: number;
}

export interface CuinerAlbaranPayload {
  codigo: string;
  centro: string;
  fecha: string;
  numdoc: string | null;
  lineas: CuinerDocLine[];
  sumas: { tipoIva: number; base: number; cuota: number }[];
  total: number;
}

export interface CuinerExportPreview {
  problems: string[];
  payload: CuinerAlbaranPayload | null;
}

export interface CuinerAlbaranExport {
  id: string;
  albaranId: string;
  status: CuinerExportStatus;
  cuinerIdDocsCab: number | null;
  error: string | null;
  attempts: number;
  requestedAt: string;
  processedAt: string | null;
  payload: CuinerAlbaranPayload;
}

export const CUINER_EXPORT_STATUS_LABELS: Record<CuinerExportStatus, string> = {
  PENDIENTE: 'Pendiente del conector',
  SIMULADO: 'Simulado (no escrito)',
  ENVIADO: 'Enviado a Cuiner',
  ERROR: 'Error',
};

export const CUINER_DISH_TIPO_LABELS: Record<CuinerDishTipo, string> = {
  P: 'Platos',
  M: 'Menús',
  I: 'Ingredientes / extras',
};

export interface CuinerSalesPreview {
  pendingLines: number;
  linesToApply: number;
  linesUnmapped: number;
  consumption: { productId: string; name: string; unit: string; formats: number }[];
  unmappedDishes: { tipo: CuinerDishTipo; producto: string; nombre: string; unidades: number }[];
  warnings: string[];
  /** Artículos con ventas anteriores a su último recuento, que no se restan. */
  countedProducts: number;
  /** Raciones que salen de platos contados ya hechos (negativo = devolución). */
  madeDishes?: { recipeId: string; name: string; portions: number }[];
  /** Inventario a medio contar: hasta cerrarlo no se descuentan ventas. */
  openCount: string | null;
  autoApplySales: boolean;
  salesAppliedAt: string | null;
  dateFrom: string | null;
  dateTo: string | null;
}

// ─── Informe de ventas ──────────────────────────────────────────────────────

export type SalesReportGroupBy = 'day' | 'week' | 'month' | 'year' | 'total';
export type SalesReportFormat = 'xlsx' | 'csv' | 'pdf';

export interface SalesReportQuery {
  from: string;
  to: string;
  groupBy: SalesReportGroupBy;
  /** 1 familia, 2 subfamilia, 3 sección, 4 plato. */
  level: number;
  /** Ruta de familia a la que se ha bajado («BEBIDAS ALCOHOL-LICORES»). */
  family?: string;
}

export interface SalesReportAmounts {
  units: number;
  invitedUnits: number;
  base: number;
  total: number;
}

export interface SalesReportRow extends SalesReportAmounts {
  key: string;
  label: string;
  family?: string;
  share: number;
}

export interface SalesReport {
  query: SalesReportQuery;
  periods: { key: string; label: string; rows: SalesReportRow[]; totals: SalesReportAmounts }[];
  totals: SalesReportAmounts;
  missingAmounts: number;
  history: { done: boolean; oldestDate: string | null };
}
