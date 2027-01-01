import { VacationDayType } from "@prisma/client";
import { weeklyBalances, weeksIn } from "./weekly-balance";

const hm = (hours: number, minutes = 0) => hours * 60 + minutes;
const day = (date: string, workedMinutes: number) => ({ date, workedMinutes });

const december = {
  from: "2026-12-01",
  to: "2026-12-31",
  today: "2027-01-10",
  weeklyHours: 40,
  vacationDayType: VacationDayType.NATURAL,
};

const shift = (date: string, minutes: number) => ({ date, minutes });
/** Semana del 28 de diciembre: 11:00 planificadas en diciembre y 29:00 en enero. */
const splitWeekPlan = [
  shift("2026-12-30", hm(5, 30)),
  shift("2026-12-31", hm(5, 30)),
  shift("2027-01-01", hm(11)),
  shift("2027-01-02", hm(11)),
  shift("2027-01-03", hm(7)),
];
const january = { ...december, from: "2027-01-01", to: "2027-01-31" };

describe("weeksIn", () => {
  it("recorta la semana partida a los días de cada mes", () => {
    const weeks = weeksIn("2026-12-01", "2026-12-31", "2027-01-10");
    expect(weeks).toHaveLength(5);
    expect(weeks[0]).toMatchObject({ from: "2026-12-01", to: "2026-12-06" });
    expect(weeks[4]).toMatchObject({ from: "2026-12-28", to: "2026-12-31" });
    expect(weeksIn("2027-01-01", "2027-01-31", "2027-01-10")[0]).toMatchObject({
      from: "2027-01-01",
      to: "2027-01-03",
    });
  });

  it("la semana en curso no cuenta hasta que acaba", () => {
    expect(weeksIn("2026-12-01", "2026-12-31", "2026-12-13")).toHaveLength(1);
    expect(weeksIn("2026-12-01", "2026-12-31", "2026-12-14")).toHaveLength(2);
  });

  it("los últimos días del mes cuentan en cuanto acaba el mes", () => {
    expect(weeksIn("2026-12-01", "2026-12-31", "2027-01-01")).toHaveLength(5);
  });
});

describe("weeklyBalances", () => {
  it("cuenta el mes entero, con los días sueltos del final", () => {
    const weeks = weeklyBalances(
      [
        day("2026-12-02", hm(41, 6)),
        day("2026-12-08", hm(49, 31)),
        day("2026-12-17", hm(39, 9)),
        day("2026-12-23", hm(39, 32)),
        day("2026-12-30", hm(12, 32)),
        day("2027-01-01", hm(11)),
      ],
      [],
      [shift("2026-12-02", hm(40)), ...splitWeekPlan],
      december,
    );
    expect(weeks.map((w) => w.balanceMinutes)).toEqual([66, 571, -51, -28, 92]);
    expect(weeks[4]).toMatchObject({
      workedMinutes: hm(12, 32),
      expectedMinutes: hm(11),
    });
  });

  it("los dos lados de una semana partida suman las horas pactadas", () => {
    const worked = [day("2026-12-30", hm(12)), day("2027-01-02", hm(30))];
    // Planificadas 45 h: lo pactado sigue siendo 40.
    const plan = [shift("2026-12-30", hm(9)), shift("2027-01-02", hm(36))];
    const expected = [december, january].map(
      (options) => weeklyBalances(worked, [], plan, options)[0].expectedMinutes,
    );
    expect(expected).toEqual([hm(8), hm(32)]);
  });

  it("sin turnos planificados reparte la semana partida por días", () => {
    const [week] = weeklyBalances([day("2026-12-30", hm(22))], [], [], {
      ...december,
      weeklyHours: 35,
    });
    expect(week.expectedMinutes).toBe(hm(20));
  });

  it("una semana sin horas trabajadas no resta", () => {
    expect(weeklyBalances([], [], splitWeekPlan, december)).toEqual([]);
  });

  it("la ausencia aprobada baja las horas pactadas de su semana", () => {
    const worked = [day("2026-12-10", hm(20))];
    const absences = [
      { date: "2026-12-07", halfDay: false },
      { date: "2026-12-08", halfDay: true },
    ];
    const [natural] = weeklyBalances(worked, absences, [], {
      ...december,
      weeklyHours: 35,
    });
    expect(natural.expectedMinutes).toBe(hm(35) - hm(7, 30));
    const [working] = weeklyBalances(worked, absences, [], {
      ...december,
      vacationDayType: VacationDayType.WORKING,
    });
    expect(working.expectedMinutes).toBe(hm(40) - hm(12));
  });

  it("la semana del alta solo pide los días desde el alta", () => {
    const [week] = weeklyBalances([day("2026-12-11", hm(13))], [], [], {
      ...december,
      weeklyHours: 28,
      hiredOn: "2026-12-11",
    });
    expect(week.expectedMinutes).toBe(hm(12));
    expect(week.balanceMinutes).toBe(hm(1));
  });

  it("sin horas pactadas enseña lo trabajado, sin comparar", () => {
    const [week] = weeklyBalances([day("2026-12-02", hm(30))], [], [], {
      ...december,
      weeklyHours: null,
    });
    expect(week.workedMinutes).toBe(hm(30));
    expect(week.balanceMinutes).toBeNull();
  });
});
