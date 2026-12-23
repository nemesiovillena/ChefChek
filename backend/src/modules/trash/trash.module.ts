import { Module, forwardRef } from "@nestjs/common";
import { TrashController } from "./trash.controller";
import { TrashService } from "./trash.service";
import { AuthModule } from "../auth/auth.module";
import { AlbaranesModule } from "../albaranes/albaranes.module";

@Module({
  imports: [forwardRef(() => AuthModule), AlbaranesModule],
  controllers: [TrashController],
  providers: [TrashService],
})
export class TrashModule {}
