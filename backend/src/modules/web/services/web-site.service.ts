import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, WebSite } from "@prisma/client";
import { createHmac, timingSafeEqual } from "crypto";
import { PrismaService } from "../../../common/services/prisma.service";
import {
  defaultWebSections,
  WEB_LOCALES,
  WEB_SECTION_KEYS,
  WEB_SECTIONS,
  WEB_TEMPLATES,
} from "../constants/web-site-options";
import { UpdateWebSiteDto } from "../dto/update-web-site.dto";
import { SitesRevalidationService } from "./sites-revalidation.service";

/** Lo que la app pública necesita saber de una web para pintarla. */
export interface ResolvedWebSite {
  tenantSlug: string;
  restaurantName: string;
  templateKey: string;
  published: boolean;
  sections: Record<string, boolean>;
  defaultLocale: string;
  locales: string[];
}

const HOSTNAME =
  /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
// Los dominios del propio ChefChek (app, api…) no pueden ser la web de nadie.
const CHEFCHEK_DOMAIN = "chefchek.com";
const RESOLVE_TTL_MS = 30_000;
const PREVIEW_TTL_MS = 24 * 60 * 60 * 1000;

/** Host en minúsculas, sin puerto ni punto final. */
export function normalizeHost(raw: string): string {
  return raw.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}

@Injectable()
export class WebSiteService {
  private readonly resolveCache = new Map<
    string,
    { site: ResolvedWebSite | null; expires: number }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly revalidation: SitesRevalidationService,
  ) {}

  /** La web del tenant; se crea en borrador la primera vez que se abre. */
  async getOrCreate(tenantId: string) {
    const site = await this.prisma.webSite.upsert({
      where: { tenantId },
      create: { tenantId, sections: defaultWebSections() },
      update: {},
    });
    return this.toView(site);
  }

  async update(tenantId: string, dto: UpdateWebSiteDto) {
    const current = await this.prisma.webSite.upsert({
      where: { tenantId },
      create: { tenantId, sections: defaultWebSections() },
      update: {},
    });
    const data: Prisma.WebSiteUpdateInput = {};

    if (dto.customDomain !== undefined) {
      data.customDomain = this.validateDomain(dto.customDomain);
    }
    if (dto.templateKey !== undefined) {
      const template = WEB_TEMPLATES.find((t) => t.key === dto.templateKey);
      if (!template?.available) {
        throw new BadRequestException(
          "Esa plantilla todavía no está disponible.",
        );
      }
      data.templateKey = dto.templateKey;
    }
    if (dto.published !== undefined) {
      data.status = dto.published ? "PUBLISHED" : "DRAFT";
    }
    if (dto.sections !== undefined) {
      data.sections = this.mergeSections(current.sections, dto.sections);
    }
    if (dto.locales !== undefined) {
      data.locales = dto.locales;
    }

    let site: WebSite;
    try {
      site = await this.prisma.webSite.update({ where: { tenantId }, data });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("Ese dominio ya lo usa otra web.");
      }
      throw error;
    }

    // La web vieja y la nueva dejan de estar en caché: si cambió el dominio,
    // el antiguo debe dejar de responder ya.
    const hosts = [
      ...new Set([current.customDomain, site.customDomain].filter(Boolean)),
    ] as string[];
    hosts.forEach((host) => this.resolveCache.delete(host));
    void this.revalidation.revalidateHosts(hosts);

    return this.toView(site);
  }

  /** Para la app pública: qué web corresponde a este host. Null si ninguna. */
  async resolveHost(rawHost: string): Promise<ResolvedWebSite | null> {
    const host = normalizeHost(rawHost);
    if (!host) {
      return null;
    }
    const cached = this.resolveCache.get(host);
    if (cached && cached.expires > Date.now()) {
      return cached.site;
    }

    const row = await this.prisma.webSite.findUnique({
      where: { customDomain: host },
      include: {
        tenant: {
          select: { slug: true, name: true, isActive: true, deletedAt: true },
        },
      },
    });
    const site =
      row && row.tenant.isActive && !row.tenant.deletedAt
        ? {
            tenantSlug: row.tenant.slug,
            restaurantName: row.tenant.name,
            templateKey: row.templateKey,
            published: row.status === "PUBLISHED",
            sections: this.mergeSections(row.sections, {}),
            defaultLocale: row.defaultLocale,
            locales: [row.defaultLocale, ...row.locales],
          }
        : null;
    this.resolveCache.set(host, { site, expires: Date.now() + RESOLVE_TTL_MS });
    return site;
  }

  /** Enlace de vista previa firmado (24 h) para ver la web en borrador. */
  async createPreviewToken(tenantId: string) {
    const site = await this.prisma.webSite.findUnique({ where: { tenantId } });
    if (!site?.customDomain) {
      throw new BadRequestException("Primero indica el dominio de la web.");
    }
    const expires = Date.now() + PREVIEW_TTL_MS;
    const payload = `${site.customDomain}.${expires}`;
    const token = `${expires}.${this.sign(payload)}`;
    return {
      token,
      url: `https://${site.customDomain}/?preview=${encodeURIComponent(token)}`,
      expiresAt: new Date(expires).toISOString(),
    };
  }

  /** ¿El token de vista previa es válido para este host y no ha caducado? */
  verifyPreviewToken(rawHost: string, token: string | undefined): boolean {
    if (!token) {
      return false;
    }
    const [expiresRaw, signature] = token.split(".");
    const expires = Number(expiresRaw);
    if (!signature || !Number.isFinite(expires) || expires < Date.now()) {
      return false;
    }
    let expected: string;
    try {
      expected = this.sign(`${normalizeHost(rawHost)}.${expires}`);
    } catch {
      return false;
    }
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private sign(payload: string): string {
    const secret = process.env.WEB_PREVIEW_SECRET;
    if (!secret) {
      throw new BadRequestException(
        "La vista previa no está configurada en el servidor (WEB_PREVIEW_SECRET).",
      );
    }
    return createHmac("sha256", secret).update(payload).digest("base64url");
  }

  private validateDomain(raw: string | null): string | null {
    if (raw === null || raw.trim() === "") {
      return null;
    }
    const host = normalizeHost(raw.replace(/^https?:\/\//i, "").split("/")[0]);
    if (!HOSTNAME.test(host)) {
      throw new BadRequestException(
        "El dominio no es válido. Escríbelo sin https:// (p. ej. carta.mirestaurante.com).",
      );
    }
    if (host === CHEFCHEK_DOMAIN || host.endsWith(`.${CHEFCHEK_DOMAIN}`)) {
      throw new BadRequestException("Ese dominio es de ChefChek.");
    }
    return host;
  }

  /** Secciones guardadas + cambios, solo con claves conocidas. */
  private mergeSections(
    stored: Prisma.JsonValue,
    changes: Record<string, boolean>,
  ): Record<string, boolean> {
    for (const [key, value] of Object.entries(changes)) {
      if (!WEB_SECTION_KEYS.includes(key) || typeof value !== "boolean") {
        throw new BadRequestException(`Sección desconocida: ${key}`);
      }
    }
    const base: Record<string, unknown> =
      stored && typeof stored === "object" && !Array.isArray(stored)
        ? (stored as Record<string, unknown>)
        : {};
    return Object.fromEntries(
      WEB_SECTION_KEYS.map((key) => [
        key,
        key in changes ? changes[key] : base[key] !== false,
      ]),
    );
  }

  private toView(site: WebSite) {
    return {
      customDomain: site.customDomain,
      templateKey: site.templateKey,
      published: site.status === "PUBLISHED",
      sections: this.mergeSections(site.sections, {}),
      defaultLocale: site.defaultLocale,
      locales: site.locales,
      updatedAt: site.updatedAt,
      options: {
        templates: WEB_TEMPLATES,
        sections: WEB_SECTIONS,
        locales: WEB_LOCALES,
      },
    };
  }

  /** Lanza 404 si el host no tiene web visible para el visitante. */
  async requireVisible(host: string, previewToken?: string) {
    const site = await this.resolveHost(host);
    if (
      !site ||
      (!site.published && !this.verifyPreviewToken(host, previewToken))
    ) {
      throw new NotFoundException();
    }
    return site;
  }

  /**
   * Restaurante de un host con web visible para el visitante (404 si no).
   * Solo para uso interno de la API pública: el id nunca sale de ella.
   */
  async requireVisibleTenantId(
    host: string,
    previewToken?: string,
  ): Promise<string> {
    await this.requireVisible(host, previewToken);
    const row = await this.prisma.webSite.findUnique({
      where: { customDomain: normalizeHost(host) },
      select: { tenantId: true },
    });
    if (!row) {
      throw new NotFoundException();
    }
    return row.tenantId;
  }

  /** Refresca la web publicada del restaurante tras cambiar su contenido. */
  async revalidateTenant(tenantId: string): Promise<void> {
    const site = await this.prisma.webSite.findUnique({
      where: { tenantId },
      select: { customDomain: true },
    });
    if (site?.customDomain) {
      void this.revalidation.revalidateHosts([site.customDomain]);
    }
  }
}
