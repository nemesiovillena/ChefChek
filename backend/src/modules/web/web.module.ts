import { WebMenuController } from "./menus/web-menu.controller";
import { WebMenuService } from "./menus/web-menu.service";
import { AiAssistantModule } from "../ai-assistant/ai-assistant.module";
import { WebCartaTranslateService } from "./carta/web-carta-translate.service";
import { WebCartaDescriptionService } from "./carta/web-carta-description.service";
import { Module } from "@nestjs/common";
import { PrismaModule } from "../../common/services/prisma.module";
import { AuthModule } from "../auth/auth.module";
import { CoreModule } from "../core/core.module";
import { PosCatalogService } from "./carta/pos-catalog.service";
import { WebCartaController } from "./carta/web-carta.controller";
import { WebCartaEditService } from "./carta/web-carta-edit.service";
import { WebCartaQueryService } from "./carta/web-carta-query.service";
import { PublicWebController } from "./controllers/public-web.controller";
import { WebSiteController } from "./controllers/web-site.controller";
import { SitesRevalidationService } from "./services/sites-revalidation.service";
import { WebSiteService } from "./services/web-site.service";

/** Módulo Web: la web pública del restaurante, gestionada desde ChefChek. */
@Module({
  imports: [PrismaModule, AuthModule, CoreModule, AiAssistantModule],
  controllers: [
    WebSiteController,
    WebCartaController,
    WebMenuController,
    PublicWebController,
  ],
  providers: [
    WebSiteService,
    SitesRevalidationService,
    WebCartaQueryService,
    WebCartaEditService,
    PosCatalogService,
    WebCartaTranslateService,
    WebCartaDescriptionService,
    WebMenuService,
  ],
  exports: [WebSiteService, SitesRevalidationService],
})
export class WebModule {}
