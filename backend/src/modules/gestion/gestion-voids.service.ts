import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import { DateRange, assertRange } from "./gestion-period.util";
import { cents, inRange } from "./gestion-sql.util";

/** Línea anulada en el TPV, con lo que se cobró después del mismo producto en el ticket. */
export interface VoidLine {
  ticketId: number;
  line: number;
  openedAt: string | null;
  table: string | null;
  waiter: string | null;
  name: string;
  units: number;
  total: number;
  /** Unidades cobradas del mismo producto en ese ticket; null si no se volvió a marcar. */
  chargedUnits: number | null;
}

export interface VoidsTotals {
  total: number;
  lines: number;
}

export interface VoidsSummary {
  range: DateRange;
  totals: VoidsTotals;
  /** Se anuló y se volvió a marcar el mismo producto: suele ser un error de tecleo. */
  corrected: VoidsTotals;
  /** Se anuló y no se volvió a marcar: no se cobró. */
  removed: VoidsTotals;
  waiters: (VoidsTotals & { name: string })[];
  /** Días con anulaciones, del más reciente al más antiguo. */
  days: (VoidsTotals & { date: string; items: VoidLine[] })[];
}

export interface VoidRow {
  date: string;
  ticket_id: number;
  line: number;
  opened_at: string | null;
  mesa: string | null;
  waiter: string | null;
  name: string;
  units: number;
  total: number;
  charged_units: number | null;
}

const NO_WAITER = "Sin camarero";

const add = (t: VoidsTotals, amount: number) => {
  t.total += amount;
  t.lines += 1;
};
const rounded = <T extends VoidsTotals>(t: T): T => ({
  ...t,
  total: cents(t.total),
});

/** Agrupa las filas (ya ordenadas por día descendente) en el resumen de la pestaña. */
export function summarizeVoids(
  range: DateRange,
  rows: VoidRow[],
): VoidsSummary {
  const totals = { total: 0, lines: 0 };
  const corrected = { total: 0, lines: 0 };
  const removed = { total: 0, lines: 0 };
  const waiters = new Map<string, VoidsTotals>();
  const days: VoidsSummary["days"] = [];
  for (const r of rows) {
    add(totals, r.total);
    add(r.charged_units === null ? removed : corrected, r.total);
    const name = r.waiter ?? NO_WAITER;
    const w = waiters.get(name) ?? { total: 0, lines: 0 };
    add(w, r.total);
    waiters.set(name, w);
    let day = days[days.length - 1];
    if (day?.date !== r.date) {
      day = { date: r.date, total: 0, lines: 0, items: [] };
      days.push(day);
    }
    add(day, r.total);
    day.items.push({
      ticketId: r.ticket_id,
      line: r.line,
      openedAt: r.opened_at,
      table: r.mesa,
      waiter: r.waiter,
      name: r.name,
      units: r.units,
      total: cents(r.total),
      chargedUnits: r.charged_units,
    });
  }
  return {
    range,
    totals: rounded(totals),
    corrected: rounded(corrected),
    removed: rounded(removed),
    waiters: [...waiters.entries()]
      .map(([name, t]) => rounded({ name, ...t }))
      .sort((a, b) => b.total - a.total),
    days: days.map(rounded),
  };
}

/** Lo anulado en el TPV en un periodo, línea a línea (pestaña «Anulaciones»). */
@Injectable()
export class GestionVoidsService {
  constructor(private readonly prisma: PrismaService) {}

  async summary(tenantId: string, range: DateRange): Promise<VoidsSummary> {
    assertRange(range);
    // Mismo importe que la tarjeta «Anulado» del Panel (base + IVA). Sin las
    // líneas sin importe: son tickets que Cuiner renumeró y ya no existen (0 €).
    const rows = await this.prisma.$queryRaw<VoidRow[]>`
      SELECT to_char(s.fecha, 'YYYY-MM-DD') AS date, s."idVentasCab" AS ticket_id, s.linea AS line,
        ct."openedAt" AS opened_at, ct.mesa,
        CASE WHEN ct.camarero IS NULL THEN NULL ELSE COALESCE(w.name, 'Camarero ' || ct.camarero) END AS waiter,
        COALESCE(d.nombre, s.producto) AS name, s.unidades::float8 AS units,
        (COALESCE(s.base, 0) + COALESCE(s.impuesto, 0))::float8 AS total,
        (SELECT SUM(x.unidades) FROM cuiner_sale_lines x
          WHERE x."tenantId" = s."tenantId" AND x."idVentasCab" = s."idVentasCab"
            AND x.tipo = s.tipo AND x.producto = s.producto AND NOT x.anulada)::float8 AS charged_units
      FROM cuiner_sale_lines s
      LEFT JOIN cuiner_tickets ct ON ct."tenantId" = s."tenantId" AND ct."idVentasCab" = s."idVentasCab"
      LEFT JOIN cuiner_waiters w ON w."tenantId" = ct."tenantId" AND w.code = ct.camarero
      LEFT JOIN cuiner_dishes d ON d."tenantId" = s."tenantId" AND d.tipo = s.tipo AND d.producto = s.producto
      WHERE ${inRange(tenantId, range)} AND s.anulada AND s.base IS NOT NULL
      ORDER BY s.fecha DESC, ct."openedAt" NULLS LAST, s."idVentasCab", s.linea`;
    return summarizeVoids(range, rows);
  }
}
