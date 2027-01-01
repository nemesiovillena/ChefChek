import { VacationDayType } from "@prisma/client";

const DAY_MS = 86_400_000;

/** Una semana de lunes a domingo comparada con las horas pactadas. */
export interface WeekBalance {
  /** Lunes y domingo, AAAA-MM-DD. */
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
  /** Hoy en la zona horaria del centro: la semana en curso aún no se compara. */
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

/**
 * Semanas ya terminadas cuyo domingo cae en el periodo. Una semana partida
 * entre dos meses cuenta entera en el mes en que termina, así que la primera
 * puede empezar antes de `from`.
 */
export function weeksEndingIn(
  from: string,
  to: string,
  today: string,
): { from: string; to: string }[] {
  const weeks: { from: string; to: string }[] = [];
  for (let monday = mondayOf(from); ; monday = addDays(monday, 7)) {
    const sunday = addDays(monday, 6);
    if (sunday > to || sunday >= today) {
      return weeks;
    }
    weeks.push({ from: monday, to: sunday });
  }
}

/**
 * Horas de más y de menos de cada semana trabajada. Las semanas sin ninguna
 * hora trabajada no se comparan. Lo pactado baja con los días de ausencia
 * aprobada (1/7 de la semana con días naturales, 1/5 con laborables) y con los
 * días anteriores al alta o posteriores a la baja.
 */
export function weeklyBalances(
  days: { date: string; workedMinutes: number }[],
  absences: { date: string; halfDay: boolean }[],
  options: WeeklyBalanceOptions,
): WeekBalance[] {
  const { weeklyHours, hiredOn, terminatedOn } = options;
  const absenceShare =
    options.vacationDayType === VacationDayType.WORKING ? 1 / 5 : 1 / 7;

  return weeksEndingIn(options.from, options.to, options.today).flatMap(
    (week) => {
      const inWeek = ({ date }: { date: string }) =>
        date >= week.from && date <= week.to;
      const workedMinutes = days
        .filter(inWeek)
        .reduce((sum, day) => sum + day.workedMinutes, 0);
      if (workedMinutes === 0) {
        return [];
      }
      if (weeklyHours === null) {
        return [
          {
            ...week,
            workedMinutes,
            expectedMinutes: null,
            balanceMinutes: null,
          },
        ];
      }
      const employedDays = Array.from({ length: 7 }, (_, i) =>
        addDays(week.from, i),
      ).filter(
        (date) =>
          (!hiredOn || date >= hiredOn) &&
          (!terminatedOn || date <= terminatedOn),
      ).length;
      const absentWeeks = absences
        .filter(inWeek)
        .reduce((sum, a) => sum + (a.halfDay ? 0.5 : 1) * absenceShare, 0);
      const expectedMinutes = Math.max(
        0,
        Math.round(weeklyHours * 60 * (employedDays / 7 - absentWeeks)),
      );
      return [
        {
          ...week,
          workedMinutes,
          expectedMinutes,
          balanceMinutes: workedMinutes - expectedMinutes,
        },
      ];
    },
  );
}
