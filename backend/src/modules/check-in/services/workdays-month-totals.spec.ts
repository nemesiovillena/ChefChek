import type { Workday } from "./workday-calculator";
import type { WeekBalance } from "./weekly-balance";
import { WorkdayAbsence, monthTotals } from "./workdays.service";

const day = (workedMinutes: number) =>
  ({
    workedMinutes,
    breakMinutes: 0,
    incidences: [],
    open: false,
  }) as unknown as Workday;

const week = (worked: number, expected: number | null): WeekBalance => ({
  from: "",
  to: "",
  workedMinutes: worked,
  expectedMinutes: expected,
  balanceMinutes: expected === null ? null : worked - expected,
});

describe("monthTotals", () => {
  it("las semanas flojas descuentan de las que se pasan", () => {
    const totals = monthTotals([day(10910)], 40, [
      week(2466, 2400),
      week(2971, 2400),
      week(2349, 2400),
      week(2372, 2400),
    ]);
    expect(totals.workedMinutes).toBe(10910);
    expect(totals.expectedMinutes).toBe(9600);
    // 1:06 + 9:31 - 0:51 - 0:28 = 9:18
    expect(totals.overtimeMinutes).toBe(9 * 60 + 18);
  });

  it("el saldo del mes puede ser negativo", () => {
    const totals = monthTotals([day(2000)], 40, [week(2000, 2400)]);
    expect(totals.overtimeMinutes).toBe(-400);
  });

  it("sin horas pactadas no inventa jornada ni saldo", () => {
    const totals = monthTotals([day(150 * 60)], null, [week(150 * 60, null)]);
    expect(totals.workedMinutes).toBe(150 * 60);
    expect(totals.expectedMinutes).toBeNull();
    expect(totals.overtimeMinutes).toBeNull();
  });

  it("media jornada de ausencia cuenta medio día", () => {
    const absences = [
      { date: "2026-02-02", halfDay: false },
      { date: "2026-02-03", halfDay: true },
    ] as WorkdayAbsence[];
    expect(monthTotals([], 40, [], absences).absenceDays).toBe(1.5);
  });
});
