import { Module, forwardRef } from "@nestjs/common";
import { AlbaranesController } from "./albaranes.controller";
import { AlbaranesService } from "./albaranes.service";
import { AlbaranStatusService } from "./services/albaran-status.service";
import { AlbaranNumberService } from "./services/albaran-number.service";
import { SupplierMatchingService } from "./services/supplier-matching.service";
import { LineMatchingService } from "./services/line-matching.service";
import { AlbaranStockService } from "./services/albaran-stock.service";
import { ManualAlbaranService } from "./services/manual-albaran.service";
import { LotService } from "./services/lot.service";
import { AlbaranReturnService } from "./services/albaran-return.service";
import { AlbaranReturnReceiptPdfService } from "./services/albaran-return-receipt-pdf.service";
import { StorageWarehouseService } from "../almacenes/storage-warehouse.service";
import { PrismaModule } from "../../common/services/prisma.module";
import { AuthModule } from "../auth/auth.module";
import { OcrModule } from "../ocr/ocr.module";
import { CoreModule } from "../core/core.module";
import { ProductsModule } from "../products/products.module";
import { ComprasModule } from "../compras/compras.module";
import { CostingConfigModule } from "../costing-config/costing-config.module";
import { OcrConfigModule } from "../ocr-config/ocr-config.module";

@Module({
  imports: [
    PrismaModule,
    forwardRef(() => AuthModule),
    OcrModule,
    OcrConfigModule,
    CoreModule,
    ProductsModule,
    ComprasModule,
    CostingConfigModule,
  ],
  controllers: [AlbaranesController],
  providers: [
    AlbaranesService,
    AlbaranStatusService,
    AlbaranNumberService,
    SupplierMatchingService,
    LineMatchingService,
    AlbaranStockService,
    ManualAlbaranService,
    LotService,
    AlbaranReturnService,
    AlbaranReturnReceiptPdfService,
    StorageWarehouseService,
  ],
  exports: [
    AlbaranesService,
    AlbaranNumberService,
    SupplierMatchingService,
    LineMatchingService,
    AlbaranStockService,
    LotService,
  ],
})
export class AlbaranesModule {}
