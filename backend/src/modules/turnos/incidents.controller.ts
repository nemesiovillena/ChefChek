import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Roles } from "../../decorators/roles.decorator";
import { AuthGuard } from "../../guards/auth.guard";
import { ModuleGuard, RequireModule } from "../../guards/module.guard";
import { RolesGuard } from "../../guards/roles.guard";
import {
  RequireSection,
  SectionAccessGuard,
} from "../../guards/section-access.guard";
import { TenantGuard } from "../../guards/tenant.guard";
import { CHECK_IN_MANAGER_ROLES } from "../check-in/constants/check-in-permissions";
import { CheckInManagerGuard } from "../check-in/guards/check-in-manager.guard";
import { ReviewIncidentDto } from "./dto/review-incident.dto";
import { TeamIncidentsService } from "./services/team-incidents.service";

/**
 * Incidencias del personal: solo gerencia, desde su cuenta personal.
 *
 * Pertenece a Fichar y funciona sin el módulo Turnos activo. Está aquí porque
 * cruza los fichajes con los turnos, y Turnos ya depende de Check-In.
 */
@Controller("api/v1/check-in/incidents")
@UseGuards(
  AuthGuard,
  TenantGuard,
  RolesGuard,
  ModuleGuard,
  SectionAccessGuard,
  CheckInManagerGuard,
)
@RequireModule("check-in")
@RequireSection("check-in")
@Roles(...CHECK_IN_MANAGER_ROLES)
export class IncidentsController {
  constructor(private readonly incidents: TeamIncidentsService) {}

  @Get()
  async getOverview(@Req() req: any) {
    return this.incidents.getOverview(req.tenantId);
  }

  /** Dar por buena una incidencia que no hay que corregir. */
  @Post("reviews")
  @HttpCode(204)
  async markReviewed(@Req() req: any, @Body() dto: ReviewIncidentDto) {
    await this.incidents.markReviewed(
      req.tenantId,
      req.user.id,
      dto.employeeId,
      dto.key,
    );
  }
}
