import {
  Module,
  MiddlewareConsumer,
  NestModule,
  RequestMethod,
} from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { ScheduleModule } from "@nestjs/schedule";
import { ThrottlerModule, ThrottlerGuard } from "@nestjs/throttler";
import { APP_GUARD } from "@nestjs/core";
import { PrismaModule } from "./common/services/prisma.module";
import { BunnyStorageModule } from "./common/bunny/bunny-storage.module";
import { TenantsModule } from "./modules/tenants/tenants.module";
import { UsersModule } from "./modules/users/users.module";
import { AuthModule } from "./modules/auth/auth.module";
import { ProductsModule } from "./modules/products/products.module";
import { RecipesModule } from "./modules/recipes/recipes.module";
import { MenusModule } from "./modules/menus/menus.module";
import { TechnicalSheetsModule } from "./modules/technical-sheets/technical-sheets.module";
import { GuardsModule } from "./guards/guards.module";
import { CoreModule } from "./modules/core/core.module";
import { TenantMiddleware } from "./middleware/tenant.middleware";
import { AppLogger } from "./common/logger/logger.service";
import { TenantsController } from "./modules/tenants/tenants.controller";
import { UsersController } from "./modules/users/users.controller";
import { AuthController } from "./modules/auth/auth.controller";
import { CategoriesController } from "./modules/categories/categories.controller";
import { ProductsController } from "./modules/products/products.controller";
import { RecipesController } from "./modules/recipes/recipes.controller";
import { MenusController } from "./modules/menus/menus.controller";
import { TechnicalSheetsController } from "./modules/technical-sheets/technical-sheets.controller";
import { DigitalMenuController } from "./modules/digital-menu/digital-menu.controller";
import { DashboardController } from "./modules/dashboard/dashboard.controller";
import { SalaController } from "./modules/sala/sala.controller";
import { EscandallosController } from "./modules/escandallos/escandallos.controller";
import { SprintController } from "./modules/sprint/sprint.controller";
import { QRController } from "./modules/qr/qr.controller";

import { ProductionModule } from "./modules/production/production.module";
import { SalaTasksModule } from "./modules/sala-tasks/sala-tasks.module";
import { NotasModule } from "./modules/notas/notas.module";
import { WebModule } from "./modules/web/web.module";
import { AppccModule } from "./modules/appcc/appcc.module";
import { AllergensModule } from "./modules/allergens/allergens.module";
import { AlmacenesModule } from "./modules/almacenes/almacenes.module";
import { ConocimientoModule } from "./modules/conocimiento/conocimiento.module";
import { CategoriesModule } from "./modules/categories/categories.module";
import { DigitalMenuModule } from "./modules/digital-menu/digital-menu.module";
import { DashboardModule } from "./modules/dashboard/dashboard.module";
import { ComprasModule } from "./modules/compras/compras.module";
import { SalaModule } from "./modules/sala/sala.module";
import { EscandallosModule } from "./modules/escandallos/escandallos.module";
import { SprintModule } from "./modules/sprint/sprint.module";
import { QRModule } from "./modules/qr/qr.module";
import { AlbaranesModule } from "./modules/albaranes/albaranes.module";
import { TrashModule } from "./modules/trash/trash.module";
import { WebSocketModule } from "./websocket/websocket.module";
import { ModulesModule } from "./modules/modules/modules.module";
import { SuperadminModule } from "./modules/superadmin/superadmin.module";
import { CostingConfigModule } from "./modules/costing-config/costing-config.module";
import { BackupModule } from "./modules/backup/backup.module";
import { OcrConfigModule } from "./modules/ocr-config/ocr-config.module";
import { AiAssistantModule } from "./modules/ai-assistant/ai-assistant.module";
import { RoleAccessModule } from "./modules/role-access/role-access.module";
import { EtiquetadoModule } from "./modules/etiquetado/etiquetado.module";
import { RacionesModule } from "./modules/raciones/raciones.module";
import { DashboardLayoutModule } from "./modules/dashboard-layout/dashboard-layout.module";
import { NavigationUsageModule } from "./modules/navigation-usage/navigation-usage.module";
import { ConservationDefaultsModule } from "./modules/conservation-defaults/conservation-defaults.module";
import { CuinerModule } from "./modules/cuiner/cuiner.module";
import { GestionModule } from "./modules/gestion/gestion.module";
import { RecipeCaptureModule } from "./modules/recipe-capture/recipe-capture.module";
import { ChecklistsModule } from "./modules/checklists/checklists.module";
import { SictedModule } from "./modules/sicted/sicted.module";
import { CheckInModule } from "./modules/check-in/check-in.module";
import { TurnosModule } from "./modules/turnos/turnos.module";
import { RrhhModule } from "./modules/rrhh/rrhh.module";
import { PushNotificationsModule } from "./modules/push-notifications/push-notifications.module";
import { CorreoModule } from "./modules/correo/correo.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ".env",
    }),
    PrismaModule,
    BunnyStorageModule,
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 100 }]),
    TenantsModule,
    UsersModule,
    AuthModule,
    ProductsModule,
    CategoriesModule,
    CostingConfigModule,
    RecipesModule,
    MenusModule,
    TechnicalSheetsModule,
    ProductionModule,
    SalaTasksModule,
    NotasModule,
    WebModule,
    AppccModule,
    AllergensModule,
    ComprasModule,
    AlmacenesModule,
    ConocimientoModule,
    DigitalMenuModule,
    DashboardModule,
    SalaModule,
    EscandallosModule,
    SprintModule,
    QRModule,
    AlbaranesModule,
    OcrConfigModule,
    ConservationDefaultsModule,
    CuinerModule,
    GestionModule,
    RecipeCaptureModule,
    AiAssistantModule,
    TrashModule,
    GuardsModule,
    WebSocketModule,
    ModulesModule,
    RoleAccessModule,
    SuperadminModule,
    BackupModule,
    EtiquetadoModule,
    RacionesModule,
    DashboardLayoutModule,
    NavigationUsageModule,
    ChecklistsModule,
    SictedModule,
    CheckInModule,
    TurnosModule,
    RrhhModule,
    CorreoModule,
    PushNotificationsModule,
  ],
  controllers: [
    TenantsController,
    UsersController,
    AuthController,
    CategoriesController,
    ProductsController,
    RecipesController,
    MenusController,
    TechnicalSheetsController,
    DigitalMenuController,
    DashboardController,
    SalaController,
    EscandallosController,
    SprintController,
    QRController,
  ],
  providers: [
    AppLogger,
    TenantMiddleware,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(TenantMiddleware)
      .exclude(
        { path: "/", method: RequestMethod.GET },
        { path: "health", method: RequestMethod.GET },
        { path: "api/docs", method: RequestMethod.GET },
      )
      .forRoutes("api/v1/*");
  }
}
