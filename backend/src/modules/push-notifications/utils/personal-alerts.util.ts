import type { TeamIncidentsService } from "../../turnos/services/team-incidents.service";
import { localInstant } from "../../turnos/services/attendance-incidents.util";
import { addDays } from "../../turnos/services/shift-time.util";
import { formatDate, parseDate } from "../../turnos/services/absence-days.util";

export const PUSH_CATEGORIES = [
  "entry",
  "exit",
  "approvals",
  "schedule",
] as const;
export type PushCategory = (typeof PUSH_CATEGORIES)[number];

export type TeamOverview = Awaited<
  ReturnType<TeamIncidentsService["getOverview"]>
>;

/** Algo de lo que avisar una sola vez. */
export interface PersonalAlert {
  /** Clave estable: el mismo hecho tiene siempre la misma. */
  key: string;
  category: PushCategory;
  /** Desde cuándo ocurre. Los hechos viejos no se avisan. */
  since: Date;
  text: string;
  /** Ruta interna que se abre al tocar el aviso. */
  url: string;
}

export interface PushMessage {
  title: string;
  body: string;
  url: string;
}

const INCIDENTS_URL = "/dashboard/check-in";
/** Líneas que se ven en un aviso agrupado. */
const MAX_LINES = 3;

/** Recordatorios de publicar la semana siguiente: días antes del lunes y hora local. */
const SCHEDULE_REMINDERS = [
  { id: "SABADO", daysBefore: 2, minutes: 12 * 60 },
  { id: "DOMINGO", daysBefore: 1, minutes: 18 * 60 },
];

/**
 * Hechos avisables de lo que hay ahora mismo en la lista de incidencias. El
 * texto nunca lleva motivos, documentos ni ubicación: se ve con el móvil
 * bloqueado. El retraso no avisa, porque ya avisó la entrada que faltaba.
 */
export function buildPersonalAlerts(
  overview: TeamOverview,
  now: Date,
): PersonalAlert[] {
  const alerts: PersonalAlert[] = [];
  for (const incident of overview.current) {
    if (incident.pendingCorrection) {
      continue;
    }
    const key = `${incident.employeeId}:${incident.key}`;
    if (incident.type === "SIN_ENTRADA") {
      alerts.push({
        key,
        category: "entry",
        since: incident.since,
        text: `${incident.employeeName} no ha fichado la entrada (turno ${incident.plannedStart}–${incident.plannedEnd})`,
        url: INCIDENTS_URL,
      });
    } else if (incident.type === "SALIDA_PENDIENTE") {
      alerts.push({
        key,
        category: "exit",
        since: incident.since,
        text: incident.plannedEnd
          ? `${incident.employeeName} sigue con la jornada abierta (su turno acababa a las ${incident.plannedEnd})`
          : `${incident.employeeName} lleva más de 14 h con la jornada abierta`,
        url: INCIDENTS_URL,
      });
    }
  }
  for (const request of overview.requests) {
    alerts.push({
      key: `SOLICITUD:${request.id}`,
      category: "approvals",
      since: request.createdAt,
      text: `${request.employeeName} ha pedido corregir un fichaje`,
      url: INCIDENTS_URL,
    });
  }
  for (const punch of overview.reviewPunches) {
    alerts.push({
      key: `REVISAR:${punch.id}`,
      category: "approvals",
      since: punch.receivedAt,
      text: `Hay un fichaje de ${punch.employeeName} por revisar`,
      url: INCIDENTS_URL,
    });
  }
  for (const week of overview.unpublishedWeeks) {
    if (week.isCurrentWeek) {
      continue;
    }
    for (const reminder of SCHEDULE_REMINDERS) {
      const since = localInstant(
        formatDate(addDays(parseDate(week.weekStart), -reminder.daysBefore)),
        reminder.minutes,
        week.timezone,
      );
      if (since <= now) {
        alerts.push({
          key: `TURNOS:${week.locationId}:${week.weekStart}:${reminder.id}`,
          category: "schedule",
          since,
          text: `Turnos de la semana que viene sin publicar · ${week.locationName}`,
          url: `/dashboard/turnos/planificador?${new URLSearchParams({
            dia: week.weekStart,
            centro: week.locationId,
          })}`,
        });
      }
    }
  }
  return alerts;
}

/** Un solo aviso para todo lo nuevo. */
export function composeMessage(alerts: PersonalAlert[]): PushMessage {
  const urls = new Set(alerts.map((alert) => alert.url));
  const lines = alerts.slice(0, MAX_LINES).map((alert) => alert.text);
  if (alerts.length > MAX_LINES) {
    lines.push(`y ${alerts.length - MAX_LINES} más`);
  }
  return {
    title:
      alerts.length === 1
        ? "Aviso de personal"
        : `${alerts.length} avisos de personal`,
    body: lines.join("\n"),
    url: urls.size === 1 ? alerts[0].url : INCIDENTS_URL,
  };
}
