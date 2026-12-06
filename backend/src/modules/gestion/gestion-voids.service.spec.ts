import { summarizeVoids, VoidRow } from "./gestion-voids.service";

const range = { from: "2026-12-01", to: "2026-12-07" };
const row = (o: Partial<VoidRow>): VoidRow => ({
  date: "2026-12-05",
  ticket_id: 1,
  line: 1,
  opened_at: "14:11",
  mesa: "106",
  waiter: "PEDRO",
  name: "QUISQUILLA",
  units: 10,
  total: 2000,
  charged_units: 0.165,
  ...o,
});

describe("summarizeVoids", () => {
  it("separa lo corregido de lo quitado y agrupa por día y camarero", () => {
    const s = summarizeVoids(range, [
      row({}),
      row({ line: 2, name: "CAFE", units: 1, total: 1.5, charged_units: null }),
      row({
        date: "2026-12-04",
        ticket_id: 2,
        waiter: null,
        name: "BERENJENA",
        units: 1,
        total: 18,
        charged_units: null,
      }),
    ]);
    expect(s.totals).toEqual({ total: 2019.5, lines: 3 });
    expect(s.corrected).toEqual({ total: 2000, lines: 1 });
    expect(s.removed).toEqual({ total: 19.5, lines: 2 });
    expect(s.waiters).toEqual([
      { name: "PEDRO", total: 2001.5, lines: 2 },
      { name: "Sin camarero", total: 18, lines: 1 },
    ]);
    expect(s.days.map((d) => [d.date, d.total, d.lines])).toEqual([
      ["2026-12-05", 2001.5, 2],
      ["2026-12-04", 18, 1],
    ]);
    expect(s.days[0].items[0]).toMatchObject({
      ticketId: 1,
      table: "106",
      chargedUnits: 0.165,
    });
  });

  it("semana sin anulaciones: todo a cero", () => {
    const s = summarizeVoids(range, []);
    expect(s.totals).toEqual({ total: 0, lines: 0 });
    expect(s.days).toEqual([]);
    expect(s.waiters).toEqual([]);
  });
});
