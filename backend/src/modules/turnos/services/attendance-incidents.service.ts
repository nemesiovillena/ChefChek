import { Injectable } from "@nestjs/common";
import { AbsenceStatus, PunchType, ShiftStatus } from "@prisma/client";
import { PrismaService } from "../../../common/services/prisma.service";
import { AdjustmentsService } from "../../check-in/services/adjustments.service";
import { CheckInSettingsService } from "../../check-in/services/check-in-settings.service";
import { loadEffectivePunches } from "../../check-in/services/effective-punches";
import { localDate } from "../../check-in/services/workday-calculator";
import { fullName } from "../../check-in/services/workdays.service";
import { ModulesService } from "../../modules/modules.service";
import { eachDay, formatDate, parseDate } from "./absence-days.util";
import {
  AttendanceIncident,
  detectAttendanceIncidents,
} from "./attendance-incidents.util";
import { addDays } from "./shift-time.util";

/** Cuántos días hacia atrás se buscan incidencias (hoy incluido). */
export const INCIDENT_LOOKBACK_DAYS = 31;
/** Días de más que se leen para no partir una jornada al inicio del periodo. */
const MARGIN_DAYS = 4;
const DEFAULT_TIMEZONE = "Europe/Madrid";

export interface TeamAttendanceIncident extends AttendanceIncident {
  employeeId: string;
  employeeName: string;
  /** Ya hay una corrección pedida, sin resolver, que afecta a esta incidencia. */
  pendingCorrection: boolean;
  /** Fichajes implicados, en orden: para revisarla sin abrir la jornada. */
  punches: { type: PunchType; occurredAt: Date }[];
  /** Zona horaria del centro de la persona, para enseñar las horas. */
  timezone: string;
}

/**
 * Incidencias de fichaje de todo el equipo, calculadas al vuelo: no se guarda
 * nada y al corregir el fichaje, el turno o la ausencia dejan de salir. Son
 * datos personales: solo para gerencia.
 */
@Injectable()
export class AttendanceIncidentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: CheckInSettingsService,
    private readonly adjustments: AdjustmentsService,
    private readonly modules: ModulesService,
  ) {}

  /** De la más reciente a la más antigua. Las consultas no crecen con la plantilla. */
  async forTeam(
    tenantId: string,
    now: Date = new Date(),
  ): Promise<TeamAttendanceIncident[]> {
    const employees = await this.prisma.employee.findMany({
      where: { tenantId, isActive: true, punchEnabled: true },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        hireDate: true,
        defaultLocation: { select: { timezone: true } },
      },
    });
    if (employees.length === 0) {
      return [];
    }
    const employeeIds = employees.map((e) => e.id);
    const today = parseDate(formatDate(now));
    const from = addDays(today, 1 - INCIDENT_LOOKBACK_DAYS);
    const readFrom = addDays(from, -MARGIN_DAYS);
    const readTo = addDays(today, 2);

    const [settings, usesShifts] = await Promise.all([
      this.settings.get(tenantId),
      this.modules.isModuleEnabled(tenantId, "turnos"),
    ]);
    const [punches, shifts, absences, requested] = await Promise.all([
      loadEffectivePunches(this.prisma, tenantId, employeeIds, readFrom),
      usesShifts
        ? this.prisma.shift.findMany({
            where: {
              tenantId,
              status: ShiftStatus.PUBLISHED,
              employeeId: { in: employeeIds },
              date: { gte: readFrom, lte: readTo },
            },
            select: {
              employeeId: true,
              date: true,
              startTime: true,
              endTime: true,
              locationId: true,
            },
          })
        : [],
      usesShifts
        ? this.prisma.absence.findMany({
            where: {
              tenantId,
              status: AbsenceStatus.APPROVED,
              employeeId: { in: employeeIds },
              startDate: { lte: readTo },
              endDate: { gte: readFrom },
            },
            select: {
              employeeId: true,
              startDate: true,
              endDate: true,
              halfDay: true,
            },
          })
        : [],
      this.adjustments.list(tenantId, { onlyPending: true }),
    ]);

    return employees
      .flatMap((employee) => {
        const timezone = employee.defaultLocation?.timezone ?? DEFAULT_TIMEZONE;
        const hiredOn = employee.hireDate && formatDate(employee.hireDate);
        const firstDay = formatDate(from);
        const pending = requested.filter((a) => a.employeeId === employee.id);
        return detectAttendanceIncidents({
          timezone,
          from: hiredOn && hiredOn > firstDay ? hiredOn : firstDay,
          punches: punches.get(employee.id) ?? [],
          shifts: shifts
            .filter((shift) => shift.employeeId === employee.id)
            .map((shift) => ({ ...shift, date: formatDate(shift.date) })),
          absences: absences
            .filter((absence) => absence.employeeId === employee.id)
            .flatMap((absence) =>
              eachDay(absence.startDate, absence.endDate).map((day) => ({
                date: formatDate(day),
                halfDay: absence.halfDay,
              })),
            ),
          exitAlertMinutes: settings.exitAlertMinutes,
          now,
        }).map((incident) => ({
          ...incident,
          employeeId: employee.id,
          employeeName: fullName(employee),
          timezone,
          punches: (punches.get(employee.id) ?? [])
            .filter((punch) => incident.punchIds.includes(punch.id))
            .map(({ type, occurredAt }) => ({ type, occurredAt })),
          pendingCorrection: pending.some(
            (a) =>
              (a.targetPunchId !== null &&
                incident.punchIds.includes(a.targetPunchId)) ||
              (a.occurredAt !== null &&
                localDate(a.occurredAt, timezone) === incident.date),
          ),
        }));
      })
      .sort((a, b) => b.since.getTime() - a.since.getTime());
  }
}
