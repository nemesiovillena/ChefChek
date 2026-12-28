import { madridDayStart } from "../../../common/utils/madrid-day.util";
import { roundPortions } from "./portion-fifo.util";

const MINUTE_MS = 60_000;

/** Los pedidos llegan de Cuiner cada minuto: margen al cerrar la mesa. */
const BEFORE_OPEN_MS = MINUTE_MS;
const AFTER_CLOSE_MS = 2 * MINUTE_MS;

/** Desde que se abre la mesa hasta que lo pedido ha salido de la cámara. */
const SERVED_AFTER_MS = 60 * MINUTE_MS;

export interface TicketTimes {
  fecha: Date;
  openedAt: string | null;
  closedAt: string | null;
}

export interface CounterTicket {
  id: number;
  mesa: string;
  from: Date;
  to: Date;
  /** Raciones cobradas de este contador. */
  charged: number;
}

export interface TableOrder {
  mesa: string;
  at: Date;
  /** Raciones pedidas (+) o anuladas (−). */
  quantity: number;
}

export interface OrderExcess {
  ticketId: number;
  ticketIds: number[];
  mesa: string;
  from: Date;
  ordered: number;
  charged: number;
  excess: number;
}

/** «04» y «4» son la misma mesa en el pedido y en el ticket. */
export function normalizeTable(mesa: string): string {
  return mesa
    .trim()
    .replace(/^0+(?=\d)/, "")
    .toUpperCase();
}

/** Mesa de un movimiento de pedido («Pedido en Cuiner · mesa 101 · TPV1»). */
export function tableOfOrder(reason: string | null): string | null {
  const mesa = reason?.match(/ · mesa ([^·]+)/)?.[1];
  return mesa ? normalizeTable(mesa) : null;
}

/**
 * Apertura y cierre reales de un ticket. Si la mesa cierra pasada la
 * medianoche, Cuiner le pone la fecha del cierre: abrió el día anterior.
 */
export function ticketWindow(t: TicketTimes): { from: Date; to: Date } | null {
  const opened = minutesOf(t.openedAt);
  const closed = minutesOf(t.closedAt);
  const start = madridDayStart(t.fecha.toISOString().slice(0, 10));
  if (opened === null || closed === null || !start) {
    return null;
  }
  const to = new Date(start.getTime() + closed * MINUTE_MS);
  const from = new Date(start.getTime() + opened * MINUTE_MS);
  if (closed < opened) {
    const previous = madridDayStart(
      new Date(t.fecha.getTime() - 24 * 60 * MINUTE_MS)
        .toISOString()
        .slice(0, 10),
    );
    return previous
      ? { from: new Date(previous.getTime() + opened * MINUTE_MS), to }
      : null;
  }
  return { from, to };
}

/** Momento en que lo del ticket ya no estaba en la cámara. */
export function servedAt(window: { from: Date; to: Date }): Date {
  return new Date(
    Math.min(window.from.getTime() + SERVED_AFTER_MS, window.to.getTime()),
  );
}

/**
 * Pedidos que el TPV apuntó de más: a veces registra varias veces el mismo
 * plato sin anular las repetidas. Compara, por mesa y hora, lo pedido con lo
 * cobrado de un contador.
 *
 * Solo hay sobrante si algo de ese contador se cobró: una mesa sin cobrar pudo
 * comérselo. Los tickets de una cuenta dividida se suman, y lo que en otra mesa
 * se cobró sin pedir (cambio de mesa) se descuenta del sobrante de ese día.
 */
export function findOrderExcess(
  tickets: CounterTicket[],
  orders: TableOrder[],
): OrderExcess[] {
  const groups: CounterTicket[][] = [];
  for (const ticket of [...tickets].sort(
    (a, b) => a.from.getTime() - b.from.getTime(),
  )) {
    const group = groups.find(
      (g) =>
        g[0].mesa === ticket.mesa &&
        g.some(
          (t) => padFrom(ticket) <= padTo(t) && padFrom(t) <= padTo(ticket),
        ),
    );
    if (group) {
      group.push(ticket);
    } else {
      groups.push([ticket]);
    }
  }

  const missingByDay = new Map<string, number>();
  const found: (OrderExcess & { day: string })[] = [];
  for (const group of groups) {
    const start = Math.min(...group.map(padFrom));
    const end = Math.max(...group.map(padTo));
    const ordered = roundPortions(
      orders
        .filter(
          (o) =>
            o.mesa === group[0].mesa &&
            o.at.getTime() >= start &&
            o.at.getTime() <= end,
        )
        .reduce((sum, o) => sum + o.quantity, 0),
    );
    const charged = roundPortions(group.reduce((s, t) => s + t.charged, 0));
    const day = group[0].from.toISOString().slice(0, 10);
    const excess = roundPortions(ordered - charged);
    if (excess < 0) {
      missingByDay.set(day, (missingByDay.get(day) ?? 0) - excess);
    } else if (excess > 0 && charged > 0) {
      const ticketIds = group.map((t) => t.id);
      found.push({
        ticketId: Math.max(...ticketIds),
        ticketIds,
        mesa: group[0].mesa,
        from: group[0].from,
        ordered,
        charged,
        excess,
        day,
      });
    }
  }

  return found.flatMap(({ day, ...item }) => {
    const missing = missingByDay.get(day) ?? 0;
    const used = Math.min(missing, item.excess);
    missingByDay.set(day, missing - used);
    const excess = roundPortions(item.excess - used);
    return excess > 0 ? [{ ...item, excess }] : [];
  });
}

const padFrom = (t: CounterTicket) => t.from.getTime() - BEFORE_OPEN_MS;
const padTo = (t: CounterTicket) => t.to.getTime() + AFTER_CLOSE_MS;

function minutesOf(time: string | null): number | null {
  const match = time?.match(/^(\d{1,2}):(\d{2})$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}
