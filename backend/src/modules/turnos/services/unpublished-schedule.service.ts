import { Injectable } from "@nestjs/common";
import { ShiftStatus } from "@prisma/client";
import { PrismaService } from "../../../common/services/prisma.service";
import { localDate } from "../../check-in/services/workday-calculator";
import { ModulesService } from "../../modules/modules.service";
import { formatDate, parseDate } from "./absence-days.util";
import { localMinutesFrom } from "./plan-vs-actual.util";
import { addDays } from "./shift-time.util";

/** Día (0 = lunes) y minuto desde los que se recuerda publicar la semana siguiente. */
const REMINDER_WEEKDAY = 5;
const REMINDER_MINUTE = 12 * 60;

export interface UnpublishedWeek {
  locationId: string;
  locationName: string;
  timezone: string;
  /** Lunes de la semana (AAAA-MM-DD). */
  weekStart: string;
  isCurrentWeek: boolean;
  publishedShifts: number;
  draftShifts: number;
}

/** Semanas que toca tener publicadas: la actual y, desde el sábado a las 12:00, la siguiente. */
export function weeksToPublish(
  now: Date,
  timezone: string,
): { weekStart: string; isCurrentWeek: boolean }[] {
  const today = localDate(now, timezone);
  const weekday = (parseDate(today).getUTCDay() + 6) % 7;
  const monday = addDays(parseDate(today), -weekday);
  const weeks = [{ weekStart: formatDate(monday), isCurrentWeek: true }];
  if (
    weekday > REMINDER_WEEKDAY ||
    (weekday === REMINDER_WEEKDAY &&
      localMinutesFrom(now, timezone, today) >= REMINDER_MINUTE)
  ) {
    weeks.push({
      weekStart: formatDate(addDays(monday, 7)),
      isCurrentWeek: false,
    });
  }
  return weeks;
}

/**
 * Semanas sin publicar, por centro: sin turnos publicados o con borradores
 * por publicar. Mira los turnos y no el historial de publicaciones, porque
 * después de publicar se pueden añadir borradores. Nunca publica nada.
 */
@Injectable()
export class UnpublishedScheduleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly modules: ModulesService,
  ) {}

  async forTenant(
    tenantId: string,
    now: Date = new Date(),
  ): Promise<UnpublishedWeek[]> {
    if (!(await this.modules.isModuleEnabled(tenantId, "turnos"))) {
      return [];
    }
    const locations = await this.prisma.location.findMany({
      where: {
        tenantId,
        isActive: true,
        // Un almacén sin personal que fiche no tiene turnos que publicar.
        employeeLocations: {
          some: { employee: { isActive: true, punchEnabled: true } },
        },
      },
      select: { id: true, name: true, timezone: true },
      orderBy: { name: "asc" },
    });
    if (locations.length === 0) {
      return [];
    }
    const candidates = locations.flatMap((location) =>
      weeksToPublish(now, location.timezone).map((week) => ({
        ...week,
        locationId: location.id,
        locationName: location.name,
        timezone: location.timezone,
      })),
    );
    const starts = candidates.map((week) => week.weekStart).sort();
    const shifts = await this.prisma.shift.groupBy({
      by: ["locationId", "date", "status"],
      where: {
        tenantId,
        locationId: { in: locations.map((location) => location.id) },
        employeeId: { not: null },
        date: {
          gte: parseDate(starts[0]),
          lte: addDays(parseDate(starts[starts.length - 1]), 6),
        },
      },
      _count: { _all: true },
    });

    return candidates
      .map((week) => {
        const sunday = formatDate(addDays(parseDate(week.weekStart), 6));
        const count = (status: ShiftStatus) =>
          shifts
            .filter(
              (row) =>
                row.locationId === week.locationId &&
                row.status === status &&
                formatDate(row.date) >= week.weekStart &&
                formatDate(row.date) <= sunday,
            )
            .reduce((sum, row) => sum + row._count._all, 0);
        return {
          ...week,
          publishedShifts: count(ShiftStatus.PUBLISHED),
          draftShifts: count(ShiftStatus.DRAFT),
        };
      })
      .filter((week) => week.publishedShifts === 0 || week.draftShifts > 0);
  }
}
