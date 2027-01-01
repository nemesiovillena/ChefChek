import { Injectable } from "@nestjs/common";
import ExcelJS from "exceljs";
import { PDF_FONT, createPdfDocument } from "../../../common/pdf/pdf-document";
import { IntegrityResult } from "./integrity.service";
import { WorkdayReport } from "./report.service";

const PUNCH_LABELS: Record<string, string> = {
  IN: "Entrada",
  OUT: "Salida",
  BREAK_START: "Inicio de pausa",
  BREAK_END: "Fin de pausa",
};
const INCIDENCE_LABELS: Record<string, string> = {
  SIN_SALIDA: "Falta fichar la salida",
  SECUENCIA: "Fichajes que no encajan",
};
const KIND_LABELS: Record<string, string> = {
  ADD: "Fichaje añadido",
  VOID: "Fichaje anulado",
  REPLACE: "Fichaje sustituido",
  CONFIRM: "Fichaje dado por bueno",
};

const time = (instant: Date, timezone: string) =>
  new Intl.DateTimeFormat("es-ES", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(instant);
const dateTime = (instant: Date, timezone: string) =>
  new Intl.DateTimeFormat("es-ES", {
    timeZone: timezone,
    dateStyle: "short",
    timeStyle: "short",
  }).format(instant);
/** "2026-10-05" -> "05/10/2026" */
const dayLabel = (date: string) => date.split("-").reverse().join("/");
/** 510 -> "8:30" */
// Null solo llega en jornada pactada / exceso cuando la ficha no tiene horas.
const hhmm = (minutes: number | null) =>
  minutes === null
    ? "Sin pactar"
    : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;

/** 558 -> "+9:18", -51 -> "-0:51" */
const signedHhmm = (minutes: number | null) => {
  if (minutes === null) {
    return "Sin pactar";
  }
  const sign = minutes > 0 ? "+" : minutes < 0 ? "-" : "";
  return `${sign}${hhmm(Math.abs(minutes))}`;
};

type ReportDay = WorkdayReport["days"][number];
type ReportAbsence = WorkdayReport["absences"][number];

/** Una fila del registro: un día con fichajes, con ausencia o con las dos cosas. */
interface ReportLine {
  date: string;
  day?: ReportDay;
  absence?: ReportAbsence;
}

/** Días con fichajes y días de ausencia, juntos y por fecha. */
function reportLines(report: WorkdayReport): ReportLine[] {
  const byDate = new Map<string, ReportLine>();
  for (const day of report.days) {
    byDate.set(day.date, { date: day.date, day });
  }
  for (const absence of report.absences) {
    const line = byDate.get(absence.date) ?? { date: absence.date };
    byDate.set(absence.date, { ...line, absence });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

const absenceLabel = (absence: ReportAbsence) =>
  `${absence.typeName}${absence.halfDay ? " (media jornada)" : ""}`;

/** 2 -> "2", 1.5 -> "1,5" */
const daysLabel = (days: number) => String(days).replace(".", ",");

const workSegments = (day: ReportDay, timezone: string) =>
  day.segments
    .filter((segment) => segment.kind === "WORK")
    .map(
      (segment) =>
        `${time(segment.start, timezone)}-${time(segment.end, timezone)}`,
    )
    .join("  ");

const dayNotes = ({ day, absence }: ReportLine) =>
  [
    absence ? absenceLabel(absence) : "",
    ...(day?.incidences ?? []).map((code) => INCIDENCE_LABELS[code] ?? code),
    day?.open ? "Jornada en curso" : "",
    day?.punches.some((p) => p.origin === "ADJUSTMENT" || p.voided)
      ? "Con correcciones"
      : "",
  ]
    .filter(Boolean)
    .join("; ");

const COLUMNS = [
  "Empresa",
  "CIF",
  "Centro",
  "Empleado",
  "DNI/NIE",
  "N.º Seguridad Social",
  "Fecha",
  "Tramos (entrada-salida)",
  "Horas trabajadas",
  "Pausas",
  "Observaciones",
];

function rows(report: WorkdayReport): (string | number)[][] {
  return reportLines(report).map((line) => [
    report.company.name,
    report.company.taxId ?? "",
    report.center ?? "",
    report.employee.name,
    report.employee.nationalId ?? "",
    report.employee.socialSecurityNumber ?? "",
    dayLabel(line.date),
    line.day ? workSegments(line.day, report.timezone) : "",
    hhmm(line.day?.workedMinutes ?? 0),
    hhmm(line.day?.breakMinutes ?? 0),
    dayNotes(line),
  ]);
}

/**
 * Exportadores del registro de jornada. Todos parten de WorkdayReport; no
 * calculan nada. Formatos: PDF (para entregar o firmar), Excel y CSV (para
 * tratar los datos).
 */
@Injectable()
export class ReportExportService {
  /** CSV con separador ";" y BOM: se abre bien en Excel en español. */
  toCsv(reports: WorkdayReport[]): Buffer {
    const escape = (value: string | number) => {
      // Un texto que empieza por =, +, - o @ lo ejecutaría Excel como fórmula.
      const text =
        typeof value === "string" && /^[=+\-@\t\r]/.test(value)
          ? `'${value}`
          : String(value);
      return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    };
    const lines = [COLUMNS, ...reports.flatMap(rows)].map((row) =>
      row.map(escape).join(";"),
    );
    return Buffer.from(`﻿${lines.join("\r\n")}\r\n`, "utf8");
  }

  async toXlsx(reports: WorkdayReport[]): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    workbook.created = new Date();

    const daily = workbook.addWorksheet("Registro diario");
    daily.addRow(COLUMNS).font = { bold: true };
    reports.flatMap(rows).forEach((row) => daily.addRow(row));
    daily.columns.forEach((column, index) => {
      column.width = [28, 14, 20, 28, 14, 20, 12, 34, 16, 10, 40][index];
    });
    daily.views = [{ state: "frozen", ySplit: 1 }];

    const summary = workbook.addWorksheet("Resumen");
    summary.addRow([
      "Empleado",
      "DNI/NIE",
      "Periodo",
      "Días trabajados",
      "Horas trabajadas",
      "Horas pactadas",
      "Horas de más o de menos",
      "Días con incidencia",
      "Días de ausencia",
      "Hoja aprobada",
      "Conformidad del empleado",
    ]).font = { bold: true };
    for (const report of reports) {
      summary.addRow([
        report.employee.name,
        report.employee.nationalId ?? "",
        report.period.label,
        report.totals.daysWorked,
        hhmm(report.totals.workedMinutes),
        hhmm(report.totals.expectedMinutes),
        signedHhmm(report.totals.overtimeMinutes),
        report.totals.incidenceCount,
        report.totals.absenceDays,
        report.approval
          ? `v${report.approval.version} · ${report.approval.approvedByName}`
          : "No",
        report.approval?.acknowledgedAt
          ? dateTime(report.approval.acknowledgedAt, report.timezone)
          : "No",
      ]);
    }
    summary.columns.forEach((column) => (column.width = 22));

    const weekly = workbook.addWorksheet("Semanas");
    weekly.addRow([
      "Empleado",
      "Desde",
      "Hasta",
      "Horas trabajadas",
      "Horas pactadas",
      "Horas de más o de menos",
    ]).font = { bold: true };
    for (const report of reports) {
      for (const week of report.weeks) {
        weekly.addRow([
          report.employee.name,
          dayLabel(week.from),
          dayLabel(week.to),
          hhmm(week.workedMinutes),
          hhmm(week.expectedMinutes),
          signedHhmm(week.balanceMinutes),
        ]);
      }
    }
    weekly.columns.forEach((column) => (column.width = 24));

    const corrections = workbook.addWorksheet("Correcciones");
    corrections.addRow([
      "Empleado",
      "Corrección",
      "Fichaje",
      "Motivo",
      "Solicitada por",
      "Fecha de solicitud",
      "Decisión",
      "Decidida por",
      "Nota",
    ]).font = { bold: true };
    for (const report of reports) {
      for (const c of report.corrections) {
        corrections.addRow([
          report.employee.name,
          KIND_LABELS[c.kind] ?? c.kind,
          c.type && c.occurredAt
            ? `${PUNCH_LABELS[c.type]} ${dateTime(c.occurredAt, report.timezone)}`
            : "",
          c.reason,
          c.requestedByName,
          dateTime(c.createdAt, report.timezone),
          c.decision
            ? c.decision.status === "APPROVED"
              ? "Aprobada"
              : "Rechazada"
            : "Pendiente",
          c.decision?.decidedByName ?? "",
          c.decision?.note ?? "",
        ]);
      }
    }
    corrections.columns.forEach((column) => (column.width = 24));

    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

  /** Un PDF con el registro de cada persona, empezando cada una en página nueva. */
  toPdf(reports: WorkdayReport[], integrity: IntegrityResult): Promise<Buffer> {
    const doc = createPdfDocument({
      size: "A4",
      margin: 40,
      bufferPages: true,
    });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    const done = new Promise<Buffer>((resolve) =>
      doc.on("end", () => resolve(Buffer.concat(chunks))),
    );

    if (reports.length === 0) {
      doc.fontSize(12).text("No hay fichajes en el periodo solicitado.");
    }
    reports.forEach((report, index) => {
      if (index > 0) {
        doc.addPage();
      }
      this.renderReport(doc, report);
    });

    // Pie en todas las páginas: huella de integridad y numeración.
    const range = doc.bufferedPageRange();
    const generated = new Intl.DateTimeFormat("es-ES", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: reports[0]?.timezone ?? "Europe/Madrid",
    }).format(new Date());
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(range.start + i);
      // El pie va por debajo del margen inferior: sin anularlo, pdfkit lo
      // consideraría desbordamiento y añadiría una página en blanco.
      doc.page.margins.bottom = 0;
      const footer = [
        `Generado el ${generated}`,
        integrity.ok
          ? `Registro íntegro (${integrity.checked} fichajes). Huella: ${(integrity.lastHash ?? "-").slice(0, 16)}`
          : `ATENCIÓN: la verificación de integridad falla en el fichaje n.º ${integrity.brokenAtSeq}`,
        `Página ${i + 1} de ${range.count}`,
      ].join("   ·   ");
      doc
        .fontSize(7)
        .fillColor("#555555")
        .text(footer, 40, doc.page.height - 32, {
          width: doc.page.width - 80,
          align: "center",
          lineBreak: false,
        })
        .fillColor("#000000");
    }
    doc.end();
    return done;
  }

  /** Horas de más o de menos de cada semana y su suma. */
  private renderWeeks(
    doc: PDFKit.PDFDocument,
    report: WorkdayReport,
    ensure: (height: number) => void,
  ) {
    doc.moveDown(0.6);
    // Título, explicación y total, más una línea por semana.
    ensure(50 + report.weeks.length * 12);
    doc.font(PDF_FONT.bold).text("Horas por semanas");
    doc.font(PDF_FONT.regular);
    if (report.weeks.length === 0) {
      doc.text(`Ninguna semana terminada con horas ${report.period.ofThe}.`);
      return;
    }
    for (const week of report.weeks) {
      const range = `Del ${dayLabel(week.from)} al ${dayLabel(week.to)}`;
      doc.text(
        week.expectedMinutes === null
          ? `${range}: ${hhmm(week.workedMinutes)} trabajadas`
          : `${range}: ${hhmm(week.workedMinutes)} trabajadas de ${hhmm(week.expectedMinutes)} pactadas (${signedHhmm(week.balanceMinutes)})`,
      );
    }
    doc
      .font(PDF_FONT.bold)
      .text(`Horas de más o de menos ${report.period.ofThe}: `, {
        continued: true,
      })
      .font(PDF_FONT.regular)
      .text(signedHhmm(report.totals.overtimeMinutes));
    doc
      .fontSize(8)
      .text(
        "De una semana partida solo cuentan los días de este periodo. Sus horas pactadas se reparten según los turnos planificados.",
      )
      .fontSize(9);
  }

  private renderReport(doc: PDFKit.PDFDocument, report: WorkdayReport) {
    const left = 40;
    const width = doc.page.width - 80;
    const bottom = doc.page.height - 50;
    const ensure = (height: number) => {
      if (doc.y + height > bottom) {
        doc.addPage();
      }
    };

    doc
      .fontSize(14)
      .font(PDF_FONT.bold)
      .text("Registro diario de jornada", left, 40);
    doc
      .fontSize(9)
      .font(PDF_FONT.regular)
      .text(
        `${report.period.label} · Art. 34.9 del Estatuto de los Trabajadores`,
      );
    doc.moveDown(0.6);

    const field = (label: string, value: string | null) =>
      doc
        .font(PDF_FONT.bold)
        .text(`${label}: `, { continued: true })
        .font(PDF_FONT.regular)
        .text(value || "—");
    field(
      "Empresa",
      [
        report.company.name,
        report.company.taxId && `CIF ${report.company.taxId}`,
      ]
        .filter(Boolean)
        .join(" · "),
    );
    field(
      "Centro de trabajo",
      [report.center, report.company.address].filter(Boolean).join(" · "),
    );
    field(
      "Persona trabajadora",
      [
        report.employee.name,
        report.employee.nationalId && `DNI/NIE ${report.employee.nationalId}`,
        report.employee.socialSecurityNumber &&
          `N.º SS ${report.employee.socialSecurityNumber}`,
      ]
        .filter(Boolean)
        .join(" · "),
    );
    field(
      "Puesto y jornada pactada",
      [
        report.employee.jobTitle,
        report.employee.weeklyHours === null
          ? "horas sin pactar"
          : `${report.employee.weeklyHours} h semanales`,
      ]
        .filter(Boolean)
        .join(" · "),
    );
    doc.moveDown(0.6);

    // Tabla de días
    const cols = [
      { title: "Día", width: 62 },
      { title: "Entradas y salidas", width: 190 },
      { title: "Pausas", width: 45 },
      { title: "Total", width: 45 },
      { title: "Observaciones", width: width - 342 },
    ];
    const drawRow = (cells: string[], bold = false) => {
      doc.font(bold ? PDF_FONT.bold : PDF_FONT.regular).fontSize(8.5);
      const heights = cells.map((cell, i) =>
        doc.heightOfString(cell, { width: cols[i].width - 6 }),
      );
      const rowHeight = Math.max(...heights) + 6;
      ensure(rowHeight);
      const y = doc.y;
      let x = left;
      cells.forEach((cell, i) => {
        doc.text(cell, x + 3, y + 3, { width: cols[i].width - 6 });
        x += cols[i].width;
      });
      doc
        .moveTo(left, y + rowHeight)
        .lineTo(left + width, y + rowHeight)
        .lineWidth(0.3)
        .strokeColor("#999999")
        .stroke();
      doc.x = left;
      doc.y = y + rowHeight;
    };
    drawRow(
      cols.map((c) => c.title),
      true,
    );
    const lines = reportLines(report);
    for (const line of lines) {
      const { day } = line;
      drawRow([
        dayLabel(line.date),
        (day && workSegments(day, report.timezone)) || "—",
        day && day.breakMinutes > 0 ? hhmm(day.breakMinutes) : "",
        day?.open ? "en curso" : hhmm(day?.workedMinutes ?? 0),
        dayNotes(line),
      ]);
    }
    if (lines.length === 0) {
      drawRow([
        "",
        `Sin fichajes ${report.period.kind === "range" ? "en estas fechas" : "este mes"}`,
        "",
        "",
        "",
      ]);
    }

    doc.moveDown(0.8).fontSize(9);
    ensure(60);
    field("Días trabajados", String(report.totals.daysWorked));
    field("Total de horas trabajadas", hhmm(report.totals.workedMinutes));
    if (report.totals.absenceDays > 0) {
      field(
        "Días de ausencia (vacaciones, bajas y permisos)",
        daysLabel(report.totals.absenceDays),
      );
    }
    if (report.totals.incidenceCount > 0) {
      field(
        "Días con incidencia sin resolver",
        String(report.totals.incidenceCount),
      );
    }

    this.renderWeeks(doc, report, ensure);

    if (report.corrections.length > 0) {
      doc.moveDown(0.6);
      ensure(40);
      doc.font(PDF_FONT.bold).text(`Correcciones ${report.period.ofThe}`);
      doc.font(PDF_FONT.regular).fontSize(8);
      for (const c of report.corrections) {
        const what =
          c.type && c.occurredAt
            ? ` (${PUNCH_LABELS[c.type]} ${dateTime(c.occurredAt, report.timezone)})`
            : "";
        const decision = c.decision
          ? `${c.decision.status === "APPROVED" ? "Aprobada" : "Rechazada"} por ${c.decision.decidedByName} el ${dateTime(c.decision.decidedAt, report.timezone)}${c.decision.note ? `. ${c.decision.note}` : ""}`
          : "Pendiente de decisión";
        const line = `• ${KIND_LABELS[c.kind] ?? c.kind}${what}. Motivo: ${c.reason}. Solicitada por ${c.requestedByName} el ${dateTime(c.createdAt, report.timezone)}. ${decision}.`;
        ensure(doc.heightOfString(line, { width }) + 2);
        doc.text(line, left, doc.y, { width });
      }
      doc.fontSize(9);
    }

    doc.moveDown(0.8);
    ensure(90);
    doc
      .font(PDF_FONT.regular)
      .fontSize(8.5)
      .text(
        report.approval
          ? `Hoja aprobada (versión ${report.approval.version}) por ${report.approval.approvedByName} el ${dateTime(report.approval.approvedAt, report.timezone)}. ` +
              (report.approval.acknowledgedAt
                ? `Conformidad de la persona trabajadora registrada el ${dateTime(report.approval.acknowledgedAt, report.timezone)}.`
                : "Sin conformidad registrada de la persona trabajadora.")
          : report.period.kind === "range"
            ? "Informe por fechas: la hoja se aprueba por meses; los datos pueden cambiar si se registran correcciones."
            : "Mes sin aprobar: los datos pueden cambiar si se registran correcciones.",
        left,
        doc.y,
        { width },
      );
    doc.moveDown(2.5);
    const y = doc.y;
    doc.fontSize(8.5);
    doc.text("Firma de la empresa", left, y, { width: width / 2 - 10 });
    doc.text("Firma de la persona trabajadora", left + width / 2 + 10, y, {
      width: width / 2 - 10,
    });
    doc
      .moveTo(left, y - 6)
      .lineTo(left + width / 2 - 20, y - 6)
      .moveTo(left + width / 2 + 10, y - 6)
      .lineTo(left + width - 10, y - 6)
      .lineWidth(0.5)
      .strokeColor("#000000")
      .stroke();
  }
}
