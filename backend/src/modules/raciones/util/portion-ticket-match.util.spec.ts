import {
  findOrderExcess,
  servedAt,
  tableOfOrder,
  ticketWindow,
} from "./portion-ticket-match.util";

const at = (time: string) => new Date(`2026-12-25T${time}:00+01:00`);
const ticket = (
  id: number,
  mesa: string,
  charged: number,
  from = "14:00",
  to = "16:00",
) => ({
  id,
  mesa,
  charged,
  from: at(from),
  to: at(to),
});
const order = (mesa: string, quantity: number, time = "14:30") => ({
  mesa,
  quantity,
  at: at(time),
});

describe("ticketWindow", () => {
  const fecha = new Date("2026-12-13T00:00:00Z");

  it("usa la hora de Madrid", () => {
    expect(
      ticketWindow({ fecha, openedAt: "14:05", closedAt: "16:00" }),
    ).toEqual({
      from: new Date("2026-12-13T13:05:00Z"),
      to: new Date("2026-12-13T15:00:00Z"),
    });
  });

  it("una cena cerrada pasada la medianoche abrió el día anterior", () => {
    expect(
      ticketWindow({ fecha, openedAt: "21:17", closedAt: "00:40" }),
    ).toEqual({
      from: new Date("2026-12-12T20:17:00Z"),
      to: new Date("2026-12-12T23:40:00Z"),
    });
  });

  it("sin horas no se puede saber", () => {
    expect(
      ticketWindow({ fecha, openedAt: "21:11", closedAt: null }),
    ).toBeNull();
  });

  it("lo servido sale como mucho al cerrar la mesa", () => {
    expect(servedAt({ from: at("14:00"), to: at("16:00") })).toEqual(
      at("15:00"),
    );
    expect(servedAt({ from: at("14:00"), to: at("14:20") })).toEqual(
      at("14:20"),
    );
  });
});

describe("tableOfOrder", () => {
  it("lee la mesa del pedido", () => {
    expect(tableOfOrder("Pedido en Cuiner · mesa 04 · TPV1")).toBe("4");
    expect(tableOfOrder("Pedido en Cuiner · TPV1")).toBeNull();
  });
});

describe("findOrderExcess", () => {
  it("lo pedido de más en la mesa", () => {
    expect(
      findOrderExcess([ticket(1, "5", 1)], [order("5", 3), order("5", 2)]),
    ).toMatchObject([{ ticketId: 1, ordered: 5, charged: 1, excess: 4 }]);
  });

  it("cuadrado o sin cobrar nada: no hay sobrante", () => {
    expect(
      findOrderExcess(
        [ticket(1, "5", 2), ticket(2, "18", 0)],
        [order("5", 2), order("18", 4)],
      ),
    ).toEqual([]);
  });

  it("una cuenta dividida se suma antes de comparar", () => {
    expect(
      findOrderExcess([ticket(1, "5", 2), ticket(2, "5", 2)], [order("5", 4)]),
    ).toEqual([]);
  });

  it("lo que se cobró en otra mesa sin pedirse allí no sobra", () => {
    expect(
      findOrderExcess([ticket(1, "5", 1), ticket(2, "9", 1)], [order("5", 2)]),
    ).toEqual([]);
  });

  it("otro turno de la misma mesa va aparte", () => {
    expect(
      findOrderExcess(
        [ticket(1, "5", 1), ticket(2, "5", 1, "21:00", "22:30")],
        [order("5", 1), order("5", 3, "21:20")],
      ),
    ).toMatchObject([{ ticketId: 2, excess: 2 }]);
  });
});
