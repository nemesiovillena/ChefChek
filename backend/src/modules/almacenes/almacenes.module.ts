import { Module } from "@nestjs/common";
import { AlmacenesController } from "./almacenes.controller";
import { WarehousesService } from "./almacenes.service";
import { InventoryService } from "./inventory.service";
import { StockUnitReviewService } from "./stock-unit-review.service";
import { InventoryCountEntryService } from "./inventory-count-entry.service";
import { InventoryMoveOutService } from "./inventory-move-out.service";
import { InventoryRecipesService } from "./inventory-recipes.service";
import { ProductBarcodeService } from "./product-barcode.service";
import { StorageWarehouseService } from "./storage-warehouse.service";
import { PrismaService } from "../../common/services/prisma.service";
import { AuthModule } from "../auth/auth.module";
import { RacionesModule } from "../raciones/raciones.module";

@Module({
  imports: [AuthModule, RacionesModule],
  controllers: [AlmacenesController],
  providers: [
    WarehousesService,
    InventoryService,
    StockUnitReviewService,
    InventoryCountEntryService,
    InventoryRecipesService,
    InventoryMoveOutService,
    ProductBarcodeService,
    StorageWarehouseService,
    PrismaService,
  ],
  exports: [WarehousesService],
})
export class AlmacenesModule {}
