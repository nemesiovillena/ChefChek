import { Module } from "@nestjs/common";
import { PrismaModule } from "../../common/services/prisma.module";
import { AuthModule } from "../auth/auth.module";
import { CoreModule } from "../core/core.module";
import { PublicWebController } from "./controllers/public-web.controller";
import { WebSiteController } from "./controllers/web-site.controller";
import { SitesRevalidationService } from "./services/sites-revalidation.service";
import { WebSiteService } from "./services/web-site.service";

/** Módulo Web: la web pública del restaurante, gestionada desde ChefChek. */
@Module({
  imports: [PrismaModule, AuthModule, CoreModule],
  controllers: [WebSiteController, PublicWebController],
  providers: [WebSiteService, SitesRevalidationService],
  exports: [WebSiteService, SitesRevalidationService],
})
export class WebModule {}
