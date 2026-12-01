import { Injectable } from "@nestjs/common";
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
  ) {}

  async getOverview(tenantId: string, now: Date = new Date()) {
    const [incidents, requests, reviewPunches, unpublishedWeeks] =
      await Promise.all([
        this.attendance.forTeam(tenantId, now),
        this.adjustments.list(tenantId, { onlyPending: true }),
        this.punches.listForReview(tenantId),
        this.schedule.forTenant(tenantId, now),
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
    const toFix = visible.filter(
      (incident) => !incident.ongoing && incident.type !== "RETRASO",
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
}
