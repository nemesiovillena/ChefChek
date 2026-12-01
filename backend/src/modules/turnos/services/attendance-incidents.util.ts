import { PunchType } from "@prisma/client";
import {
  EffectivePunch,
  calculateWorkdays,
  localDate,
} from "../../check-in/services/workday-calculator";
import { localMinutesFrom, minutesToClock } from "./plan-vs-actual.util";
import { shiftInterval } from "./shift-time.util";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** Minutos desde el inicio de un tramo hasta avisar de que falta la entrada. */
export const ENTRY_ALERT_MINUTES = 15;
/** Sin turno que diga otra cosa, una jornada más larga es sospechosa. */
export const LONG_SESSION_HOURS = 14;
/** Con cuánta antelación puede ficharse la entrada de un tramo. */
const EARLY_ENTRY_MS = 3 * HOUR_MS;
/** Coincidencia mínima entre lo fichado y un tramo para darlo por trabajado. */
const MIN_OVERLAP_MS = 30 * MINUTE_MS;
/** Una salida tan cerca del siguiente turno es, en realidad, su llegada. */
const NEXT_SHIFT_ARRIVAL_MS = HOUR_MS;
/** Una salida pendiente desde hace más ya no es de alguien que sigue trabajando. */
const ONGOING_EXIT_MS = 6 * HOUR_MS;

/**
 * SIN_ENTRADA: el tramo ha empezado y no hay nada fichado que lo cubra.
 * RETRASO: se fichó la entrada, pero tarde.
 * SALIDA_PENDIENTE: hay una entrada sin salida pasado el plazo. No afirma que
 *   sea un olvido: la persona puede seguir trabajando.
 * DESCANSO_SIN_FICHAR: una sola jornada seguida cubre el hueco de un turno partido.
 * TRAMO_LARGO: hay salida, pero la duración o la hora no son creíbles.
 * SECUENCIA: un fichaje que no encaja con los demás.
 */
export type AttendanceIncidentType =
  | "SIN_ENTRADA"
  | "RETRASO"
  | "SALIDA_PENDIENTE"
  | "DESCANSO_SIN_FICHAR"
  | "TRAMO_LARGO"
  | "SECUENCIA";

export interface AttendanceIncident {
  /** Identifica el hecho: no cambia entre cálculos. Entrada que falta y retraso comparten clave. */
  key: string;
  type: AttendanceIncidentType;
  /** Día de la jornada afectada (AAAA-MM-DD). */
  date: string;
  /** Momento desde el que es una incidencia. */
  since: Date;
  /** Tramo del turno ("HH:MM"); null si no hay turno publicado. */
  plannedStart: string | null;
  plannedEnd: string | null;
  /** Centro del turno. */
  locationId: string | null;
  /** Solo en RETRASO. */
  lateMinutes: number | null;
  /** Solo en TRAMO_LARGO. */
  durationMinutes: number | null;
  /** Está pasando ahora: aún se arregla fichando. Si no, hay que corregirla. */
  ongoing: boolean;
  /** Fichajes implicados, para relacionarlos con las correcciones pedidas. */
  punchIds: string[];
}

export interface AttendanceShift {
  /** Día en que empieza (AAAA-MM-DD). */
  date: string;
  startTime: string;
  endTime: string;
  locationId?: string;
}

export interface AttendanceInput {
  timezone: string;
  /** Primer día que se informa (AAAA-MM-DD). */
  from: string;
  punches: EffectivePunch[];
  /** Solo turnos publicados. Conviene incluir los del día siguiente. */
  shifts: AttendanceShift[];
  /** Días con una ausencia aprobada, completa o de media jornada. */
  absences: { date: string; halfDay: boolean }[];
  exitAlertMinutes: number;
  now: Date;
}

/** Tramo planificado; los turnos seguidos o solapados forman uno solo. */
interface Block {
  date: string;
  start: Date;
  end: Date;
  locationId: string | null;
}

interface Session {
  start: Date;
  startId: string;
  end: Date | null;
  endId: string | null;
  /** Se fichó otra entrada sin haber cerrado esta. */
  abandoned: boolean;
}

/**
 * Instante que corresponde a un minuto de reloj de un día local. La hora que
 * se repite al pasar al horario de invierno se toma la segunda vez: así un
 * turno que acaba entonces nunca avisa antes de tiempo.
 */
export function localInstant(
  date: string,
  minutes: number,
  timezone: string,
): Date {
  let instant = new Date(Date.parse(`${date}T00:00:00Z`) + minutes * MINUTE_MS);
  // La segunda vuelta cubre los días de cambio de hora.
  for (let i = 0; i < 2; i++) {
    const drift = localMinutesFrom(instant, timezone, date) - minutes;
    instant = new Date(instant.getTime() - drift * MINUTE_MS);
  }
  return instant;
}

function buildBlocks(shifts: AttendanceShift[], timezone: string): Block[] {
  const ordered = shifts
    .map((shift): Block => {
      const [start, end] = shiftInterval(shift.startTime, shift.endTime);
      return {
        date: shift.date,
        locationId: shift.locationId ?? null,
        start: localInstant(shift.date, start, timezone),
        end: localInstant(shift.date, end, timezone),
      };
    })
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const blocks: Block[] = [];
  for (const block of ordered) {
    const last = blocks[blocks.length - 1];
    if (last && block.start <= last.end) {
      last.end = block.end > last.end ? block.end : last.end;
    } else {
      blocks.push(block);
    }
  }
  return blocks;
}

function buildSessions(punches: EffectivePunch[]): Session[] {
  const sessions: Session[] = [];
  let current: Session | null = null;
  for (const punch of punches) {
    if (punch.type === PunchType.IN) {
      if (current) {
        current.abandoned = true;
      }
      current = {
        start: punch.occurredAt,
        startId: punch.id,
        end: null,
        endId: null,
        abandoned: false,
      };
      sessions.push(current);
    } else if (punch.type === PunchType.OUT && current) {
      current.end = punch.occurredAt;
      current.endId = punch.id;
      current = null;
    }
  }
  return sessions;
}

const addMinutes = (date: Date, minutes: number) =>
  new Date(date.getTime() + minutes * MINUTE_MS);

/**
 * Tramos que cubre una jornada fichada, todos del mismo día: lo que siga
 * abierto al día siguiente no vale como entrada de otro turno. Una entrada
 * fichada en los últimos minutos de un tramo tampoco vale como su entrada
 * (suele ser quien la olvidó y pulsa al irse).
 */
function coveredBlocks(session: Session, blocks: Block[], now: Date): Block[] {
  const overlapNeeded = (block: Block) =>
    Math.min(MIN_OVERLAP_MS, (block.end.getTime() - block.start.getTime()) / 2);
  const start = session.start.getTime();
  const anchorIndex = blocks.findIndex(
    (block) =>
      start >= block.start.getTime() - EARLY_ENTRY_MS &&
      start <= block.end.getTime() - overlapNeeded(block) &&
      // Basta con haber estado un momento: irse pronto no es faltar.
      (!session.end || session.end > block.start),
  );
  if (anchorIndex < 0) {
    return [];
  }
  const anchor = blocks[anchorIndex];
  if (session.abandoned) {
    return [anchor];
  }
  const end = session.end ?? now;
  return [
    anchor,
    ...blocks
      .slice(anchorIndex + 1)
      .filter(
        (block) =>
          block.date === anchor.date &&
          end.getTime() >=
            block.start.getTime() + (session.end ? overlapNeeded(block) : 0),
      ),
  ];
}

/**
 * Incidencias de fichaje de una persona, cruzando lo fichado con sus turnos
 * publicados tramo a tramo. Salir antes o pasarse de horas nunca lo es. Sin
 * turno publicado no se puede saber si faltó una entrada: solo se revisan
 * jornadas abiertas o demasiado largas.
 *
 * No interviene en el cómputo de horas: solo señala. Función pura.
 */
export function detectAttendanceIncidents(
  input: AttendanceInput,
): AttendanceIncident[] {
  const { timezone, now, exitAlertMinutes } = input;
  const punches = input.punches
    .filter((punch) => punch.occurredAt <= now)
    .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());
  const blocks = buildBlocks(input.shifts, timezone);
  const sessions = buildSessions(punches);
  const absences = new Map(input.absences.map((a) => [a.date, a]));
  const incidents: AttendanceIncident[] = [];

  const clock = (instant: Date, date: string) =>
    minutesToClock(localMinutesFrom(instant, timezone, date));
  const add = (
    type: AttendanceIncidentType,
    key: string,
    date: string,
    since: Date,
    block: Block | null,
    extra: Partial<AttendanceIncident> = {},
  ) =>
    incidents.push({
      key,
      type,
      date,
      since,
      plannedStart: block ? clock(block.start, block.date) : null,
      plannedEnd: block ? clock(block.end, block.date) : null,
      locationId: block?.locationId ?? null,
      lateMinutes: null,
      durationMinutes: null,
      ongoing: false,
      punchIds: [],
      ...extra,
    });

  const coverage = sessions.map((session) => ({
    session,
    covered: coveredBlocks(session, blocks, now),
  }));

  for (const block of blocks) {
    const alertAt = addMinutes(block.start, ENTRY_ALERT_MINUTES);
    // Con media jornada de ausencia no se sabe qué mitad trabaja.
    if (now < alertAt || absences.has(block.date)) {
      continue;
    }
    const key = `ENTRADA:${block.start.toISOString()}`;
    const first = coverage.find(({ covered }) => covered.includes(block));
    if (!first) {
      add("SIN_ENTRADA", key, block.date, alertAt, block, {
        ongoing: now < block.end,
      });
    } else if (first.session.start >= alertAt) {
      add("RETRASO", key, block.date, alertAt, block, {
        lateMinutes: Math.floor(
          (first.session.start.getTime() - block.start.getTime()) / MINUTE_MS,
        ),
        ongoing: now < block.end,
        punchIds: [first.session.startId],
      });
    }
  }

  for (const { session, covered } of coverage) {
    const date = covered[0]?.date ?? localDate(session.start, timezone);
    const punchIds = [session.startId, session.endId].filter(
      (id): id is string => id !== null,
    );

    // Un solo aviso aunque haya más de un hueco sin fichar.
    const breakSkipped = covered.length > 1;
    if (breakSkipped) {
      add(
        "DESCANSO_SIN_FICHAR",
        `DESCANSO:${session.startId}`,
        date,
        covered[1].start,
        covered[0],
        { punchIds },
      );
    }

    const last = covered[covered.length - 1] ?? null;
    const exitLimit = last
      ? addMinutes(last.end, exitAlertMinutes)
      : addMinutes(session.start, LONG_SESSION_HOURS * 60);
    if (!session.end) {
      if (session.abandoned || now >= exitLimit) {
        add(
          "SALIDA_PENDIENTE",
          `SALIDA:${session.startId}:${last ? last.start.toISOString() : "-"}`,
          date,
          exitLimit < now ? exitLimit : now,
          last,
          {
            punchIds,
            ongoing:
              !session.abandoned &&
              now.getTime() - exitLimit.getTime() < ONGOING_EXIT_MS,
          },
        );
      }
      continue;
    }

    const durationMs = session.end.getTime() - session.start.getTime();
    const end = session.end;
    const withinShift = last !== null && end <= exitLimit;
    const atNextArrival =
      last !== null &&
      end > exitLimit &&
      blocks.some(
        (block) =>
          block.date > last.date &&
          Math.abs(end.getTime() - block.start.getTime()) <=
            NEXT_SHIFT_ARRIVAL_MS,
      );
    const tooLong = durationMs > LONG_SESSION_HOURS * HOUR_MS && !withinShift;
    // El descanso sin fichar ya explica la duración: no se repite el aviso,
    // salvo que la salida sea en realidad la llegada del día siguiente.
    if (atNextArrival || (tooLong && !breakSkipped)) {
      add("TRAMO_LARGO", `LARGO:${session.startId}`, date, end, last, {
        durationMinutes: Math.round(durationMs / MINUTE_MS),
        punchIds,
      });
    }
  }

  // La secuencia la decide el mismo cálculo del registro de jornada. De él no
  // se usa la falta de salida, que aquí depende del turno.
  for (const day of calculateWorkdays(punches, {
    timezone,
    breaksCountAsWork: false,
    now,
    openGraceHours: LONG_SESSION_HOURS,
  })) {
    if (day.incidences.includes("SECUENCIA")) {
      const ids = new Set(day.punchIds);
      const first = punches.find((punch) => ids.has(punch.id));
      add(
        "SECUENCIA",
        `SECUENCIA:${day.date}`,
        day.date,
        first?.occurredAt ?? now,
        null,
        { punchIds: day.punchIds },
      );
    }
  }

  return incidents
    .filter((incident) => incident.date >= input.from)
    .sort((a, b) => b.since.getTime() - a.since.getTime());
}
