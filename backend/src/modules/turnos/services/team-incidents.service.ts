import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../../common/services/prisma.service";
import { AdjustmentsService } from "../../check-in/services/adjustments.service";
import { PunchService } from "../../check-in/services/punch.service";
import {
  AttendanceIncidentsService,
  TeamAttendanceIncident,
} from "./attendance-incidents.service";
import { UnpublishedScheduleService } from "./unpublished-schedule.service";

/**
 * Todo lo que gerencia tiene que mirar del personal, en una sola respuesta:
 * lo que pasa ahora, lo que hay que corregir y lo que hay que aprobar.
 */
@Injectable()
export class TeamIncidentsService {
  constructor(
    private readonly attendance: AttendanceIncidentsService,
    private readonly adjustments: AdjustmentsService,
    private readonly punches: PunchService,
    private readonly schedule: UnpublishedScheduleService,
    private readonly prisma: PrismaService,
  ) {}

  async getOverview(tenantId: string, now: Date = new Date()) {
    const [incidents, requests, reviewPunches, unpublishedWeeks, reviewed] =
      await Promise.all([
        this.attendance.forTeam(tenantId, now),
        this.adjustments.list(tenantId, { onlyPending: true }),
        this.punches.listForReview(tenantId),
        this.schedule.forTenant(tenantId, now),
        this.reviewedKeys(tenantId),
      ]);

    // Un fichaje que no encaja ya sale en «por aprobar» si está a revisar.
    const underReview = new Set(reviewPunches.map((punch) => punch.id));
    const visible = incidents.filter(
      (incident) =>
        incident.type !== "SECUENCIA" ||
        !incident.punchIds.some((id) => underReview.has(id)),
    );
    const current = visible.filter((incident) => incident.ongoing);
    // Un retraso pasado no tiene nada que corregir.
    // Lo que gerencia ya dio por bueno no tiene nada que corregir.
    const toFix = visible.filter(
      (incident) =>
        !incident.ongoing &&
        incident.type !== "RETRASO" &&
        !reviewed.has(reviewKey(incident)),
    );

    // Lo que ya tiene una corrección pedida se cuenta como solicitud.
    const actionable = [...current, ...toFix].filter(
      (incident) => incident.type !== "RETRASO" && !incident.pendingCorrection,
    );
    const count = (...types: TeamAttendanceIncident["type"][]) =>
      actionable.filter((incident) => types.includes(incident.type)).length;
    const missingEntry = count("SIN_ENTRADA");
    const missingExit = count("SALIDA_PENDIENTE");
    const toApprove = requests.length + reviewPunches.length;
    return {
      current,
      toFix,
      requests,
      reviewPunches,
      unpublishedWeeks,
      counts: {
        missingEntry,
        missingExit,
        other: actionable.length - missingEntry - missingExit,
        toApprove,
        unpublishedWeeks: unpublishedWeeks.length,
        /** Retrasos en curso: informan, no suman en el total. */
        late: current.filter((incident) => incident.type === "RETRASO").length,
        total: actionable.length + toApprove + unpublishedWeeks.length,
      },
    };
  }

  /**
   * Da por buena una incidencia de «Por corregir»: deja de salir en la lista y
   * de contar. Solo vale para una que esté ahí ahora mismo.
   */
  async markReviewed(
    tenantId: string,
    userId: string,
    employeeId: string,
    key: string,
    now: Date = new Date(),
  ): Promise<void> {
    const { toFix } = await this.getOverview(tenantId, now);
    const incidentKey = `${employeeId}:${key}`;
    if (!toFix.some((incident) => reviewKey(incident) === incidentKey)) {
      throw new NotFoundException(
        "Esta incidencia ya no está en la lista. Recarga la página.",
      );
    }
    await this.prisma.attendanceIncidentReview.upsert({
      where: { tenantId_incidentKey: { tenantId, incidentKey } },
      create: { tenantId, incidentKey, reviewedById: userId },
      update: {},
    });
  }

  private async reviewedKeys(tenantId: string): Promise<Set<string>> {
    const rows = await this.prisma.attendanceIncidentReview.findMany({
      where: { tenantId },
      select: { incidentKey: true },
    });
    return new Set(rows.map((row) => row.incidentKey));
  }
}

function reviewKey(incident: TeamAttendanceIncident): string {
  return `${incident.employeeId}:${incident.key}`;
}
