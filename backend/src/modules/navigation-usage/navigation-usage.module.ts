import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { NavigationUsageController } from "./navigation-usage.controller";
import { NavigationUsageService } from "./navigation-usage.service";

@Module({
  imports: [AuthModule],
  controllers: [NavigationUsageController],
  providers: [NavigationUsageService],
})
export class NavigationUsageModule {}
