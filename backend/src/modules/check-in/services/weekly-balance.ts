import { VacationDayType } from "@prisma/client";

const DAY_MS = 86_400_000;

/** Una semana, o el tramo de ella que cae en el periodo, frente a lo pactado. */
export interface WeekBalance {
  /** Primer y último día del tramo, AAAA-MM-DD. */
  from: string;
  to: string;
  workedMinutes: number;
  /** Null = la ficha no tiene horas pactadas. */
  expectedMinutes: number | null;
  /** Trabajado menos pactado: negativo si faltaron horas. */
  balanceMinutes: number | null;
}

export interface WeeklyBalanceOptions {
  /** Primer y último día del periodo, AAAA-MM-DD. */
  from: string;
  to: string;
  /** Hoy en la zona horaria del centro: lo que aún no ha acabado no se compara. */
  today: string;
  weeklyHours: number | null;
  vacationDayType: VacationDayType;
  hiredOn?: string | null;
  terminatedOn?: string | null;
}

const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);

/** Lunes de la semana de una fecha. */
const mondayOf = (date: string) => {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
};

/** Tramo de una semana que cae dentro del periodo. */
export interface PeriodWeek {
  /** Días de la semana que son del periodo. */
  from: string;
  to: string;
  /** La semana completa a la que pertenecen. */
  monday: string;
  sunday: string;
}

/**
 * Semanas del periodo, recortadas a sus fechas: en una semana partida entre
 * dos meses, cada día cuenta en el suyo. El tramo que aún no ha acabado no sale.
 */
export function weeksIn(from: string, to: string, today: string): PeriodWeek[] {
  const weeks: PeriodWeek[] = [];
  for (let monday = mondayOf(from); monday <= to; monday = addDays(monday, 7)) {
    const sunday = addDays(monday, 6);
    const week = {
      from: monday < from ? from : monday,
      to: sunday > to ? to : sunday,
      monday,
      sunday,
    };
    if (week.to >= today) {
      break;
    }
    weeks.push(week);
  }
  return weeks;
}

/** Del lunes de la primera semana al domingo de la última. */
export const wholeWeeksRange = (from: string, to: string) => ({
  from: mondayOf(from),
  to: addDays(mondayOf(to), 6),
});

/**
 * Horas de más y de menos de cada semana trabajada. `days`, `absences` y
 * `planned` cubren las semanas enteras, también sus días de fuera del periodo.
 *
 * - Lo pactado baja con los días de ausencia aprobada (1/7 de la semana con
 *   días naturales, 1/5 con laborables) y con los días fuera de alta.
 * - En una semana partida, lo pactado se reparte entre los dos lados según los
 *   turnos del planificador; sin turnos, por días naturales. Los dos lados
 *   suman siempre la semana entera.
 * - Una semana sin ninguna hora trabajada no se compara.
 */
export function weeklyBalances(
  days: { date: string; workedMinutes: number }[],
  absences: { date: string; halfDay: boolean }[],
  planned: { date: string; minutes: number }[],
  options: WeeklyBalanceOptions,
): WeekBalance[] {
  const { weeklyHours, hiredOn, terminatedOn } = options;
  const absenceShare =
    options.vacationDayType === VacationDayType.WORKING ? 1 / 5 : 1 / 7;

  const workedIn = (from: string, to: string) =>
    days
      .filter((d) => d.date >= from && d.date <= to)
      .reduce((sum, d) => sum + d.workedMinutes, 0);
  const plannedIn = (from: string, to: string) =>
    planned
      .filter((s) => s.date >= from && s.date <= to)
      .reduce((sum, s) => sum + s.minutes, 0);
  /** Días de alta entre dos fechas de la misma semana. */
  const employedDays = (from: string, to: string) => {
    let count = 0;
    for (let date = from; date <= to; date = addDays(date, 1)) {
      if (
        (!hiredOn || date >= hiredOn) &&
        (!terminatedOn || date <= terminatedOn)
      ) {
        count++;
      }
    }
    return count;
  };

  return weeksIn(options.from, options.to, options.today).flatMap((week) => {
    const { from, to, monday, sunday } = week;
    if (workedIn(monday, sunday) === 0) {
      return [];
    }
    const workedMinutes = workedIn(from, to);
    if (weeklyHours === null) {
      return workedMinutes === 0
        ? []
        : [
            {
              from,
              to,
              workedMinutes,
              expectedMinutes: null,
              balanceMinutes: null,
            },
          ];
    }
    const weekEmployedDays = employedDays(monday, sunday);
    const absentWeeks = absences
      .filter((a) => a.date >= monday && a.date <= sunday)
      .reduce((sum, a) => sum + (a.halfDay ? 0.5 : 1) * absenceShare, 0);
    const weekExpected = Math.max(
      0,
      weeklyHours * 60 * (weekEmployedDays / 7 - absentWeeks),
    );
    const weekPlanned = plannedIn(monday, sunday);
    const share =
      from === monday && to === sunday
        ? 1
        : weekPlanned > 0
          ? plannedIn(from, to) / weekPlanned
          : employedDays(from, to) / Math.max(1, weekEmployedDays);
    const expectedMinutes = Math.round(weekExpected * share);
    // Lado de la semana sin trabajo ni turnos (un lunes de descanso).
    if (workedMinutes === 0 && expectedMinutes === 0) {
      return [];
    }
    return [
      {
        from,
        to,
        workedMinutes,
        expectedMinutes,
        balanceMinutes: workedMinutes - expectedMinutes,
      },
    ];
  });
}
