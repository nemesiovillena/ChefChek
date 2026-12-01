import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { AuthGuard } from "../../guards/auth.guard";
import { TenantGuard } from "../../guards/tenant.guard";
import {
  PushEndpointDto,
  PushPreferencesDto,
  RegisterPushDto,
  RenamePushDto,
} from "./dto/push-subscription.dto";
import { PushAccessService } from "./services/push-access.service";
import { PushSenderService } from "./services/push-sender.service";
import { PushSubscriptionsService } from "./services/push-subscriptions.service";

/**
 * Avisos en el móvil: cada persona gestiona solo los suyos, y solo si está
 * autorizada (ver PushAccessService).
 */
@Controller("api/v1/push")
@UseGuards(AuthGuard, TenantGuard)
export class PushNotificationsController {
  constructor(
    private readonly access: PushAccessService,
    private readonly sender: PushSenderService,
    private readonly subscriptions: PushSubscriptionsService,
  ) {}

  /** Quien no puede recibir avisos solo sabe eso: con ello se oculta el apartado. */
  @Get()
  async getState(@Req() req: any) {
    if (!(await this.access.canReceive(req.tenantId, req.user.id))) {
      return { allowed: false };
    }
    const [devices, preferences] = await Promise.all([
      this.subscriptions.list(req.tenantId, req.user.id),
      this.access.getPreferences(req.tenantId, req.user.id),
    ]);
    return {
      allowed: true,
      publicKey: this.sender.publicKey,
      alertsEnabled: this.sender.alertsEnabled,
      devices,
      preferences,
    };
  }

  @Post("devices")
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async register(@Req() req: any, @Body() dto: RegisterPushDto) {
    await this.assertAllowed(req);
    return this.subscriptions.register(req.tenantId, req.user.id, dto);
  }

  @Patch("devices/:id")
  async rename(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: RenamePushDto,
  ) {
    await this.assertAllowed(req);
    return this.subscriptions.rename(req.tenantId, req.user.id, id, dto.name);
  }

  /** Quitar un dispositivo propio se puede siempre, también sin autorización. */
  @Delete("devices/:id")
  @HttpCode(204)
  async remove(@Req() req: any, @Param("id") id: string) {
    await this.subscriptions.remove(req.tenantId, req.user.id, id);
  }

  @Post("devices/:id/test")
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async test(@Req() req: any, @Param("id") id: string) {
    await this.assertAllowed(req);
    return this.subscriptions.sendTest(req.tenantId, req.user.id, id);
  }

  @Put("preferences")
  async savePreferences(@Req() req: any, @Body() dto: PushPreferencesDto) {
    await this.assertAllowed(req);
    return this.access.savePreferences(req.tenantId, req.user.id, dto);
  }

  /** Al cerrar sesión: este navegador deja de recibir avisos. */
  @Post("unregister")
  @HttpCode(204)
  async unregister(@Req() req: any, @Body() dto: PushEndpointDto) {
    await this.subscriptions.removeByEndpoint(req.user.id, dto.endpoint);
  }

  /** Al iniciar sesión: el navegador deja de recibir los avisos de otra cuenta. */
  @Post("release")
  @HttpCode(200)
  async release(@Req() req: any, @Body() dto: PushEndpointDto) {
    return this.subscriptions.releaseFromOthers(req.user.id, dto.endpoint);
  }

  private async assertAllowed(req: any): Promise<void> {
    if (!(await this.access.canReceive(req.tenantId, req.user.id))) {
      throw new ForbiddenException(
        "Tu cuenta no está autorizada para recibir avisos.",
      );
    }
  }
}
