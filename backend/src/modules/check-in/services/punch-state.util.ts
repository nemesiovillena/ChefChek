import { PunchType } from "@prisma/client";

/** Situación del empleado según su último fichaje. */
export type EmployeeWorkStatus = "OUT" | "IN" | "ON_BREAK";

/** Sin turno que diga otra cosa, una jornada más larga es sospechosa. */
export const LONG_SESSION_HOURS = 14;

/**
 * La jornada sigue abierta desde hace tanto que lo probable es que se olvidara
 * la salida. No es seguro (hay jornadas reales así de largas): por eso quien
 * ficha elige entre entrar y salir, y no se cierra nada solo.
 */
export function isStaleSession(
  last: { type: PunchType; occurredAt: Date } | null | undefined,
  now: Date,
): boolean {
  return (
    !!last &&
    statusAfter(last.type) !== "OUT" &&
    now.getTime() - last.occurredAt.getTime() >= LONG_SESSION_HOURS * 3_600_000
  );
}

export function statusAfter(
  lastType: PunchType | null | undefined,
): EmployeeWorkStatus {
  switch (lastType) {
    case PunchType.IN:
    case PunchType.BREAK_END:
      return "IN";
    case PunchType.BREAK_START:
      return "ON_BREAK";
    default:
      return "OUT";
  }
}

/**
 * Fichajes válidos desde cada situación. Varias entradas y salidas el mismo
 * día son normales (turno partido); lo que no se admite es encadenar dos
 * entradas o salir sin haber entrado.
 */
const ALLOWED_NEXT: Record<EmployeeWorkStatus, PunchType[]> = {
  OUT: [PunchType.IN],
  IN: [PunchType.OUT, PunchType.BREAK_START],
  ON_BREAK: [PunchType.BREAK_END],
};

/**
 * Botones que se ofrecen. Con las pausas desactivadas no se puede empezar
 * una, pero quien ya esté en pausa siempre puede terminarla. Con una salida
 * olvidada (`stale`) se puede fichar la entrada de hoy.
 */
export function allowedNextTypes(
  status: EmployeeWorkStatus,
  allowBreaks = true,
  stale = false,
): PunchType[] {
  const types =
    allowBreaks && !stale
      ? ALLOWED_NEXT[status]
      : ALLOWED_NEXT[status].filter((type) => type !== PunchType.BREAK_START);
  return stale ? [PunchType.IN, ...types] : types;
}

export function isAllowedTransition(
  status: EmployeeWorkStatus,
  type: PunchType,
  stale = false,
): boolean {
  return (
    ALLOWED_NEXT[status].includes(type) || (stale && type === PunchType.IN)
  );
}
