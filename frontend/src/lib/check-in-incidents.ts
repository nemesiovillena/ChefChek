import { formatDay, formatTime, formatTimeIn, PUNCH_LABELS } from './check-in-punch';
import type { TeamIncident, TeamIncidentCounts, UnpublishedWeek } from './check-in-types';

/** 25 -> "25 min"; 120 -> "2 h"; 95 -> "1 h 35 min". */
function duration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''}`;
}

/** Qué ha pasado, en una frase y sin afirmar lo que no se sabe. */
export function describeIncident(incident: TeamIncident): string {
  const { plannedStart, plannedEnd } = incident;
  switch (incident.type) {
    case 'SIN_ENTRADA':
      return `No ha fichado la entrada · turno ${plannedStart}–${plannedEnd}`;
    case 'RETRASO':
      return `Entró ${duration(incident.lateMinutes ?? 0)} tarde · turno ${plannedStart}–${plannedEnd}`;
    case 'SALIDA_PENDIENTE':
      if (!incident.ongoing) return plannedEnd ? `Falta la salida · su turno acababa a las ${plannedEnd}` : 'Falta la salida';
      return plannedEnd
        ? `Sigue con la jornada abierta · su turno acababa a las ${plannedEnd}`
        : `Jornada abierta desde hace más de 14 h · aviso desde las ${formatTime(incident.since)}`;
    case 'DESCANSO_SIN_FICHAR':
      return `No fichó el descanso del turno partido · el primer tramo acababa a las ${plannedEnd}`;
    case 'TRAMO_LARGO':
      return `${duration(incident.durationMinutes ?? 0)} seguidas sin fichar salida: revisa la hora`;
    case 'SECUENCIA':
      return 'Hay fichajes que no encajan';
  }
}

/** Qué falta por publicar de una semana. */
export function describeUnpublishedWeek(week: UnpublishedWeek): string {
  if (week.draftShifts === 0) return 'No hay turnos publicados';
  const drafts = week.draftShifts === 1 ? '1 turno en borrador' : `${week.draftShifts} turnos en borrador`;
  return week.publishedShifts === 0 ? `Sin publicar · ${drafts}` : `Publicada en parte · ${drafts}`;
}

/** "2 sin entrada · 1 sin salida · 3 por aprobar", o que no hay nada pendiente. */
export function summarizeIncidents(counts: TeamIncidentCounts): string {
  const parts = [
    counts.missingEntry > 0 && `${counts.missingEntry} sin entrada`,
    counts.missingExit > 0 && `${counts.missingExit} sin salida`,
    counts.other > 0 && `${counts.other} por revisar`,
    counts.toApprove > 0 && `${counts.toApprove} por aprobar`,
    counts.unpublishedWeeks > 0 &&
      (counts.unpublishedWeeks === 1 ? 'turnos sin publicar' : `${counts.unpublishedWeeks} semanas sin publicar`),
    counts.late > 0 && `${counts.late} con retraso`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'Sin incidencias';
}

/**
 * Lo fichado, para decidir sin abrir la jornada:
 * "Entrada 11:27 · Salida vie, 28 nov 02:48". Lo de otro día lleva la fecha.
 */
export function describeIncidentPunches(incident: TeamIncident): string {
  if (incident.punches.length === 0) return 'Sin fichajes';
  return incident.punches
    .map(({ type, occurredAt }) => {
      const date = new Date(occurredAt).toLocaleDateString('en-CA', { timeZone: incident.timezone });
      const day = date === incident.date ? '' : `${formatDay(date)} `;
      return `${PUNCH_LABELS[type]} ${day}${formatTimeIn(occurredAt, incident.timezone)}`;
    })
    .join(' · ');
}
