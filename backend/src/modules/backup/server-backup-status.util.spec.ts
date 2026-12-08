import {
  evaluateServerBackups,
  parseDumpDate,
} from "./server-backup-status.util";

const NOW = new Date("2026-12-10T04:00:00Z");

/** Volcado de las 03:30 UTC de un día de diciembre de 2026. */
const dump = (day: number, sizeBytes = 1000) => ({
  name: `chefchek-202612${String(day).padStart(2, "0")}-0330.dump`,
  sizeBytes,
});

describe("parseDumpDate", () => {
  it("lee la fecha del nombre en UTC", () => {
    expect(parseDumpDate("chefchek-20261201-0330.dump")?.toISOString()).toBe(
      "2026-12-01T03:30:00.000Z",
    );
  });

  it.each([
    "otro.dump",
    "chefchek-20261201-0330.dump.tmp",
    "chefchek-20260231-0330.dump",
    "chefchek-20261201-2530.dump",
  ])("rechaza %s", (name) => {
    expect(parseDumpDate(name)).toBeNull();
  });
});

describe("evaluateServerBackups", () => {
  it("OK con una copia reciente de tamaño normal, sea cual sea el orden", () => {
    const report = evaluateServerBackups([dump(10), dump(8), dump(9)], NOW);
    expect(report.state).toBe("OK");
    expect(report.lastGoodAt?.toISOString()).toBe("2026-12-10T03:30:00.000Z");
    expect(report.copies.map((c) => c.createdAt.getUTCDate())).toEqual([
      10, 9, 8,
    ]);
  });

  it("MISSING si no hay volcados reconocibles", () => {
    const report = evaluateServerBackups(
      [{ name: "notas.txt", sizeBytes: 5 }],
      NOW,
    );
    expect(report).toMatchObject({ state: "MISSING", lastGoodAt: null });
  });

  it("STALE solo cuando pasan más de 8 horas", () => {
    const files = [dump(10)];
    expect(
      evaluateServerBackups(files, new Date("2026-12-10T11:30:00Z")).state,
    ).toBe("OK");
    expect(
      evaluateServerBackups(files, new Date("2026-12-10T11:30:01Z")).state,
    ).toBe("STALE");
  });

  it("SMALL por debajo del 70 % de lo habitual y conserva la última buena", () => {
    const previous = [dump(7), dump(8), dump(9)];
    expect(evaluateServerBackups([...previous, dump(10, 700)], NOW).state).toBe(
      "OK",
    );
    const report = evaluateServerBackups([...previous, dump(10, 699)], NOW);
    expect(report.state).toBe("SMALL");
    expect(report.lastGoodAt?.toISOString()).toBe("2026-12-09T03:30:00.000Z");
  });

  it("muchas copias anómalas seguidas no pasan a ser normales", () => {
    const files = [
      dump(1),
      ...[2, 3, 4, 5, 6, 7, 8, 9, 10].map((d) => dump(d, 100)),
    ];
    const report = evaluateServerBackups(files, NOW);
    expect(report.state).toBe("SMALL");
    expect(report.lastGoodAt?.toISOString()).toBe("2026-12-01T03:30:00.000Z");
  });

  it("admite el crecimiento normal de la base de datos", () => {
    const files = [6, 7, 8, 9, 10].map((d) => dump(d, d * 1000));
    expect(evaluateServerBackups(files, NOW).state).toBe("OK");
  });

  it("una copia vacía nunca es buena, aunque sea la primera", () => {
    expect(evaluateServerBackups([dump(10, 0)], NOW)).toMatchObject({
      state: "SMALL",
      lastGoodAt: null,
    });
  });

  it("una fecha futura no oculta que falta la copia", () => {
    expect(evaluateServerBackups([dump(7), dump(25)], NOW).state).toBe("STALE");
  });
});
