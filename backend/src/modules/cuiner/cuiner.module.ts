import { Module } from "@nestjs/common";
import { PrismaModule } from "../../common/services/prisma.module";
import { AuthModule } from "../auth/auth.module";
import { RacionesModule } from "../raciones/raciones.module";
import { CuinerController } from "./cuiner.controller";
import { CuinerConnectorController } from "./cuiner-connector.controller";
import { CuinerLinkSuggestionsService } from "./cuiner-link-suggestions.service";
import { CuinerConfigService } from "./cuiner-config.service";
import { CuinerExportService } from "./cuiner-export.service";
import { CuinerMenuSharesService } from "./cuiner-menu-shares.service";
import { CuinerMappingService } from "./cuiner-mapping.service";
import { CuinerOverviewService } from "./cuiner-overview.service";
import { CuinerSalesReportExportService } from "./cuiner-sales-report-export.service";
import { CuinerSalesReportService } from "./cuiner-sales-report.service";
import { CuinerSalesService } from "./cuiner-sales.service";
import { CuinerServingMeasuresService } from "./cuiner-serving-measures.service";
import { CuinerTicketsService } from "./cuiner-tickets.service";
import { StorageWarehouseService } from "../almacenes/storage-warehouse.service";
import { CuinerSalesSchedulerService } from "./cuiner-sales-scheduler.service";
import { CuinerStockService } from "./cuiner-stock.service";
import { CuinerConnectorGuard } from "./guards/cuiner-connector.guard";
import { CuinerTenantRequiredGuard } from "./guards/cuiner-tenant-required.guard";

@Module({
  imports: [PrismaModule, AuthModule, RacionesModule],
  controllers: [CuinerController, CuinerConnectorController],
  providers: [
    CuinerLinkSuggestionsService,
    CuinerConfigService,
    CuinerMappingService,
    CuinerMenuSharesService,
    CuinerOverviewService,
    CuinerExportService,
    CuinerSalesService,
    CuinerServingMeasuresService,
    CuinerSalesReportService,
    CuinerSalesReportExportService,
    CuinerStockService,
    CuinerSalesSchedulerService,
    StorageWarehouseService,
    CuinerTicketsService,
    CuinerConnectorGuard,
    CuinerTenantRequiredGuard,
  ],
  // Gestión reutiliza el informe de ventas por familia y su exportación.
  exports: [CuinerSalesReportService, CuinerSalesReportExportService],
})
export class CuinerModule {}
