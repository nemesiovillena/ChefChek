/** Tipos del módulo Check-In (control horario). Ver docs/pdr-modulo-check-in.md. */

export interface Employee {
  id: string;
  userId: string | null;
  firstName: string;
  lastName: string;
  nationalId: string | null;
  socialSecurityNumber: string | null;
  jobTitle: string | null;
  section: string | null;
  contractType: string | null;
  /** Null = horas sin pactar todavía. */
  weeklyHours: number | null;
  hourlyCost: number | null;
  defaultLocationId: string | null;
  locationIds: string[];
  hireDate: string | null;
  terminationDate: string | null;
  isActive: boolean;
  /** Tiene PIN de kiosco asignado (el PIN en sí nunca sale del servidor). */
  hasPin: boolean;
  /** Con cuenta de Equipo ficha con esa contraseña, no con PIN. */
  usesAccountPassword?: boolean;
  pinLocked: boolean;
  /** Puede fichar desde su propia cuenta; si no, solo en el kiosco. */
  allowPersonalPunch: boolean;
  /** Ficha (kiosco y su cuenta). Desmarcado: no sale en el kiosco ni puede fichar. */
  punchEnabled: boolean;
  user: { id: string; name: string; email: string; role?: string } | null;
}

export interface EmployeeInput {
  firstName: string;
  lastName: string;
  nationalId?: string;
  socialSecurityNumber?: string;
  jobTitle?: string;
  section?: string;
  contractType?: string;
  weeklyHours?: number | null;
  hourlyCost?: number | null;
  userId?: string | null;
  defaultLocationId?: string | null;
  locationIds?: string[];
  hireDate?: string | null;
  terminationDate?: string | null;
  isActive?: boolean;
  allowPersonalPunch?: boolean;
  punchEnabled?: boolean;
}

export interface LinkableUser {
  id: string;
  name: string;
  email: string;
  /** Puesto que tiene asignado en SICTED, si lo hay. */
  suggestedJobTitle: string | null;
}

export type VacationDayType = 'NATURAL' | 'WORKING';

/** Parámetros de convenio, editables tras elegir plantilla. */
export interface AgreementParams {
  annualHours: number;
  weeklyHours: number;
  maxDailyHours: number;
  minRestBetweenShiftsHours: number;
  weeklyRestDays: number;
  nightStart: string;
  nightEnd: string;
  vacationDays: number;
  vacationDayType: VacationDayType;
  overtimeYearlyCap: number;
}

/**
 * Propuesta leída del convenio por la IA. Solo trae los campos que el
 * convenio fija, cada uno con dónde aparece (artículo/página).
 */
export interface AgreementExtraction {
  agreementName: string | null;
  fields: { [K in keyof AgreementParams]?: { value: AgreementParams[K]; source: string | null } };
}

export interface CheckInSettings extends AgreementParams {
  agreementKey: string;
  breaksCountAsWork: boolean;
  autoCloseAfterHours: number;
  pinLength: number;
  /** Sin pausas nadie puede empezar una, en ninguna pantalla. */
  allowBreaks: boolean;
  showRecentPunches: boolean;
  showMonthPicker: boolean;
  showOwnAdjustments: boolean;
  showAddMissingDay: boolean;
  /** Minutos de margen antes de dar un turno por retraso, salida anticipada o exceso. */
  scheduleToleranceMinutes: number;
  /** Minutos tras el fin del turno publicado para avisar de que falta la salida. */
  exitAlertMinutes: number;
  updatedAt: string;
}

/** Bloques que ve el empleado; quien gestiona el módulo recibe todo a true. */
export type CheckInDisplay = Pick<
  CheckInSettings,
  'showRecentPunches' | 'showMonthPicker' | 'showOwnAdjustments' | 'showAddMissingDay'
>;

export interface AgreementPreset {
  key: string;
  name: string;
  note: string;
  needsReview: boolean;
  params: AgreementParams;
}

export interface CheckInSettingsResponse {
  settings: CheckInSettings;
  presets: AgreementPreset[];
}

export type GeofenceMode = 'OFF' | 'WARN' | 'BLOCK';

export interface WorkCenter {
  id: string;
  name: string;
  address: string | null;
  isDefault: boolean;
  isActive: boolean;
  latitude: number | null;
  longitude: number | null;
  geofenceRadiusM: number;
  geofenceMode: GeofenceMode;
  timezone: string;
}

export interface WorkCenterGeofenceInput {
  latitude?: number | null;
  longitude?: number | null;
  geofenceRadiusM?: number;
  geofenceMode?: GeofenceMode;
  timezone?: string;
}

export type LegalTextKind = 'REGISTRO_JORNADA_INFO' | 'GEOLOCALIZACION' | 'PROTOCOLO_REGISTRO';

export interface LegalTextVersion {
  id: string;
  kind: LegalTextKind;
  version: number;
  content: string;
  validatedByName: string | null;
  validatedAt: string | null;
  createdAt: string;
}

export interface LegalTextState {
  kind: LegalTextKind;
  title: string;
  description: string;
  /** Última versión; puede ser un borrador sin validar. */
  latest: LegalTextVersion;
  /** Versión vigente (la última validada) o null si nunca se validó. */
  current: LegalTextVersion | null;
  hasPendingChanges: boolean;
}

export interface CheckInReadiness {
  ready: boolean;
  missing: LegalTextKind[];
}

// ─────────────────────────────────────────────────────────────── Fichaje

export type PunchType = 'IN' | 'OUT' | 'BREAK_START' | 'BREAK_END';
export type WorkStatus = 'OUT' | 'IN' | 'ON_BREAK';
export type PunchGeofenceStatus = 'INSIDE' | 'OUTSIDE' | 'UNAVAILABLE' | 'OFF';

export interface PunchView {
  id: string;
  type: PunchType;
  occurredAt: string;
  source: 'PERSONAL' | 'KIOSK';
  locationName: string | null;
  geofenceStatus: PunchGeofenceStatus;
  distanceM: number | null;
  needsReview?: boolean;
  /** Guardado en el dispositivo, aún sin enviar al servidor. */
  pending?: boolean;
}

/** Fichaje marcado para que gerencia lo revise. */
export interface ReviewPunch extends PunchView {
  employeeId: string;
  employeeName: string;
  /** Códigos separados por coma: PIN, SECUENCIA, FUERA_DE_ZONA, RELOJ, TARDIO. */
  reviewReason: string | null;
  wasOffline: boolean;
  receivedAt: string;
}

export interface LegalTextForEmployee {
  id: string;
  kind: LegalTextKind;
  title: string;
  version: number;
  content: string;
}

/** Estado de la cuenta personal. `employee` es null si la cuenta no tiene ficha. */
export interface OwnCheckInState {
  readiness: CheckInReadiness;
  isSharedAccount: boolean;
  employee: { id: string; name: string; isActive: boolean } | null;
  /** false si gerencia no le deja fichar desde su cuenta (solo en el kiosco). Falta en copias viejas. */
  canPunch?: boolean;
  status: WorkStatus | null;
  since?: string | null;
  /** Jornada abierta desde hace 14 h o más: probable salida olvidada. Falta en copias viejas. */
  missingExit?: boolean;
  allowedTypes: PunchType[];
  /** Opcionales: una copia guardada sin red anterior a estos ajustes no los trae. */
  allowBreaks?: boolean;
  display?: CheckInDisplay;
  recentPunches: PunchView[];
  pendingLegalTexts: LegalTextForEmployee[];
  /** true si se está mostrando la última copia guardada porque no hay red. */
  offline?: boolean;
}

export interface PunchInput {
  id: string;
  type: PunchType;
  employeeId?: string;
  pin?: string;
  locationId?: string;
  latitude?: number;
  longitude?: number;
  accuracyM?: number;
  deviceTime?: string;
}

export interface KioskEmployee {
  id: string;
  name: string;
  /** Puede identificarse en el kiosco (tiene cuenta de Equipo o PIN). */
  hasPin: boolean;
  /** Con qué se identifica: contraseña de su cuenta de Equipo o PIN de la ficha. */
  credentialType?: 'PASSWORD' | 'PIN';
  status: WorkStatus;
  /** Probable salida olvidada: hay que elegir entre entrar y salir. Falta en copias viejas. */
  missingExit?: boolean;
  allowedTypes: PunchType[];
}

export interface KioskState {
  readiness: CheckInReadiness;
  pinLength: number;
  allowBreaks?: boolean;
  /** Clave pública para cifrar el PIN de los fichajes sin conexión. */
  pinPublicKey: string;
  centers: { id: string; name: string; isDefault: boolean }[];
  center: { id: string; name: string } | null;
  employees: KioskEmployee[];
  legalTexts: LegalTextForEmployee[];
  offline?: boolean;
}

export interface PresenceEntry {
  id: string;
  userId: string | null;
  name: string;
  jobTitle: string | null;
  section: string | null;
  hasPin: boolean;
  status: WorkStatus;
  since: string | null;
  /** Jornada abierta desde hace 14 h o más: probable salida olvidada. */
  missingExit: boolean;
  lastPunch: PunchView | null;
}

// ──────────────────────────────────────────── Jornadas, correcciones y hojas

export type WorkdayIncidence = 'SIN_SALIDA' | 'SECUENCIA';

export interface WorkdayPunch {
  id: string;
  type: PunchType;
  occurredAt: string;
  /** Fichaje real o añadido por una corrección aprobada. */
  origin: 'PUNCH' | 'ADJUSTMENT';
  /** Anulado por una corrección: se muestra, pero no cuenta. */
  voided: boolean;
  needsReview: boolean;
  wasOffline: boolean;
  locationName: string | null;
  geofenceStatus: PunchGeofenceStatus | null;
}

export interface Workday {
  /** AAAA-MM-DD en la zona horaria del centro. */
  date: string;
  segments: { start: string; end: string; kind: 'WORK' | 'BREAK' }[];
  workedMinutes: number;
  breakMinutes: number;
  incidences: WorkdayIncidence[];
  /** Jornada en curso (entrada reciente sin salida). */
  open: boolean;
  punches: WorkdayPunch[];
}

export interface MonthTotals {
  workedMinutes: number;
  breakMinutes: number;
  /** Null cuando la persona no tiene horas pactadas. */
  expectedMinutes: number | null;
  /** Saldo de las semanas que terminan en el mes: negativo si faltaron horas. */
  overtimeMinutes: number | null;
  daysWorked: number;
  incidenceCount: number;
  /** Días de ausencia aprobada; media jornada cuenta 0,5. */
  absenceDays: number;
}

/** Una semana de lunes a domingo comparada con las horas pactadas. */
export interface WeekBalance {
  from: string;
  to: string;
  workedMinutes: number;
  /** Null cuando la persona no tiene horas pactadas. */
  expectedMinutes: number | null;
  balanceMinutes: number | null;
}

/** Día cubierto por una ausencia aprobada (vacaciones, baja, permiso…). */
export interface WorkdayAbsence {
  date: string;
  absenceId: string;
  typeName: string;
  color: string;
  isPaid: boolean;
  halfDay: boolean;
}

/** Día reciente con una jornada sin cerrar o con fichajes que no encajan. */
export interface UnclosedDay {
  date: string;
  incidences: WorkdayIncidence[];
  /** Ya hay una solicitud de corrección sin resolver para ese día. */
  pendingCorrection: boolean;
}

export interface TeamUnclosedDay extends UnclosedDay {
  employeeId: string;
  employeeName: string;
}

export interface ApprovedTimesheet extends Omit<MonthTotals, 'absenceDays'> {
  id: string;
  version: number;
  reopenReason: string | null;
  approvedByName: string;
  approvedAt: string;
}

/** Mes de una persona: jornadas, totales al día, hoja aprobada y conformidad. */
export interface MonthState {
  year: number;
  month: number;
  employee: { id: string; name: string; weeklyHours: number | null };
  timezone: string;
  days: Workday[];
  absences: WorkdayAbsence[];
  /** Semanas ya terminadas cuyo domingo cae en el mes. */
  weeks: WeekBalance[];
  totals: MonthTotals;
  pendingAdjustments: number;
  approved: ApprovedTimesheet | null;
  acknowledgedAt: string | null;
  /** Los totales actuales ya no coinciden con la hoja aprobada. */
  changedSinceApproval: boolean;
}

export interface TimesheetRow {
  employeeId: string;
  employeeName: string;
  isActive: boolean;
  totals: MonthTotals;
  pendingAdjustments: number;
  approved: ApprovedTimesheet | null;
  acknowledgedAt: string | null;
  changedSinceApproval: boolean;
}

export type AdjustmentKind = 'ADD' | 'VOID' | 'REPLACE' | 'CONFIRM';

export interface Adjustment {
  id: string;
  employeeId: string;
  employeeName: string;
  kind: AdjustmentKind;
  targetPunchId: string | null;
  type: PunchType | null;
  occurredAt: string | null;
  reason: string;
  requestedByName: string;
  createdAt: string;
  /** null = pendiente de decisión. */
  decision: {
    status: 'APPROVED' | 'REJECTED';
    note: string | null;
    decidedByName: string;
    decidedAt: string;
  } | null;
}

export interface AdjustmentInput {
  kind: AdjustmentKind;
  employeeId?: string;
  targetPunchId?: string;
  type?: PunchType;
  occurredAt?: string;
  reason: string;
}

// ───────────────────────────────────────────────── Informes e inspección

export type ReportFormat = 'pdf' | 'xlsx' | 'csv';

export interface IntegrityResult {
  ok: boolean;
  checked: number;
  brokenAtSeq: number | null;
  lastHash: string | null;
  checkedAt: string;
}

export interface InspectionLink {
  id: string;
  label: string | null;
  fromYear: number;
  fromMonth: number;
  toYear: number;
  toMonth: number;
  expiresAt: string;
  createdByName: string;
  createdAt: string;
  revokedAt: string | null;
  accessCount: number;
  lastAccessAt: string | null;
  active: boolean;
  /** Solo viene en la respuesta de creación: no se puede recuperar después. */
  token?: string;
}

export interface InspectionLinkInput {
  label?: string;
  fromYear: number;
  fromMonth: number;
  toYear: number;
  toMonth: number;
  validDays: number;
}

/** Lo que ve quien abre un enlace de inspección. */
export interface InspectionSummary {
  company: { name: string; taxId: string | null };
  months: { year: number; month: number }[];
  expiresAt: string;
}

export type TeamIncidentType =
  | 'SIN_ENTRADA'
  | 'RETRASO'
  | 'SALIDA_PENDIENTE'
  | 'DESCANSO_SIN_FICHAR'
  | 'TRAMO_LARGO'
  | 'SECUENCIA';

/** Incidencia de fichaje de una persona. Solo la ve gerencia. */
export interface TeamIncident {
  key: string;
  type: TeamIncidentType;
  employeeId: string;
  employeeName: string;
  date: string;
  since: string;
  /** Tramo del turno ("HH:MM") y su centro; null si no hay turno publicado. */
  plannedStart: string | null;
  plannedEnd: string | null;
  locationId: string | null;
  lateMinutes: number | null;
  durationMinutes: number | null;
  ongoing: boolean;
  pendingCorrection: boolean;
  /** Fichajes implicados, en orden; vacío si no fichó nada. */
  punches: { type: PunchType; occurredAt: string }[];
  /** Zona horaria del centro de la persona. */
  timezone: string;
}

/** Semana de un centro sin turnos publicados o con borradores por publicar. */
export interface UnpublishedWeek {
  locationId: string;
  locationName: string;
  weekStart: string;
  isCurrentWeek: boolean;
  publishedShifts: number;
  draftShifts: number;
}

export interface TeamIncidentCounts {
  missingEntry: number;
  missingExit: number;
  other: number;
  toApprove: number;
  unpublishedWeeks: number;
  /** Informan, pero no suman en el total. */
  late: number;
  total: number;
}

export interface TeamIncidents {
  current: TeamIncident[];
  toFix: TeamIncident[];
  requests: Adjustment[];
  reviewPunches: ReviewPunch[];
  unpublishedWeeks: UnpublishedWeek[];
  counts: TeamIncidentCounts;
}
