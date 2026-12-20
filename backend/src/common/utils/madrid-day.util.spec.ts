import { madridDayEnd, madridDayStart } from "./madrid-day.util";

describe("madrid-day.util", () => {
  it("empieza a las 00:00 de Madrid en invierno (UTC+1)", () => {
    expect(madridDayStart("2026-12-14")?.toISOString()).toBe(
      "2026-12-13T23:00:00.000Z",
    );
    expect(madridDayEnd("2026-12-14")?.toISOString()).toBe(
      "2026-12-14T22:59:59.999Z",
    );
  });

  it("empieza a las 00:00 de Madrid en verano (UTC+2)", () => {
    expect(madridDayStart("2026-07-01")?.toISOString()).toBe(
      "2026-06-30T22:00:00.000Z",
    );
    expect(madridDayEnd("2026-07-01")?.toISOString()).toBe(
      "2026-07-01T21:59:59.999Z",
    );
  });

  it("respeta el cambio de hora de marzo (día de 23 horas)", () => {
    expect(madridDayStart("2026-03-29")?.toISOString()).toBe(
      "2026-03-28T23:00:00.000Z",
    );
    expect(madridDayEnd("2026-03-29")?.toISOString()).toBe(
      "2026-03-29T21:59:59.999Z",
    );
  });

  it("respeta el cambio de hora de octubre (día de 25 horas)", () => {
    expect(madridDayStart("2026-10-25")?.toISOString()).toBe(
      "2026-10-24T22:00:00.000Z",
    );
    expect(madridDayEnd("2026-10-25")?.toISOString()).toBe(
      "2026-10-25T22:59:59.999Z",
    );
  });

  it("cruza fin de mes y de año", () => {
    expect(madridDayEnd("2026-12-31")?.toISOString()).toBe(
      "2026-12-31T22:59:59.999Z",
    );
  });

  it("rechaza fechas con otro formato", () => {
    expect(madridDayStart("14/12/2026")).toBeUndefined();
    expect(madridDayEnd("")).toBeUndefined();
  });
});
