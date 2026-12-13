import { PunchType } from "@prisma/client";
import { EffectivePunch } from "../../check-in/services/workday-calculator";
import {
  AttendanceInput,
  detectAttendanceIncidents,
  localInstant,
} from "./attendance-incidents.util";

const TZ = "Europe/Madrid";
const DAY = "2026-11-20"; // viernes, horario de invierno: UTC+1
/** "20 11:30" -> instante de esa hora local de noviembre de 2026. */
const at = (value: string) => {
  const [day, clock] = value.split(" ");
  const [h, m] = clock.split(":").map(Number);
  return new Date(Date.UTC(2026, 10, Number(day), h - 1, m));
};
let seq = 0;
const punch = (type: PunchType, value: string): EffectivePunch => ({
  id: `p${++seq}`,
  type,
  occurredAt: at(value),
});
const IN = (value: string) => punch(PunchType.IN, value);
const OUT = (value: string) => punch(PunchType.OUT, value);
const shift = (startTime: string, endTime: string, date = DAY) => ({
  date,
  startTime,
  endTime,
});
const SPLIT = [shift("11:30", "17:30"), shift("20:00", "01:00")];
const detect = (now: string, input: Partial<AttendanceInput> = {}) =>
  detectAttendanceIncidents({
    timezone: TZ,
    from: "2026-11-01",
    punches: [],
    shifts: [],
    absences: [],
    exitAlertMinutes: 120,
    now: at(now),
    ...input,
  });
const types = (...args: Parameters<typeof detect>) =>
  detect(...args)
    .map((incident) => incident.type)
    .sort();

beforeEach(() => {
  seq = 0;
});

describe("detectAttendanceIncidents: entrada", () => {
  const shifts = [shift("11:30", "17:30")];

  it("avisa justo a los 15 minutos de empezar", () => {
    expect(types("20 11:44", { shifts })).toEqual([]);
    expect(types("20 11:45", { shifts })).toEqual(["SIN_ENTRADA"]);
  });

  it("la entrada tardía convierte el mismo hecho en retraso", () => {
    const [missing] = detect("20 12:00", { shifts });
    const [late] = detect("20 12:30", { shifts, punches: [IN("20 12:10")] });
    expect(late).toMatchObject({ type: "RETRASO", lateMinutes: 40 });
    expect(late.key).toBe(missing.key);
  });

  it("entrar dentro del margen o antes de hora no es incidencia", () => {
    for (const entry of ["20 11:44", "20 10:45"]) {
      expect(types("20 13:00", { shifts, punches: [IN(entry)] })).toEqual([]);
    }
  });

  it("pulsar Entrada al irse no cuenta como entrada del tramo", () => {
    for (const pressed of ["20 17:20", "20 17:35"]) {
      expect(
        types("21 12:00", {
          shifts,
          punches: [IN(pressed), OUT("21 11:30")],
        }),
      ).toEqual(["SIN_ENTRADA", "TRAMO_LARGO"]);
    }
  });

  it("detecta el segundo tramo de un turno partido sin fichar", () => {
    const punches = [IN("20 11:30"), OUT("20 17:30")];
    expect(types("20 19:00", { shifts: SPLIT, punches })).toEqual([]);
    expect(detect("20 20:15", { shifts: SPLIT, punches })).toMatchObject([
      { type: "SIN_ENTRADA", plannedStart: "20:00", plannedEnd: "01:00" },
    ]);
  });

  it("una entrada abierta de ayer no cubre el turno de hoy", () => {
    expect(
      types("21 12:00", {
        shifts: [...shifts, shift("11:30", "17:30", "2026-11-21")],
        punches: [IN("20 11:30")],
      }),
    ).toEqual(["SALIDA_PENDIENTE", "SIN_ENTRADA"]);
  });

  it("fichar hoy con la salida de anoche olvidada solo deja la salida pendiente", () => {
    expect(
      detect("21 12:00", {
        shifts: [...SPLIT, shift("11:00", "18:30", "2026-11-21")],
        punches: [
          IN("20 11:30"),
          OUT("20 17:30"),
          IN("20 20:01"),
          IN("21 10:55"),
        ],
      }),
    ).toMatchObject([{ type: "SALIDA_PENDIENTE", date: DAY }]);
  });

  it("con ausencia aprobada, completa o media, no se echa en falta", () => {
    for (const halfDay of [true, false]) {
      expect(
        types("20 13:00", { shifts, absences: [{ date: DAY, halfDay }] }),
      ).toEqual([]);
    }
  });

  it("sin turno publicado no se sabe si faltó la entrada", () => {
    expect(types("20 23:00")).toEqual([]);
  });
});

describe("detectAttendanceIncidents: salida", () => {
  const shifts = [shift("11:30", "17:30")];

  it("con turno, avisa justo a los 120 minutos del final", () => {
    const punches = [IN("20 11:30")];
    expect(types("20 19:29", { shifts, punches })).toEqual([]);
    expect(types("20 19:30", { shifts, punches })).toEqual([
      "SALIDA_PENDIENTE",
    ]);
  });

  it("salir antes o pasarse de horas no es incidencia", () => {
    for (const exit of ["20 11:50", "20 15:00", "20 18:36", "20 21:00"]) {
      expect(
        types("20 23:00", { shifts, punches: [IN("20 11:30"), OUT(exit)] }),
      ).toEqual([]);
    }
  });

  it("otra entrada encima deja pendiente la salida anterior", () => {
    expect(
      types("21 12:00", {
        shifts: [...shifts, shift("11:30", "17:30", "2026-11-21")],
        punches: [IN("20 11:30"), IN("21 11:30")],
      }),
    ).toEqual(["SALIDA_PENDIENTE"]);
  });

  it("pulsar Salida al llegar al día siguiente se detecta, dure lo que dure", () => {
    expect(
      types("21 12:00", {
        shifts: [...shifts, shift("11:30", "17:30", "2026-11-21")],
        punches: [IN("20 11:30"), OUT("21 11:29"), IN("21 11:30")],
      }),
    ).toEqual(["TRAMO_LARGO"]);
    expect(
      types("21 10:30", {
        shifts: [
          shift("20:00", "01:00"),
          shift("09:30", "16:00", "2026-11-21"),
        ],
        punches: [IN("20 20:00"), OUT("21 09:29"), IN("21 09:30")],
      }),
    ).toEqual(["TRAMO_LARGO"]);
  });

  it("sin turno solo avisa pasadas 14 horas", () => {
    const open = [IN("20 10:00")];
    expect(types("20 23:59", { punches: open })).toEqual([]);
    expect(types("21 00:00", { punches: open })).toEqual(["SALIDA_PENDIENTE"]);
    expect(
      types("21 12:00", { punches: [IN("20 10:00"), OUT("21 00:00")] }),
    ).toEqual([]);
    expect(
      types("21 12:00", { punches: [IN("20 10:00"), OUT("21 00:01")] }),
    ).toEqual(["TRAMO_LARGO"]);
  });

  it("turno de noche: la salida de madrugada es de la víspera", () => {
    const night = [shift("20:00", "01:00")];
    expect(
      types("21 03:30", {
        shifts: night,
        punches: [IN("20 20:00"), OUT("21 02:45")],
      }),
    ).toEqual([]);
    expect(
      detect("21 03:00", { shifts: night, punches: [IN("20 20:00")] }),
    ).toMatchObject([{ type: "SALIDA_PENDIENTE", date: DAY }]);
  });
});

describe("detectAttendanceIncidents: turno partido trabajado de seguido", () => {
  const punches = () => [IN("20 11:25"), OUT("21 02:40")];

  it("sin fichar el descanso hay una sola incidencia, también con 15 horas", () => {
    expect(detect("21 10:00", { shifts: SPLIT, punches: punches() })).toEqual([
      expect.objectContaining({
        type: "DESCANSO_SIN_FICHAR",
        date: DAY,
        plannedStart: "11:30",
        plannedEnd: "17:30",
      }),
    ]);
  });

  it("si el turno publicado es continuo, la misma jornada es correcta", () => {
    expect(
      types("21 10:00", {
        shifts: [shift("11:30", "01:00")],
        punches: punches(),
      }),
    ).toEqual([]);
  });

  it("dos turnos que se tocan cuentan como uno", () => {
    expect(
      types("21 10:00", {
        shifts: [shift("11:30", "17:30"), shift("17:30", "01:00")],
        punches: punches(),
      }),
    ).toEqual([]);
  });

  it("abierta, la salida del primer tramo y el descanso no se piden a la vez", () => {
    const open = [IN("20 11:30")];
    expect(types("20 19:30", { shifts: SPLIT, punches: open })).toEqual([
      "SALIDA_PENDIENTE",
    ]);
    expect(types("20 20:15", { shifts: SPLIT, punches: open })).toEqual([
      "DESCANSO_SIN_FICHAR",
    ]);
  });

  it("jornada partida bien fichada: sin incidencias", () => {
    expect(
      types("21 10:00", {
        shifts: SPLIT,
        punches: [
          IN("20 11:28"),
          OUT("20 18:30"),
          IN("20 19:55"),
          OUT("21 02:40"),
        ],
      }),
    ).toEqual([]);
  });
});

describe("detectAttendanceIncidents: en curso o por corregir", () => {
  const shifts = [shift("11:30", "17:30")];
  const ongoing = (...args: Parameters<typeof detect>) =>
    detect(...args).map((incident) => incident.ongoing);

  it("la entrada que falta y el retraso dejan de ser actuales al acabar el tramo", () => {
    for (const punches of [[], [IN("20 12:30"), OUT("20 17:30")]]) {
      expect(ongoing("20 17:29", { shifts, punches })).toEqual([true]);
      expect(ongoing("20 17:30", { shifts, punches })).toEqual([false]);
    }
  });

  it("la salida pendiente es actual 6 horas desde el aviso", () => {
    const punches = [IN("20 11:30")];
    expect(ongoing("21 01:29", { shifts, punches })).toEqual([true]);
    expect(ongoing("21 01:30", { shifts, punches })).toEqual([false]);
  });

  it("con otra entrada encima hay que corregirla", () => {
    expect(
      ongoing("20 18:00", { punches: [IN("20 11:30"), IN("20 17:30")] }),
    ).toEqual([false]);
  });

  it("indica el centro del turno para poder abrirlo", () => {
    expect(
      detect("20 12:00", { shifts: [{ ...shifts[0], locationId: "centro" }] }),
    ).toMatchObject([{ locationId: "centro" }]);
  });
});

describe("detectAttendanceIncidents: general", () => {
  it("señala un fichaje que no encaja", () => {
    expect(types("20 20:00", { punches: [OUT("20 12:00")] })).toEqual([
      "SECUENCIA",
    ]);
  });

  it("no informa de días anteriores al primero pedido", () => {
    expect(
      types("21 12:00", { from: "2026-11-21", punches: [IN("19 10:00")] }),
    ).toEqual([]);
  });

  it("calcula la hora local también en los cambios de hora", () => {
    const iso = (date: string, hours: number) =>
      localInstant(date, hours * 60, TZ).toISOString();
    // Las 02:00 ocurren dos veces esa noche: cuenta la segunda.
    expect(iso("2026-10-24", 26)).toBe("2026-10-25T01:00:00.000Z");
    expect(iso("2026-10-24", 25)).toBe("2026-10-24T23:00:00.000Z");
    expect(iso("2026-10-25", 12)).toBe("2026-10-25T11:00:00.000Z");
    expect(iso("2027-03-28", 1)).toBe("2027-03-28T00:00:00.000Z");
    expect(iso("2027-03-28", 12)).toBe("2027-03-28T10:00:00.000Z");
  });
});
