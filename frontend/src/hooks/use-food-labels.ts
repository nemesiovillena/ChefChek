import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';
import { useApiQuery } from './use-api';
import {
  getDefaultZebraPrinter,
  listZebraPrinters,
  type ZebraDevice,
} from '@/lib/zebra-browser-print';
import { checkAfterPrint, waitForReadyZebra, zplLabelLengthDots } from '@/lib/zebra-printer-readiness';
import { PrintTrace, traceErrorMessage } from '@/lib/zebra-print-trace';

export type LabelType = 'ELABORATED' | 'HANDLED';
export type StorageCondition = 'REFRIGERATED' | 'FROZEN' | 'AMBIENT';
export type ExpiryStatus = 'ok' | 'expiring_soon' | 'expired';
/** Destino de una etiqueta retirada: se gastó o se tiró. */
export type RetiredDisposition = 'CONSUMED' | 'DISCARDED';

export const RETIRED_DISPOSITION_LABEL: Record<RetiredDisposition, string> = {
  CONSUMED: 'Consumida',
  DISCARDED: 'Desechada',
};

export interface FoodLabelIngredientLot {
  id: string;
  productId: string | null;
  productName: string;
  lotId: string | null;
  lotNumber: string;
  quantityUsed: number | null;
  unit: string | null;
}

export interface FoodLabel {
  id: string;
  labelType: LabelType;
  recipeId: string | null;
  productId: string | null;
  itemName: string;
  lotNumber: string;
  sourceLotId: string | null;
  supplierName: string | null;
  purchaseDate: string | null;
  preparedAt: string;
  manufacturerExpiryDate: string | null;
  useByDate: string;
  frozenAt: string | null;
  frozenUseByDate: string | null;
  storageCondition: StorageCondition;
  storageTempMin: number | null;
  storageTempMax: number | null;
  shelfLifeDaysApplied: number | null;
  quantity: number | null;
  quantityUnit: string | null;
  portions: number | null;
  allergens: number[];
  notes: string | null;
  createdByName: string;
  reprintCount: number;
  qrToken: string;
  voidedAt: string | null;
  voidReason: string | null;
  retiredAt: string | null;
  retiredDisposition: RetiredDisposition | null;
  retiredByName: string | null;
  editedAt: string | null;
  editedByName: string | null;
  editCount: number;
  createdAt: string;
  /** Negativo si ya caducó. `null` en etiquetas anuladas o retiradas. */
  daysUntilExpiry: number | null;
  /** `null` en etiquetas anuladas o retiradas. */
  expiryStatus: ExpiryStatus | null;
  ingredientLots: FoodLabelIngredientLot[];
  recipe: { id: string; name: string } | null;
  product: { id: string; name: string } | null;
  sourceLot: {
    id: string;
    lotNumber: string;
    receivedAt: string;
    expiryDate: string | null;
    supplier: { name: string } | null;
  } | null;
}

export interface FoodLabelListResponse {
  data: FoodLabel[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface FoodLabelListQuery {
  labelType?: LabelType;
  recipeId?: string;
  productId?: string;
  lotNumber?: string;
  from?: string;
  to?: string;
  includeVoided?: boolean;
  /** `active` = sin retirar; `retired` = gastadas/desechadas; sin valor = todas. */
  retirement?: 'active' | 'retired';
  page?: number;
  pageSize?: number;
  /** Filtra a `daysUntilExpiry <= N` (incluye ya caducadas). */
  expiringWithinDays?: number;
  /** `status` = activas antes que retiradas y, dentro, por caducidad. */
  sortBy?: 'preparedAt' | 'useByDate' | 'itemName' | 'status';
  sortOrder?: 'asc' | 'desc';
}

export interface ConservationConfig {
  storageCondition: StorageCondition | null;
  storageTempMin: number | null;
  storageTempMax: number | null;
  shelfLifeDays: number | null;
  shelfLifeFrozenDays: number | null;
}

export interface PrepContextLot {
  id: string;
  lotNumber: string;
  receivedAt: string;
  expiryDate: string | null;
  supplierName: string | null;
  quantity: number;
  /**
   * Lote de un albarán con el pedido recibido y aún sin confirmar: no hay
   * `Lot` todavía, se etiqueta con la línea del albarán + el nº de lote.
   */
  albaranLineId?: string;
}

export interface RecipePrepContext {
  recipeId: string;
  name: string;
  allergens: number[];
  portions: number;
  conservation: ConservationConfig;
  ingredients: Array<{
    productId: string;
    productName: string;
    quantity: number;
    unit: string;
    lastKnownLot: string | null;
    availableLots: PrepContextLot[];
  }>;
  subRecipes: Array<{ subRecipeId: string; name: string }>;
  /** Contador de raciones de la receta: si lo hay, las raciones son obligatorias. */
  portionCounter?: PrepPortionCounter | null;
}

export interface PrepPortionCounter {
  id: string;
  name: string;
  available: number;
}

/** Compra confirmada de un artículo sin nº de lote (típico de Makro). */
export interface ProductPurchase {
  albaranLineId: string;
  date: string;
  supplierName: string | null;
  albaranNumber: string | null;
  quantity: number;
  unit: string | null;
}

export interface ProductPrepContext {
  productId: string;
  name: string;
  allergens: number[];
  conservation: ConservationConfig;
  lots: PrepContextLot[];
  purchases: ProductPurchase[];
  manufacturerExpiryCandidate: string | null;
  portionCounter?: PrepPortionCounter | null;
}

export interface CreateFoodLabelInput {
  labelType: LabelType;
  recipeId?: string;
  /** ELABORATED sin receta: nombre del plato y alérgenos declarados. */
  itemName?: string;
  allergens?: number[];
  productId?: string;
  sourceLotId?: string;
  sourcePurchaseLineId?: string;
  lotNumber?: string;
  preparedAt?: string;
  manufacturerExpiryDate?: string;
  useByDate?: string;
  freeze?: boolean;
  frozenAt?: string;
  storageCondition?: StorageCondition;
  storageTempMin?: number;
  storageTempMax?: number;
  shelfLifeDays?: number;
  shelfLifeFrozenDays?: number;
  quantity?: number;
  quantityUnit?: string;
  portions?: number;
  notes?: string;
  /** Responsable real de la elaboración/manipulación (ver ResponsibleField). */
  responsibleUserId?: string;
  responsibleName?: string;
  ingredientLots?: Array<{
    productId?: string;
    productName: string;
    lotId?: string;
    lotNumber: string;
    quantityUsed?: number;
    unit?: string;
  }>;
}

/**
 * Corrección de una etiqueta el mismo día, antes de reimprimir. Solo los
 * campos que no rompen la trazabilidad; el backend recalcula el consumo
 * preferente. Enviar `null` en una fecha la borra.
 */
export interface UpdateFoodLabelInput {
  preparedAt?: string;
  manufacturerExpiryDate?: string | null;
  useByDate?: string;
  freeze?: boolean;
  frozenAt?: string;
  storageCondition?: StorageCondition;
  storageTempMin?: number;
  storageTempMax?: number;
  shelfLifeDays?: number;
  shelfLifeFrozenDays?: number;
  quantity?: number;
  quantityUnit?: string;
  portions?: number;
  notes?: string;
  responsibleUserId?: string;
  responsibleName?: string;
}

export interface ResponsibleOption {
  id: string;
  name: string;
}

export const FOOD_LABELS_KEY = ['food-labels'];

/**
 * Tras cambiar etiquetas: refresca etiquetas y el contador de raciones (sus
 * raciones suman, se retiran o se corrigen con la etiqueta).
 */
function invalidateLabels(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: FOOD_LABELS_KEY });
  qc.invalidateQueries({ queryKey: ['raciones'] });
}

export function useFoodLabels(query: FoodLabelListQuery) {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([k, v]) => {
    if (v !== undefined && v !== '') params.set(k, String(v));
  });
  const qs = params.toString();
  return useApiQuery<FoodLabelListResponse>(
    [...FOOD_LABELS_KEY, 'list', qs],
    `/v1/etiquetado/labels${qs ? `?${qs}` : ''}`,
  );
}

export function useFoodLabel(id: string | null) {
  return useApiQuery<FoodLabel>(
    [...FOOD_LABELS_KEY, 'detail', id ?? ''],
    `/v1/etiquetado/labels/${id}`,
    { enabled: Boolean(id) },
  );
}

export function useRecipePrepContext(recipeId: string | null) {
  return useApiQuery<RecipePrepContext>(
    ['etiquetado-prep-context', 'recipe', recipeId ?? ''],
    `/v1/etiquetado/prep-context?recipeId=${recipeId}`,
    { enabled: Boolean(recipeId) },
  );
}

export function useProductPrepContext(productId: string | null) {
  return useApiQuery<ProductPrepContext>(
    ['etiquetado-prep-context', 'product', productId ?? ''],
    `/v1/etiquetado/prep-context?productId=${productId}`,
    { enabled: Boolean(productId) },
  );
}

export interface LabelProductOption {
  id: string;
  name: string;
}

/**
 * Buscador de artículos para "Artículo manipulado". Usa el endpoint de
 * Etiquetado (no el listado de Artículos) para que funcione aunque el rol
 * tenga oculta la sección Artículos.
 */
export function useLabelProductOptions(search: string) {
  const term = search.trim();
  return useApiQuery<LabelProductOption[]>(
    ['etiquetado-product-options', term],
    `/v1/etiquetado/product-options?search=${encodeURIComponent(term)}`,
    { enabled: term.length > 0 },
  );
}

/** Usuarios activos del tenant para elegir "quién lo prepara" (ver etiquetas). */
export function useResponsibleOptions() {
  return useApiQuery<ResponsibleOption[]>(
    ['etiquetado-responsibles'],
    '/v1/etiquetado/responsibles',
  );
}

export function useCreateFoodLabel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateFoodLabelInput) => {
      const res = await apiClient.post<FoodLabel>('/v1/etiquetado/labels', input);
      return res.data;
    },
    onSuccess: () => invalidateLabels(qc),
  });
}

export function useUpdateFoodLabel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      input,
    }: {
      id: string;
      input: UpdateFoodLabelInput;
    }) => {
      const res = await apiClient.patch<FoodLabel>(
        `/v1/etiquetado/labels/${id}`,
        input,
      );
      return res.data;
    },
    onSuccess: () => invalidateLabels(qc),
  });
}

export function useVoidFoodLabel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason?: string }) => {
      const res = await apiClient.post<FoodLabel>(
        `/v1/etiquetado/labels/${id}/void`,
        { reason },
      );
      return res.data;
    },
    onSuccess: () => invalidateLabels(qc),
  });
}

export interface FreezeFoodLabelInput {
  /** ISO. Cuándo se congeló de verdad; por defecto, ahora. */
  frozenAt?: string;
  /** Si falta, se usan los días de congelado de la receta/artículo. */
  shelfLifeFrozenDays?: number;
}

/**
 * Congelar una etiqueta ya emitida cambia su caducidad: refresca el listado
 * y la tarjeta de Caducidades del dashboard.
 */
export function useFreezeFoodLabel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      input,
    }: {
      id: string;
      input: FreezeFoodLabelInput;
    }) => {
      const res = await apiClient.post<FoodLabel>(
        `/v1/etiquetado/labels/${id}/freeze`,
        input,
      );
      return res.data;
    },
    onSuccess: () => {
      invalidateLabels(qc);
      qc.invalidateQueries({ queryKey: ['dashboard-kpis'] });
    },
  });
}

/**
 * Retirar (consumida/desechada) cierra la alerta de caducidad: refresca el
 * listado y la tarjeta de Caducidades del dashboard.
 */
export function useRetireFoodLabels() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ids,
      disposition,
    }: {
      ids: string[];
      disposition: RetiredDisposition;
    }) => {
      const res = await apiClient.post<{ retired: number }>(
        '/v1/etiquetado/labels/retire',
        { ids, disposition },
      );
      return res.data;
    },
    onSuccess: () => {
      invalidateLabels(qc);
      qc.invalidateQueries({ queryKey: ['dashboard-kpis'] });
    },
  });
}

export function useUnretireFoodLabel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await apiClient.post<FoodLabel>(
        `/v1/etiquetado/labels/${id}/unretire`,
      );
      return res.data;
    },
    onSuccess: () => {
      invalidateLabels(qc);
      qc.invalidateQueries({ queryKey: ['dashboard-kpis'] });
    },
  });
}

/** `thermal:<profileId>` (perfil del tenant) o `a4-70x37` / `a4-63x38` (built-in). */
export type LabelPdfFormat = string;

export interface ThermalProfile {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
  /** DPI de la impresora térmica (Zebra ZD220D = 203). Determina el tamaño en dots del ZPL. */
  dpi: number;
}

export interface EtiquetadoConfig {
  thermalProfiles: ThermalProfile[];
  a4Presets: Array<{ id: string; name: string }>;
  /** 'thermal:<perfilId>' o preset A4. Null = sin preferencia guardada. */
  defaultFormat: string | null;
  /** Días de antelación para marcar una etiqueta como "próxima a caducar". */
  expiryWarningDays: number;
}

export function useEtiquetadoConfig() {
  return useApiQuery<EtiquetadoConfig>(
    ['etiquetado-config'],
    '/v1/etiquetado/config',
  );
}

export function useUpdateEtiquetadoConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      thermalProfiles?: ThermalProfile[];
      defaultFormat?: string;
      expiryWarningDays?: number;
    }) => {
      const res = await apiClient.put<EtiquetadoConfig>(
        '/v1/etiquetado/config',
        payload,
      );
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['etiquetado-config'] }),
  });
}

/**
 * Cambia solo el formato con el que se imprime. Lo usa cocina (rol Usuario) al
 * cambiar de rollo; las medidas de los rollos siguen en useUpdateEtiquetadoConfig.
 */
export function useSetDefaultLabelFormat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (defaultFormat: string) => {
      const res = await apiClient.put<EtiquetadoConfig>(
        '/v1/etiquetado/config/default-format',
        { defaultFormat },
      );
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['etiquetado-config'] }),
  });
}

/** Opciones de formato para los selectores de impresión (perfiles + A4). */
export function labelFormatOptions(
  config: EtiquetadoConfig | undefined,
): Array<{ value: string; label: string }> {
  if (!config) return [];
  return [
    ...config.thermalProfiles.map((p) => ({
      value: `thermal:${p.id}`,
      label: `${p.name} (${p.widthMm}×${p.heightMm} mm)`,
    })),
    ...config.a4Presets.map((a) => ({ value: a.id, label: a.name })),
  ];
}

/**
 * Formato con el que se imprime por defecto: el guardado en Configuración →
 * Etiquetas o, si no hay (o quedó huérfano al borrar un perfil), el primero
 * disponible.
 */
export function effectiveLabelFormat(
  config: EtiquetadoConfig | undefined,
): string {
  if (!config) return '';
  const options = labelFormatOptions(config);
  return config.defaultFormat &&
    options.some((o) => o.value === config.defaultFormat)
    ? config.defaultFormat
    : (options[0]?.value ?? '');
}

/**
 * Abre el PDF de una etiqueta en una pestaña nueva. La pestaña se abre
 * SÍNCRONAMENTE dentro del gesto del usuario (iOS Safari bloquea window.open
 * tras un await, de forma silenciosa) y navega al blob cuando llega.
 */
export async function openLabelPdf(
  labelId: string,
  format: LabelPdfFormat,
  copies: number,
  opts: { reprint?: boolean; onError?: (msg: string) => void } = {},
): Promise<void> {
  const win = window.open('', '_blank');
  if (!win) {
    opts.onError?.(
      'El navegador bloqueó la ventana emergente. Permite popups e inténtalo de nuevo.',
    );
    return;
  }
  win.document.write(
    '<!doctype html><html><head><title>Generando etiqueta…</title></head>'
      + '<body style="font-family:system-ui,sans-serif;display:flex;align-items:center;'
      + 'justify-content:center;height:100vh;margin:0;color:#666">Generando etiqueta…</body></html>',
  );
  try {
    const res = await apiClient.get(`/v1/etiquetado/labels/${labelId}/pdf`, {
      params: { format, copies, ...(opts.reprint ? { reprint: 1 } : {}) },
      responseType: 'blob',
    });
    const url = URL.createObjectURL(
      new Blob([res.data], { type: 'application/pdf' }),
    );
    win.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch {
    win.close();
    opts.onError?.('No se pudo generar la etiqueta');
  }
}

const ZEBRA_DEVICE_UID_KEY = 'zebra_printer_uid';

/** Impresora Zebra preferida (recordada en este navegador; ver Ajustes → Etiquetas). */
export function getPreferredZebraDeviceUid(): string | null {
  try {
    return localStorage.getItem(ZEBRA_DEVICE_UID_KEY);
  } catch {
    return null;
  }
}

export function setPreferredZebraDeviceUid(uid: string | null): void {
  try {
    if (uid) {
      localStorage.setItem(ZEBRA_DEVICE_UID_KEY, uid);
    } else {
      localStorage.removeItem(ZEBRA_DEVICE_UID_KEY);
    }
  } catch {
    // Almacenamiento no disponible (Safari privado, etc.) — no es crítico.
  }
}

/** Margen para que una Zebra recién encendida aparezca por USB en Browser Print. */
const ZEBRA_POWER_UP_WAIT_MS = 8000;
const ZEBRA_POWER_UP_RETRY_MS = 1500;

const SAVED_ZEBRA_NOT_CONNECTED =
  'La impresora de etiquetas está apagada o todavía arrancando. Enciéndela, espera a la luz verde fija y vuelve a imprimir. Si has cambiado de impresora, guárdala en Configuración → Etiquetas.';

/**
 * Impresora a la que van las etiquetas.
 *
 * Con una impresora guardada en Ajustes solo se imprime en esa: se espera unos
 * segundos a que aparezca (la encienden justo para imprimir) y, si no, se avisa.
 * No se desvía a otro dispositivo porque, con la Zebra apagada, Browser Print
 * sigue listando la cola del driver de Windows como única impresora y la
 * etiqueta acababa ahí sin que nadie se enterase.
 *
 * Sin impresora guardada: la única que vea Browser Print o, si no, su
 * predeterminada.
 */
async function resolveZebraDevice(): Promise<ZebraDevice> {
  const preferredUid = getPreferredZebraDeviceUid();
  if (preferredUid) {
    const deadline = Date.now() + ZEBRA_POWER_UP_WAIT_MS;
    for (;;) {
      // Si Browser Print no contesta, el error (con cómo arreglarlo) sube tal cual.
      const devices = await listZebraPrinters();
      const match = devices.find((d) => d.uid === preferredUid);
      if (match) return match;
      if (Date.now() >= deadline) throw new Error(SAVED_ZEBRA_NOT_CONNECTED);
      await new Promise((resolve) => setTimeout(resolve, ZEBRA_POWER_UP_RETRY_MS));
    }
  }
  let devices: ZebraDevice[] = [];
  try {
    devices = await listZebraPrinters();
  } catch {
    // Si no se puede listar, se intenta igualmente con la impresora por defecto.
  }
  if (devices.length === 1) return devices[0];
  return getDefaultZebraPrinter();
}

/**
 * Manda la etiqueta térmica directa a la Zebra: ZPL crudo por USB vía Zebra
 * Browser Print (sin pasar por PDF/driver). No abre ventana — no hay nada
 * que "ver", solo confirmar con una notificación.
 */
export async function printLabelZpl(
  labelId: string,
  format: LabelPdfFormat,
  copies: number,
  opts: {
    reprint?: boolean;
    onError?: (msg: string) => void;
    onSuccess?: () => void;
    /** La impresora aún se está preparando: la etiqueta saldrá cuando esté lista. */
    onWaiting?: () => void;
  } = {},
): Promise<void> {
  const trace = new PrintTrace();
  try {
    const res = await apiClient.get<string>(
      `/v1/etiquetado/labels/${labelId}/zpl`,
      {
        params: { format, copies, ...(opts.reprint ? { reprint: 1 } : {}) },
        responseType: 'text',
      },
    );
    const expectedLengthDots = zplLabelLengthDots(res.data);
    trace.add('zpl', { expectedLengthDots, reprint: !!opts.reprint });
    const device = await waitForReadyZebra(resolveZebraDevice, {
      expectedLengthDots,
      onWaiting: () => {
        trace.add('waiting');
        opts.onWaiting?.();
      },
      trace,
    });
    await device.send(res.data);
    trace.add('sent');
    opts.onSuccess?.();
    // Sin await: la pantalla sigue a lo suyo y, si la impresora se para al
    // imprimir (etiquetas en blanco), se avisa unos segundos después.
    void checkAfterPrint(device, trace).then((problem) => {
      if (problem) {
        trace.add('after-problem', { message: problem });
        savePrintLog(trace, { labelId, format, copies, outcome: 'ERROR', errorMessage: problem });
        opts.onError?.(problem);
      } else {
        savePrintLog(trace, { labelId, format, copies, outcome: 'OK' });
      }
    });
  } catch (e: unknown) {
    trace.add('error', { message: traceErrorMessage(e) });
    savePrintLog(trace, {
      labelId,
      format,
      copies,
      outcome: 'ERROR',
      errorMessage: traceErrorMessage(e),
    });
    opts.onError?.(
      e instanceof Error ? e.message : 'No se pudo imprimir la etiqueta',
    );
  }
}

/**
 * Guarda el intento en el registro de impresiones. Nunca bloquea ni hace
 * fallar la impresión: si no se puede guardar, se pierde ese registro.
 */
function savePrintLog(
  trace: PrintTrace,
  info: {
    labelId: string;
    format: string;
    copies: number;
    outcome: 'OK' | 'ERROR';
    errorMessage?: string;
  },
): void {
  apiClient
    .post('/v1/etiquetado/print-logs', {
      foodLabelId: info.labelId,
      format: info.format,
      copies: Math.max(1, Math.round(info.copies) || 1),
      outcome: info.outcome,
      ...(info.errorMessage ? { errorMessage: info.errorMessage } : {}),
      calibrated: trace.calibrated,
      durationMs: trace.elapsedMs(),
      ...(trace.deviceUid ? { deviceUid: trace.deviceUid.slice(0, 120) } : {}),
      steps: trace.steps,
    })
    .catch(() => undefined);
}

/**
 * Imprime con el formato configurado: PDF en pestaña nueva para hojas A4, ZPL
 * directo a la Zebra (Browser Print) para perfiles térmicos.
 */
export async function printLabel(
  labelId: string,
  format: LabelPdfFormat,
  copies: number,
  opts: {
    reprint?: boolean;
    onError?: (msg: string) => void;
    onSuccess?: () => void;
    onWaiting?: () => void;
  } = {},
): Promise<void> {
  if (format.startsWith('thermal:')) {
    return printLabelZpl(labelId, format, copies, opts);
  }
  await openLabelPdf(labelId, format, copies, opts);
  opts.onSuccess?.();
}
