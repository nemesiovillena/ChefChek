import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";

/** Días que cuentan para el orden de la barra inferior. */
export const USAGE_WINDOW_DAYS = 30;

/** Ruta del panel que se puede contar: minúsculas, cifras, guiones y barras. */
export const NAV_HREF_PATTERN = /^\/(dashboard|fichar)(\/[a-z0-9-]+)*$/;

interface UsageUser {
  role: string;
  isSharedAccount?: boolean;
}

/**
 * Cuenta cuántas veces se abre cada sección del panel por tipo de cuenta. No
 * guarda quién la abrió: solo rol (o cuenta compartida), sección y día.
 */
@Injectable()
export class NavigationUsageService {
  constructor(private readonly prisma: PrismaService) {}

  /** Las cuentas compartidas (cocina, sala) forman su propio grupo, sea cual sea su rol. */
  static audienceOf(user: UsageUser): string {
    return user.isSharedAccount ? "SHARED" : user.role;
  }

  async record(
    tenantId: string,
    user: UsageUser,
    href: string,
    now = new Date(),
  ) {
    const audience = NavigationUsageService.audienceOf(user);
    const day = startOfUtcDay(now);
    await this.prisma.navigationUsage.upsert({
      where: { tenantId_audience_href_day: { tenantId, audience, href, day } },
      create: { tenantId, audience, href, day, count: 1 },
      update: { count: { increment: 1 } },
    });
  }

  /**
   * Secciones más abiertas por el grupo del usuario en los últimos días, sin
   * contar hoy: así el orden no cambia mientras se trabaja.
   */
  async top(tenantId: string, user: UsageUser, now = new Date()) {
    const today = startOfUtcDay(now);
    const from = new Date(today.getTime() - USAGE_WINDOW_DAYS * 86_400_000);
    const rows = await this.prisma.navigationUsage.groupBy({
      by: ["href"],
      where: {
        tenantId,
        audience: NavigationUsageService.audienceOf(user),
        day: { gte: from, lt: today },
      },
      _sum: { count: true },
      orderBy: { _sum: { count: "desc" } },
      take: 20,
    });
    return rows.map((row) => ({ href: row.href, count: row._sum.count ?? 0 }));
  }
}

function startOfUtcDay(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}
