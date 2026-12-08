import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../../common/services/prisma.service";
import {
  NotificationsService,
  SICTED_CLOSED_DAY_PUNCH_ALERT_TYPE,
} from "../../core/notifications.service";
import { ModulesService } from "../../modules/modules.service";
import { ChecklistConsumerModule } from "../dto/checklist-template.dto";
import { isClosedDay } from "../util/checklist-closure-calendar.util";
import {
  checklistWorkdayInstant,
  computePeriodKey,
} from "../util/checklist-period.util";
import { ChecklistClosureCalendarService } from "./checklist-closure-calendar.service";
import { ChecklistRunService } from "./checklist-run.service";

/**
 * Motivo que marca la excepción creada con «Hoy abrimos». Distingue la
 * apertura improvisada (se puede deshacer desde las hojas) de la que se
 * planificó en Configuración, que solo se quita desde allí.
 */
export const OPENED_FROM_TODAY_REASON = "Abierto desde Hojas de hoy";

export interface ChecklistTodayStatus {
  /** Jornada de hoy, 'YYYY-MM-DD' (cambia a las 03:00). */
  day: string;
  /** El local cierra hoy según el calendario: no hay hojas. */
  closed: boolean;
  /** Apertura improvisada de hoy con «Hoy abrimos», si la hay. */
  openedToday: { openedByName: string; openedAt: Date } | null;
  /** Deshacer solo mientras nadie haya marcado nada en las hojas de hoy. */
  canUndo: boolean;
}

/**
 * Abrir el local un día de cierre sin pasar por Configuración: desde las
 * hojas de hoy cualquiera lo marca (queda quién) y, si alguien ficha la
 * entrada sin que se haya marcado, se avisa a los encargados.
 */
@Injectable()
export class ChecklistOpenTodayService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly closureCalendar: ChecklistClosureCalendarService,
    private readonly runs: ChecklistRunService,
    private readonly notifications: NotificationsService,
    private readonly modulesService: ModulesService,
  ) {}

  async getStatus(
    tenantId: string,
    now: Date = new Date(),
  ): Promise<ChecklistTodayStatus> {
    const day = this.todayKey(now);
    const [calendar, opening] = await Promise.all([
      this.closureCalendar.load(tenantId),
      this.findOpening(tenantId, day),
    ]);
    const canUndo =
      opening !== null && !(await this.hasEntriesOnDay(tenantId, day));
    return {
      day,
      closed: isClosedDay(day, calendar),
      openedToday: opening
        ? { openedByName: opening.createdByName, openedAt: opening.createdAt }
        : null,
      canUndo,
    };
  }

  /**
   * Abre hoy y genera sus hojas. Si hoy ya se abre (por calendario o porque
   * otro se adelantó), no crea nada: dos pulsaciones a la vez no duplican.
   */
  async openToday(
    tenantId: string,
    module: ChecklistConsumerModule,
    sessionUserId: string,
    performedByUserId: string | undefined,
    now: Date = new Date(),
  ): Promise<ChecklistTodayStatus> {
    const day = this.todayKey(now);
    const calendar = await this.closureCalendar.load(tenantId);
    if (isClosedDay(day, calendar)) {
      const performer = await this.runs.resolvePerformer(
        tenantId,
        sessionUserId,
        performedByUserId,
      );
      await this.prisma.tenantCalendarException.create({
        data: {
          tenantId,
          kind: "OPEN",
          fromDay: day,
          toDay: day,
          reason: OPENED_FROM_TODAY_REASON,
          createdByName: performer.name,
        },
      });
    }
    await this.runs.ensureRunsForToday(tenantId, module, now);
    return this.getStatus(tenantId, now);
  }

  /**
   * Quita la apertura de hoy. Las hojas ya generadas no se borran (son
   * evidencia inalterable): al cerrarse por la noche caen en «vencidas de
   * días de cierre», que se justifican en bloque.
   */
  async undoOpenToday(
    tenantId: string,
    now: Date = new Date(),
  ): Promise<ChecklistTodayStatus> {
    const day = this.todayKey(now);
    const opening = await this.findOpening(tenantId, day);
    if (!opening) {
      throw new NotFoundException("Hoy no se ha abierto desde las hojas");
    }
    if (await this.hasEntriesOnDay(tenantId, day)) {
      throw new ConflictException(
        "Ya hay tareas marcadas hoy: no se puede deshacer la apertura",
      );
    }
    // Todas las de hoy: dos pulsaciones a la vez pudieron crear dos.
    await this.prisma.tenantCalendarException.deleteMany({
      where: {
        tenantId,
        kind: "OPEN",
        fromDay: day,
        toDay: day,
        reason: OPENED_FROM_TODAY_REASON,
      },
    });
    return this.getStatus(tenantId, now);
  }

  /**
   * Alguien ha fichado la entrada: si hoy figura cerrado y el tenant usa
   * SICTED, avisa a los encargados una sola vez por día. No abre el día
   * solo, porque se puede ir un día de cierre a hacer inventario.
   */
  async alertPunchOnClosedDay(
    tenantId: string,
    employeeName: string,
    now: Date = new Date(),
  ): Promise<void> {
    if (!(await this.modulesService.isModuleEnabled(tenantId, "sicted"))) {
      return;
    }
    const day = this.todayKey(now);
    const calendar = await this.closureCalendar.load(tenantId);
    if (!isClosedDay(day, calendar)) {
      return;
    }
    const already = await this.prisma.alert.findFirst({
      where: {
        tenantId,
        type: SICTED_CLOSED_DAY_PUNCH_ALERT_TYPE,
        entityId: day,
      },
      select: { id: true },
    });
    if (already) {
      return;
    }
    const time = now.toLocaleTimeString("es-ES", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Madrid",
    });
    await this.notifications.createNotification(tenantId, {
      type: SICTED_CLOSED_DAY_PUNCH_ALERT_TYPE,
      severity: "WARNING",
      title: "Fichajes en día de cierre",
      message: `${employeeName} ha fichado la entrada a las ${time} y hoy figura cerrado. Si abrís, pulsa «Hoy abrimos» en las hojas de SICTED.`,
      entityType: "SICTED_CLOSED_DAY",
      entityId: day,
    });
  }

  private todayKey(now: Date): string {
    return computePeriodKey(checklistWorkdayInstant(now), "DAILY");
  }

  private findOpening(tenantId: string, day: string) {
    return this.prisma.tenantCalendarException.findFirst({
      where: {
        tenantId,
        kind: "OPEN",
        fromDay: day,
        toDay: day,
        reason: OPENED_FROM_TODAY_REASON,
      },
      orderBy: { createdAt: "asc" },
    });
  }

  /** Alguna marca en las hojas diarias de ese día (de cualquier módulo). */
  private async hasEntriesOnDay(tenantId: string, day: string) {
    const count = await this.prisma.checklistEntry.count({
      where: { tenantId, run: { periodKey: day } },
    });
    return count > 0;
  }
}
