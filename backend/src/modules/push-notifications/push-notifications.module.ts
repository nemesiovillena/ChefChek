import { Module } from "@nestjs/common";
import { PrismaModule } from "../../common/services/prisma.module";
import { AuthModule } from "../auth/auth.module";
import { TurnosModule } from "../turnos/turnos.module";
import { PushNotificationsController } from "./push-notifications.controller";
import { PushAccessService } from "./services/push-access.service";
import { PushDispatchService } from "./services/push-dispatch.service";
import { PushSenderService } from "./services/push-sender.service";
import { PushSubscriptionsService } from "./services/push-subscriptions.service";

/**
 * Avisos de personal en el móvil (web push).
 *
 * AuthModule es imprescindible: sin él, AuthGuard rompe el arranque.
 */
@Module({
  imports: [PrismaModule, AuthModule, TurnosModule],
  controllers: [PushNotificationsController],
  providers: [
    PushAccessService,
    PushSenderService,
    PushSubscriptionsService,
    PushDispatchService,
  ],
})
export class PushNotificationsModule {}
