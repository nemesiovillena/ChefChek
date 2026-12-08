import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "../../guards/auth.guard";
import { TenantGuard } from "../../guards/tenant.guard";
import { RolesGuard } from "../../guards/roles.guard";
import { ModuleGuard, RequireModule } from "../../guards/module.guard";
import {
  SectionAccessGuard,
  RequireSection,
} from "../../guards/section-access.guard";
import { Roles } from "../../decorators/roles.decorator";
import { ChecklistTemplateService } from "../checklists/services/checklist-template.service";
import { ChecklistRunService } from "../checklists/services/checklist-run.service";
import { ChecklistClosureCalendarService } from "../checklists/services/checklist-closure-calendar.service";
import { ChecklistOpenTodayService } from "../checklists/services/checklist-open-today.service";
import {
  CreateCalendarExceptionDto,
  JustifyClosedDayRunsDto,
  OpenTodayDto,
  UpdateClosedWeekdaysDto,
} from "../checklists/dto/checklist-closure-calendar.dto";
import { SictedJobProfileService } from "./services/sicted-job-profile.service";
import {
  CreateChecklistTemplateDto,
  ImportChecklistTemplatesDto,
  ReorderChecklistTemplatesDto,
  UpdateChecklistTemplateDto,
} from "../checklists/dto/checklist-template.dto";
import {
  CreateChecklistEntriesDto,
  SuperviseChecklistRunDto,
} from "../checklists/dto/checklist-entry.dto";
import { CHECKLIST_STARTER_TEMPLATES } from "../checklists/constants/checklist-starter-templates.constant";

/**
 * Fachada SICTED del motor de checklist compartido (fase 2). Todas las
 * consultas/escrituras filtran por `usedByModules` incluye "sicted" — una
 * plantilla/hoja que exista solo para "appcc" es invisible aquí (404), aunque
 * la fila subyacente sea la misma.
 */
@Controller("api/v1/sicted/checklists")
@UseGuards(AuthGuard, TenantGuard, RolesGuard, ModuleGuard, SectionAccessGuard)
@RequireModule("sicted")
@RequireSection("sicted")
export class SictedChecklistController {
  private readonly module = "sicted" as const;

  constructor(
    private readonly templates: ChecklistTemplateService,
    private readonly runs: ChecklistRunService,
    private readonly jobProfiles: SictedJobProfileService,
    private readonly closureCalendar: ChecklistClosureCalendarService,
    private readonly openTodayService: ChecklistOpenTodayService,
  ) {}

  /** Días de cierre del local y cuántas hojas vencidas caen en ellos. */
  @Get("closure-calendar")
  @Roles("USER")
  async getClosureCalendar(@Req() req: any) {
    const [calendar, overdue] = await Promise.all([
      this.closureCalendar.get(req.tenantId),
      this.runs.listOverdueClosedDayRuns(req.tenantId, this.module),
    ]);
    return {
      success: true,
      data: { ...calendar, overdueOnClosedDays: overdue.length },
    };
  }

  @Put("closure-calendar/weekdays")
  @Roles("ADMIN", "OWNER")
  async setClosedWeekdays(
    @Req() req: any,
    @Body() dto: UpdateClosedWeekdaysDto,
  ) {
    await this.closureCalendar.setClosedWeekdays(
      req.tenantId,
      dto.closedWeekdays,
    );
    return this.getClosureCalendar(req);
  }

  @Post("closure-calendar/exceptions")
  @Roles("ADMIN", "OWNER")
  async addCalendarException(
    @Req() req: any,
    @Body() dto: CreateCalendarExceptionDto,
  ) {
    await this.closureCalendar.addException(req.tenantId, req.user.id, dto);
    return this.getClosureCalendar(req);
  }

  @Delete("closure-calendar/exceptions/:id")
  @Roles("ADMIN", "OWNER")
  async removeCalendarException(@Req() req: any, @Param("id") id: string) {
    await this.closureCalendar.removeException(req.tenantId, id);
    return this.getClosureCalendar(req);
  }

  /** Justifica en bloque las hojas vencidas de días en que el local cerró. */
  @Post("runs/justify-closed-days")
  @Roles("ADMIN", "OWNER")
  async justifyClosedDayRuns(
    @Req() req: any,
    @Body() dto: JustifyClosedDayRunsDto,
  ) {
    const data = await this.runs.justifyClosedDayRuns(
      req.tenantId,
      this.module,
      req.user.id,
      dto.supervisorUserId,
    );
    return { success: true, data };
  }

  @Get("templates")
  async listTemplates(@Req() req: any, @Query("area") area?: string) {
    const data = await this.templates.list(req.tenantId, this.module, area);
    return { success: true, data };
  }

  @Post("templates")
  @Roles("ADMIN", "OWNER")
  async createTemplate(
    @Req() req: any,
    @Body() dto: CreateChecklistTemplateDto,
  ) {
    const data = await this.templates.create(
      req.tenantId,
      this.module,
      req.user.id,
      dto,
    );
    return { success: true, data };
  }

  /** Alta en bloque desde un archivo del Plan exportado en otro tenant; omite nombres ya existentes. */
  @Post("templates/import")
  @Roles("ADMIN", "OWNER")
  async importTemplates(
    @Req() req: any,
    @Body() dto: ImportChecklistTemplatesDto,
  ) {
    const data = await this.templates.importMany(
      req.tenantId,
      this.module,
      req.user.id,
      dto.templates,
    );
    return { success: true, data };
  }

  /** Orden manual del listado del Plan (arrastrar plantillas). */
  @Post("templates/reorder")
  @Roles("ADMIN", "OWNER")
  async reorderTemplates(
    @Req() req: any,
    @Body() dto: ReorderChecklistTemplatesDto,
  ) {
    return this.templates.reorder(req.tenantId, this.module, dto.ids);
  }

  @Put("templates/:id")
  @Roles("ADMIN", "OWNER")
  async updateTemplate(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: UpdateChecklistTemplateDto,
  ) {
    const data = await this.templates.update(
      req.tenantId,
      this.module,
      id,
      dto,
    );
    return { success: true, data };
  }

  @Post("templates/:id/archive")
  @Roles("ADMIN", "OWNER")
  async archiveTemplate(@Req() req: any, @Param("id") id: string) {
    const data = await this.templates.archive(req.tenantId, this.module, id);
    return { success: true, data };
  }

  /** Plantillas de ejemplo (digitalizadas de documentos reales de Warynessy); idempotente. */
  @Post("templates/starter")
  @Roles("ADMIN", "OWNER")
  async seedStarterTemplates(@Req() req: any) {
    const created = [];
    for (const starter of CHECKLIST_STARTER_TEMPLATES) {
      created.push(
        await this.templates.seedStarter(
          req.tenantId,
          this.module,
          req.user.id,
          starter,
        ),
      );
    }
    return { success: true, data: created };
  }

  /** Áreas de las hojas que le tocan al usuario por su puesto; vacío = ve todas. */
  @Get("my-areas")
  @Roles("USER")
  async myAreas(@Req() req: any) {
    const data = await this.jobProfiles.areasForUser(req.tenantId, req.user.id);
    return { success: true, data };
  }

  /** Si hoy figura cerrado y si se abrió desde las hojas (con quién y cuándo). */
  @Get("today-status")
  @Roles("USER")
  async todayStatus(@Req() req: any) {
    const data = await this.openTodayService.getStatus(req.tenantId);
    return { success: true, data };
  }

  /**
   * «Hoy abrimos»: cualquiera con acceso a las hojas abre un día de cierre;
   * queda su nombre (o el de la persona elegida en una cuenta compartida).
   */
  @Post("today-open")
  @Roles("USER")
  async openToday(@Req() req: any, @Body() dto: OpenTodayDto) {
    const data = await this.openTodayService.openToday(
      req.tenantId,
      this.module,
      req.user.id,
      dto.performedByUserId,
    );
    return { success: true, data };
  }

  @Delete("today-open")
  @Roles("USER")
  async undoOpenToday(@Req() req: any) {
    const data = await this.openTodayService.undoOpenToday(req.tenantId);
    return { success: true, data };
  }

  @Get("runs/today")
  @Roles("USER")
  async runsToday(@Req() req: any) {
    await this.runs.ensureRunsForToday(req.tenantId, this.module);
    const data = await this.runs.listCurrentRuns(req.tenantId, this.module);
    return { success: true, data };
  }

  @Get("runs")
  @Roles("USER")
  async listRuns(
    @Req() req: any,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("templateId") templateId?: string,
    @Query("status") status?: string,
    @Query("area") area?: string,
    @Query("closedFrom") closedFrom?: string,
  ) {
    const data = await this.runs.listRuns(req.tenantId, this.module, {
      closedFrom: closedFrom ? new Date(closedFrom) : undefined,
      from: from ? new Date(from) : undefined,
      to: to ? new Date(to) : undefined,
      templateId,
      status,
      area,
    });
    return { success: true, data };
  }

  @Get("runs/:id")
  @Roles("USER")
  async getRun(@Req() req: any, @Param("id") id: string) {
    const data = await this.runs.getRun(req.tenantId, this.module, id);
    return { success: true, data };
  }

  @Post("runs/:id/entries")
  @Roles("USER")
  async addEntries(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: CreateChecklistEntriesDto,
  ) {
    const data = await this.runs.addEntries(
      req.tenantId,
      this.module,
      id,
      req.user.id,
      dto.entries,
    );
    return { success: true, data };
  }

  @Post("runs/:id/supervise")
  @Roles("ADMIN", "OWNER")
  async supervise(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: SuperviseChecklistRunDto,
  ) {
    const data = await this.runs.supervise(
      req.tenantId,
      this.module,
      id,
      req.user.id,
      dto,
    );
    return { success: true, data };
  }

  @Get("performers")
  @Roles("USER")
  async performers(@Req() req: any) {
    const data = await this.jobProfiles.filterPerformersForAccount(
      req.tenantId,
      req.user,
      await this.runs.listPerformers(req.tenantId),
    );
    return { success: true, data };
  }
}
