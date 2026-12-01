import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PushSubscription } from "@prisma/client";
import { PrismaService } from "../../../common/services/prisma.service";
import {
  decryptSecret,
  encryptSecret,
} from "../../../common/utils/encryption.util";
import { RegisterPushDto } from "../dto/push-subscription.dto";
import {
  hashPushEndpoint,
  isAllowedPushEndpoint,
} from "../utils/push-endpoint.util";
import {
  PushResult,
  PushSenderService,
  PushTarget,
} from "./push-sender.service";

const SECRET_SALT = "chefchek-push";
export const MAX_DEVICES_PER_USER = 5;

const DEFAULT_NAMES: Record<RegisterPushDto["platform"], string> = {
  IOS: "iPhone o iPad",
  ANDROID: "Móvil Android",
  DESKTOP: "Ordenador",
};

/** Dispositivos de una persona. Cada operación se limita a los suyos. */
@Injectable()
export class PushSubscriptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: PushSenderService,
  ) {}

  async list(tenantId: string, userId: string) {
    const devices = await this.prisma.pushSubscription.findMany({
      where: { tenantId, userId },
      orderBy: { createdAt: "asc" },
    });
    return devices.map(toView);
  }

  /** Activa este dispositivo. Si ya era de otra cuenta, pasa a esta como nuevo. */
  async register(tenantId: string, userId: string, dto: RegisterPushDto) {
    if (!isAllowedPushEndpoint(dto.endpoint)) {
      throw new BadRequestException(
        "Este navegador usa un servicio de avisos que no se admite.",
      );
    }
    const endpointHash = hashPushEndpoint(dto.endpoint);
    const target: PushTarget = {
      endpoint: dto.endpoint,
      p256dh: dto.p256dh,
      auth: dto.auth,
    };
    const secret = encryptSecret(JSON.stringify(target), SECRET_SALT);

    return this.prisma.$transaction(async (tx) => {
      // Las altas de una misma persona van de una en una: si no, dos a la
      // vez podrían pasar del límite.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      await tx.pushSubscription.deleteMany({
        where: { endpointHash, NOT: { tenantId, userId } },
      });
      const existing = await tx.pushSubscription.findUnique({
        where: { endpointHash },
      });
      if (existing) {
        return toView(
          await tx.pushSubscription.update({
            where: { id: existing.id },
            data: { secret, platform: dto.platform },
          }),
        );
      }
      const total = await tx.pushSubscription.count({
        where: { tenantId, userId },
      });
      if (total >= MAX_DEVICES_PER_USER) {
        throw new ConflictException(
          `Ya tienes ${MAX_DEVICES_PER_USER} dispositivos. Quita uno para activar este.`,
        );
      }
      return toView(
        await tx.pushSubscription.create({
          data: {
            tenantId,
            userId,
            endpointHash,
            secret,
            platform: dto.platform,
            name: DEFAULT_NAMES[dto.platform],
          },
        }),
      );
    });
  }

  async rename(tenantId: string, userId: string, id: string, name: string) {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new BadRequestException("Escribe un nombre para el dispositivo.");
    }
    const device = await this.findOwn(tenantId, userId, id);
    return toView(
      await this.prisma.pushSubscription.update({
        where: { id: device.id },
        data: { name: trimmed },
      }),
    );
  }

  async remove(tenantId: string, userId: string, id: string): Promise<void> {
    await this.prisma.pushSubscription.deleteMany({
      where: { id, tenantId, userId },
    });
  }

  /** Da de baja el dispositivo desde el que se llama (p. ej. al cerrar sesión). */
  async removeByEndpoint(userId: string, endpoint: string): Promise<void> {
    await this.prisma.pushSubscription.deleteMany({
      where: { userId, endpointHash: hashPushEndpoint(endpoint) },
    });
  }

  /**
   * Al entrar otra cuenta en un navegador, lo libera de la anterior para que
   * no siga recibiendo sus avisos. Conocer la dirección completa, que solo
   * tiene ese navegador, es lo que acredita que se llama desde él.
   */
  async releaseFromOthers(
    userId: string,
    endpoint: string,
  ): Promise<{ released: boolean }> {
    const { count } = await this.prisma.pushSubscription.deleteMany({
      where: {
        endpointHash: hashPushEndpoint(endpoint),
        userId: { not: userId },
      },
    });
    return { released: count > 0 };
  }

  /** Aviso de prueba, sin datos de nadie. */
  async sendTest(
    tenantId: string,
    userId: string,
    id: string,
  ): Promise<{ status: PushResult["status"] }> {
    const device = await this.findOwn(tenantId, userId, id);
    const { status } = await this.deliver(device, {
      title: "Aviso de prueba",
      body: "Los avisos de ChefChek funcionan en este dispositivo.",
      url: "/dashboard/settings#avisos",
    });
    return { status };
  }

  /** Envía a un dispositivo y anota el resultado; si ya no existe, lo borra. */
  async deliver(
    device: PushSubscription,
    message: Parameters<PushSenderService["send"]>[1],
  ): Promise<PushResult> {
    let target: PushTarget;
    try {
      target = JSON.parse(decryptSecret(device.secret, SECRET_SALT));
    } catch {
      // Cifrado con otra clave: no hay forma de enviarle nada.
      return { status: "FAILED" };
    }
    const result = await this.sender.send(target, message);
    if (result.status === "GONE") {
      await this.prisma.pushSubscription.deleteMany({
        where: { id: device.id },
      });
    } else if (result.status === "SENT") {
      await this.prisma.pushSubscription.updateMany({
        where: { id: device.id },
        data: { lastAcceptedAt: new Date() },
      });
    }
    return result;
  }

  private async findOwn(tenantId: string, userId: string, id: string) {
    const device = await this.prisma.pushSubscription.findFirst({
      where: { id, tenantId, userId },
    });
    if (!device) {
      throw new NotFoundException("Dispositivo no encontrado");
    }
    return device;
  }
}

/** Lo que ve su dueño: nunca la dirección de envío ni sus claves. */
function toView(device: PushSubscription) {
  return {
    id: device.id,
    /** Para que el navegador reconozca cuál es él. */
    endpointHash: device.endpointHash,
    platform: device.platform,
    name: device.name,
    createdAt: device.createdAt,
    lastAcceptedAt: device.lastAcceptedAt,
  };
}
