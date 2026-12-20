import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { IsString, Matches, MaxLength } from "class-validator";
import { AuthGuard } from "../../guards/auth.guard";
import { TenantGuard } from "../../guards/tenant.guard";
import {
  NAV_HREF_PATTERN,
  NavigationUsageService,
} from "./navigation-usage.service";

class RecordNavigationDto {
  @IsString()
  @MaxLength(120)
  @Matches(NAV_HREF_PATTERN)
  href: string;
}

@Controller("api/v1/navigation-usage")
@UseGuards(AuthGuard, TenantGuard)
export class NavigationUsageController {
  constructor(private readonly service: NavigationUsageService) {}

  /** Secciones más abiertas por el grupo del usuario (su rol o cuenta compartida). */
  @Get("top")
  async top(@Req() req: any) {
    return this.service.top(req.tenantId, req.user);
  }

  /** Suma una apertura de la sección para el grupo del usuario. */
  @Post()
  @HttpCode(204)
  async record(@Req() req: any, @Body() dto: RecordNavigationDto) {
    await this.service.record(req.tenantId, req.user, dto.href);
  }
}
