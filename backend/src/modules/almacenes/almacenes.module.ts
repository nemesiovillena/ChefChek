import { Module } from "@nestjs/common";
import { AlmacenesController } from "./almacenes.controller";
import { WarehousesService } from "./almacenes.service";
import { InventoryService } from "./inventory.service";
import { StockUnitReviewService } from "./stock-unit-review.service";
import { PrismaService } from "../../common/services/prisma.service";
import { AuthModule } from "../auth/auth.module";

@Module({
  imports: [AuthModule],
  controllers: [AlmacenesController],
  providers: [
    WarehousesService,
    InventoryService,
    StockUnitReviewService,
    PrismaService,
  ],
  exports: [WarehousesService],
})
export class AlmacenesModule {}
