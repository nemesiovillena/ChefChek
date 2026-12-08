import { WebSocketModule } from "../../websocket/websocket.module";
import { Module } from "@nestjs/common";
import { PrismaModule } from "../../common/services/prisma.module";
import { ChecklistsModule } from "../checklists/checklists.module";
import { AuthModule } from "../auth/auth.module";
import { LocationsService } from "../compras/services/locations.service";
import { EmployeesController } from "./employees.controller";
import { CheckInConfigurationController } from "./configuration.controller";
import { EmployeesService } from "./services/employees.service";
import { EmployeePinService } from "./services/employee-pin.service";
import { CheckInSettingsService } from "./services/check-in-settings.service";
import { LegalTextsService } from "./services/legal-texts.service";
import { WorkCentersService } from "./services/work-centers.service";
import { LegalAcksService } from "./services/legal-acks.service";
import { PunchService } from "./services/punch.service";
import { KioskKeyService } from "./services/kiosk-key.service";
import { PunchesController } from "./punches.controller";
import { CheckInManagerGuard } from "./guards/check-in-manager.guard";
import { WorkdaysController } from "./workdays.controller";
import { AdjustmentsService } from "./services/adjustments.service";
import { WorkdaysService } from "./services/workdays.service";
import { UnclosedWorkdaysService } from "./services/unclosed-workdays.service";
import { TimesheetsService } from "./services/timesheets.service";
import { ReportsController } from "./reports.controller";
import { InspectionPublicController } from "./inspection-public.controller";
import { ReportService } from "./services/report.service";
import { ReportExportService } from "./services/report-export.service";
import { IntegrityService } from "./services/integrity.service";
import { InspectionLinksService } from "./services/inspection-links.service";
import { AiAssistantModule } from "../ai-assistant/ai-assistant.module";
import { AiAssistantConfigModule } from "../ai-assistant/config/ai-assistant-config.module";
import { RecipeCaptureConfigModule } from "../recipe-capture/config/recipe-capture-config.module";
import { RecipeCaptureCompletionService } from "../recipe-capture/recipe-capture-completion.service";
import { AgreementExtractionService } from "./services/agreement-extraction.service";

/**
 * Módulo Check-In (control horario): fichas de empleado, PIN de kiosco,
 * configuración (convenio, centros con geovalla, textos legales) y fichaje
 * desde cuenta personal o kiosco.
 * Ver docs/pdr-modulo-check-in.md.
 *
 * AuthModule es imprescindible: sin él, AuthGuard rompe el arranque.
 * LocationsService se provee aquí directamente (solo depende de Prisma) para
 * gestionar centros sin arrastrar todo ComprasModule ni exigir que el tenant
 * tenga Compras activo.
 *
 * La lectura del convenio con IA usa la misma IA que la Captura de recetas
 * (con el Asistente IA de respaldo): RecipeCaptureCompletionService.
 */
@Module({
  imports: [
    PrismaModule,
    AuthModule,
    WebSocketModule,
    AiAssistantModule,
    AiAssistantConfigModule,
    RecipeCaptureConfigModule,
    ChecklistsModule,
  ],
  controllers: [
    EmployeesController,
    CheckInConfigurationController,
    PunchesController,
    WorkdaysController,
    ReportsController,
    InspectionPublicController,
  ],
  providers: [
    EmployeesService,
    EmployeePinService,
    CheckInSettingsService,
    LegalTextsService,
    WorkCentersService,
    LocationsService,
    LegalAcksService,
    PunchService,
    KioskKeyService,
    AdjustmentsService,
    WorkdaysService,
    UnclosedWorkdaysService,
    TimesheetsService,
    ReportService,
    ReportExportService,
    IntegrityService,
    InspectionLinksService,
    RecipeCaptureCompletionService,
    AgreementExtractionService,
    CheckInManagerGuard,
  ],
  exports: [
    EmployeesService,
    EmployeePinService,
    CheckInSettingsService,
    LegalTextsService,
    WorkdaysService,
    AdjustmentsService,
    PunchService,
  ],
})
export class CheckInModule {}
