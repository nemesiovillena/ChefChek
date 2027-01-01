import { VacationDayType } from "@prisma/client";
import { weeklyBalances, weeksEndingIn } from "./weekly-balance";

const hm = (hours: number, minutes = 0) => hours * 60 + minutes;
const day = (date: string, workedMinutes: number) => ({ date, workedMinutes });

const december = {
  from: "2026-12-01",
  to: "2026-12-31",
  today: "2027-01-10",
  weeklyHours: 40,
  vacationDayType: VacationDayType.NATURAL,
};

describe("weeksEndingIn", () => {
  it("la semana partida cuenta entera en el mes en que termina", () => {
    const weeks = weeksEndingIn("2026-12-01", "2026-12-31", "2027-01-10");
    expect(weeks).toHaveLength(4);
    expect(weeks[0]).toEqual({ from: "2026-11-30", to: "2026-12-06" });
    expect(weeks[3]).toEqual({ from: "2026-12-21", to: "2026-12-27" });
    expect(weeksEndingIn("2027-01-01", "2027-01-31", "2027-02-10")[0]).toEqual({
      from: "2026-12-28",
      to: "2027-01-03",
    });
  });

  it("la semana en curso no cuenta hasta que acaba el domingo", () => {
    expect(
      weeksEndingIn("2026-12-01", "2026-12-31", "2026-12-13"),
    ).toHaveLength(1);
    expect(
      weeksEndingIn("2026-12-01", "2026-12-31", "2026-12-14"),
    ).toHaveLength(2);
  });
});

describe("weeklyBalances", () => {
  it("da lo que sobra y lo que falta en cada semana", () => {
    const weeks = weeklyBalances(
      [
        day("2026-12-02", hm(41, 6)),
        day("2026-12-08", hm(49, 31)),
        day("2026-12-17", hm(39, 9)),
        day("2026-12-23", hm(39, 32)),
        // Semana del 28: termina en enero.
        day("2026-12-30", hm(12, 32)),
      ],
      [],
      december,
    );
    expect(weeks.map((w) => w.balanceMinutes)).toEqual([66, 571, -51, -28]);
  });

  it("los días del mes anterior cuentan en la semana que termina en este", () => {
    const [week] = weeklyBalances(
      [day("2026-11-30", hm(10)), day("2026-12-01", hm(35))],
      [],
      december,
    );
    expect(week.workedMinutes).toBe(hm(45));
    expect(week.balanceMinutes).toBe(hm(5));
  });

  it("una semana sin horas trabajadas no resta", () => {
    expect(weeklyBalances([], [], december)).toEqual([]);
  });

  it("la ausencia aprobada baja las horas pactadas de su semana", () => {
    const worked = [day("2026-12-10", hm(20))];
    const absences = [
      { date: "2026-12-07", halfDay: false },
      { date: "2026-12-08", halfDay: true },
    ];
    const [natural] = weeklyBalances(worked, absences, {
      ...december,
      weeklyHours: 35,
    });
    expect(natural.expectedMinutes).toBe(hm(35) - hm(7, 30));
    const [working] = weeklyBalances(worked, absences, {
      ...december,
      vacationDayType: VacationDayType.WORKING,
    });
    expect(working.expectedMinutes).toBe(hm(40) - hm(12));
  });

  it("la semana del alta solo pide los días desde el alta", () => {
    const [week] = weeklyBalances([day("2026-12-11", hm(13))], [], {
      ...december,
      weeklyHours: 28,
      hiredOn: "2026-12-11",
    });
    expect(week.expectedMinutes).toBe(hm(12));
    expect(week.balanceMinutes).toBe(hm(1));
  });

  it("sin horas pactadas enseña lo trabajado, sin comparar", () => {
    const [week] = weeklyBalances([day("2026-12-02", hm(30))], [], {
      ...december,
      weeklyHours: null,
    });
    expect(week.workedMinutes).toBe(hm(30));
    expect(week.balanceMinutes).toBeNull();
  });
});
