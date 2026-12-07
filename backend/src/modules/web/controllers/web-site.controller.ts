import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Roles } from "../../../decorators/roles.decorator";
import { AuthGuard } from "../../../guards/auth.guard";
import { ModuleGuard, RequireModule } from "../../../guards/module.guard";
import { RolesGuard } from "../../../guards/roles.guard";
import { TenantGuard } from "../../../guards/tenant.guard";
import { UpdateWebSiteDto } from "../dto/update-web-site.dto";
import { WebSiteService } from "../services/web-site.service";

/** Configuración de la web pública: solo gerencia. */
@ApiTags("Web")
@ApiBearerAuth()
@Controller("api/v1/web/site")
@UseGuards(AuthGuard, TenantGuard, RolesGuard, ModuleGuard)
@RequireModule("web")
@Roles("ADMIN", "OWNER", "SUPERADMIN")
export class WebSiteController {
  constructor(private readonly sites: WebSiteService) {}

  @Get()
  get(@Req() req: any) {
    return this.sites.getOrCreate(req.tenantId);
  }

  @Patch()
  update(@Req() req: any, @Body() dto: UpdateWebSiteDto) {
    return this.sites.update(req.tenantId, dto);
  }

  @Post("preview")
  preview(@Req() req: any) {
    return this.sites.createPreviewToken(req.tenantId);
  }
}
