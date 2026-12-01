import { Injectable } from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { PrismaService } from "../../../common/services/prisma.service";
import { ModulesService } from "../../modules/modules.service";
import { PUSH_CATEGORIES, PushCategory } from "../utils/personal-alerts.util";

/**
 * Autorización por persona: `pushAlerts.allowed.{userId}` = "true". No es un
 * permiso de sección porque OWNER y ADMIN se los saltan, y aquí el rol no basta.
 */
const ALLOWED_PREFIX = "pushAlerts.allowed.";
const PREFERENCES_PREFIX = "pushAlerts.preferences.";
const ALLOWED_ROLES: UserRole[] = [UserRole.OWNER, UserRole.ADMIN];

export type PushPreferences = Record<PushCategory, boolean>;

@Injectable()
export class PushAccessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly modules: ModulesService,
  ) {}

  /**
   * ¿Puede recibir avisos ahora mismo? Se comprueba al usar la API y otra vez
   * antes de cada envío: quitar la autorización, el rol o la cuenta los corta.
   */
  async canReceive(tenantId: string, userId: string): Promise<boolean> {
    const [user, allowed] = await Promise.all([
      this.prisma.user.findFirst({
        where: {
          id: userId,
          tenantId,
          isActive: true,
          deletedAt: null,
          isSharedAccount: false,
          role: { in: ALLOWED_ROLES },
          tenant: { isActive: true, deletedAt: null },
        },
        select: { id: true },
      }),
      this.prisma.configuration.findUnique({
        where: {
          tenantId_key: { tenantId, key: `${ALLOWED_PREFIX}${userId}` },
        },
        select: { value: true },
      }),
    ]);
    return (
      user !== null &&
      allowed?.value === "true" &&
      (await this.modules.isModuleEnabled(tenantId, "check-in"))
    );
  }

  /** Qué avisos quiere recibir. Sin elegir, todos. */
  async getPreferences(
    tenantId: string,
    userId: string,
  ): Promise<PushPreferences> {
    const row = await this.prisma.configuration.findUnique({
      where: {
        tenantId_key: { tenantId, key: `${PREFERENCES_PREFIX}${userId}` },
      },
      select: { value: true },
    });
    let saved: Partial<PushPreferences> = {};
    try {
      saved = row ? (JSON.parse(row.value) ?? {}) : {};
    } catch {
      // Valor ilegible: se vuelve a los de partida.
    }
    return Object.fromEntries(
      PUSH_CATEGORIES.map((category) => [category, saved[category] !== false]),
    ) as PushPreferences;
  }

  async savePreferences(
    tenantId: string,
    userId: string,
    preferences: PushPreferences,
  ): Promise<PushPreferences> {
    const key = `${PREFERENCES_PREFIX}${userId}`;
    const value = JSON.stringify(
      Object.fromEntries(
        PUSH_CATEGORIES.map((category) => [category, preferences[category]]),
      ),
    );
    await this.prisma.configuration.upsert({
      where: { tenantId_key: { tenantId, key } },
      create: {
        tenantId,
        key,
        value,
        category: "PUSH_ALERTS",
        updatedBy: userId,
      },
      update: { value, updatedBy: userId },
    });
    return this.getPreferences(tenantId, userId);
  }
}
