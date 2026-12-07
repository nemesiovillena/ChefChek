import {
  BadRequestException,
  Injectable,
  HttpException,
  HttpStatus,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { Prisma, WebMenu } from "@prisma/client";
import * as bcrypt from "bcrypt";
import { FailedAttemptsLimiter } from "./failed-attempts-limiter";
import { PrismaService } from "../../../common/services/prisma.service";
import { WebSiteService } from "../services/web-site.service";
import { sanitizeTranslations } from "../carta/web-carta-translations";
import {
  GROUP_FIELDS,
  hasVisibleText,
  MENU_FIELDS,
  menuSlug,
  sanitizeMenuHtml,
  uniqueSlug,
} from "./web-menu-content";
import {
  ReorderWebMenusDto,
  SaveWebMenuGroupDto,
  WebMenuDto,
} from "./web-menu.dto";
import {
  MenuView,
  PosRef,
  toGroupView,
  toMenuView,
  toPublicCard,
  toPublicDetail,
  toPublicMenus,
} from "./web-menu-view";

const POS_SELECT = {
  id: true,
  code: true,
  name: true,
  prices: true,
  byWeight: true,
  hidden: true,
  inCatalog: true,
} as const;

/** Menús y grupos de menús de la web: panel y API pública. */
@Injectable()
export class WebMenuService {
  /**
   * Fallos de contraseña por grupo. Va por grupo y no por IP porque todas
   * las peticiones llegan desde el servidor de `sites/`.
   */
  private readonly unlockFailures = new FailedAttemptsLimiter(20, 10 * 60_000);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sites: WebSiteService,
  ) {}

  // ── Consulta ──────────────────────────────────────────────

  async groups(tenantId: string) {
    const rows = await this.prisma.webMenuGroup.findMany({
      where: { tenantId },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    });
    return rows.map(toGroupView);
  }

  async menus(
    tenantId: string,
    where: Prisma.WebMenuWhereInput = {},
  ): Promise<MenuView[]> {
    const rows = await this.prisma.webMenu.findMany({
      where: { ...where, tenantId },
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    });
    const posIds = [
      ...new Set(
        rows.map((m) => m.posProductId).filter((id): id is string => !!id),
      ),
    ];
    const pos = posIds.length
      ? await this.prisma.posProduct.findMany({
          where: { tenantId, id: { in: posIds } },
          select: POS_SELECT,
        })
      : [];
    const byId = new Map<string, PosRef>(pos.map((p) => [p.id, p]));
    const today = new Date();
    return rows.map((m) =>
      toMenuView(
        m,
        (m.posProductId && byId.get(m.posProductId)) || null,
        today,
      ),
    );
  }

  async menu(tenantId: string, id: string): Promise<MenuView> {
    const [view] = await this.menus(tenantId, { id });
    if (!view) {
      throw new NotFoundException("El menú no existe.");
    }
    return view;
  }

  // ── Grupos ────────────────────────────────────────────────

  async createGroup(tenantId: string, dto: SaveWebMenuGroupDto) {
    if (!dto.name?.trim()) {
      throw new BadRequestException("Ponle un nombre al grupo.");
    }
    const order = await this.prisma.webMenuGroup.count({ where: { tenantId } });
    const row = await this.prisma.webMenuGroup.create({
      data: {
        tenantId,
        order,
        name: dto.name.trim(),
        ...(await this.groupData(tenantId, dto)),
      },
    });
    await this.sites.revalidateTenant(tenantId);
    return toGroupView(row);
  }

  async updateGroup(tenantId: string, id: string, dto: SaveWebMenuGroupDto) {
    await this.requireGroup(tenantId, id);
    const row = await this.prisma.webMenuGroup.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(await this.groupData(tenantId, dto)),
      },
    });
    await this.sites.revalidateTenant(tenantId);
    return toGroupView(row);
  }

  /** Borra el grupo; sus menús se quedan, sueltos. */
  async deleteGroup(tenantId: string, id: string) {
    await this.requireGroup(tenantId, id);
    await this.prisma.webMenuGroup.delete({ where: { id } });
    await this.sites.revalidateTenant(tenantId);
  }

  async reorderGroups(tenantId: string, ids: string[]) {
    const count = await this.prisma.webMenuGroup.count({
      where: { tenantId, id: { in: ids } },
    });
    if (count !== ids.length) {
      throw new NotFoundException();
    }
    await this.prisma.$transaction(
      ids.map((id, order) =>
        this.prisma.webMenuGroup.update({ where: { id }, data: { order } }),
      ),
    );
    await this.sites.revalidateTenant(tenantId);
    return this.groups(tenantId);
  }

  // ── Menús ─────────────────────────────────────────────────

  async createMenu(tenantId: string, dto: WebMenuDto) {
    if (!dto.name?.trim()) {
      throw new BadRequestException("Ponle un nombre al menú.");
    }
    await this.assertRefs(tenantId, dto);
    const slug = await this.freeSlug(
      tenantId,
      dto.slug ?? menuSlug(dto.name),
      null,
    );
    const order = await this.prisma.webMenu.count({
      where: { tenantId, groupId: dto.groupId ?? null },
    });
    const row = await this.prisma.webMenu.create({
      data: {
        ...(await this.menuData(tenantId, dto)),
        tenantId,
        name: dto.name.trim(),
        slug,
        order,
      } as Prisma.WebMenuUncheckedCreateInput,
    });
    await this.sites.revalidateTenant(tenantId);
    return this.menu(tenantId, row.id);
  }

  async updateMenu(tenantId: string, id: string, dto: WebMenuDto) {
    await this.requireMenu(tenantId, id);
    await this.assertRefs(tenantId, dto);
    const data = await this.menuData(tenantId, dto);
    if (dto.slug !== undefined) {
      data.slug = await this.freeSlug(tenantId, dto.slug, id, true);
    }
    await this.prisma.webMenu.update({ where: { id }, data });
    await this.sites.revalidateTenant(tenantId);
    return this.menu(tenantId, id);
  }

  async deleteMenu(tenantId: string, id: string) {
    await this.requireMenu(tenantId, id);
    await this.prisma.webMenu.delete({ where: { id } });
    await this.sites.revalidateTenant(tenantId);
  }

  /** Orden de los menús dentro de un grupo (o de los sueltos, con groupId null). */
  async reorderMenus(tenantId: string, dto: ReorderWebMenusDto) {
    const groupId = dto.groupId ?? null;
    if (groupId) {
      await this.requireGroup(tenantId, groupId);
    }
    const count = await this.prisma.webMenu.count({
      where: { tenantId, id: { in: dto.ids } },
    });
    if (count !== dto.ids.length) {
      throw new NotFoundException();
    }
    await this.prisma.$transaction(
      dto.ids.map((id, order) =>
        this.prisma.webMenu.update({ where: { id }, data: { order, groupId } }),
      ),
    );
    await this.sites.revalidateTenant(tenantId);
    return this.menus(tenantId);
  }

  // ── Web pública ───────────────────────────────────────────

  async publicMenus(tenantId: string) {
    const [groups, menus] = await Promise.all([
      this.prisma.webMenuGroup.findMany({ where: { tenantId } }),
      this.menus(tenantId, { visible: true }),
    ]);
    return toPublicMenus(groups, menus);
  }

  async publicMenu(tenantId: string, slug: string) {
    const [view] = await this.menus(tenantId, { slug, visible: true });
    if (!view?.published) {
      throw new NotFoundException();
    }
    const group = view.groupId
      ? await this.prisma.webMenuGroup.findUnique({
          where: { id: view.groupId },
        })
      : null;
    return toPublicDetail(view, !!group?.passwordHash);
  }

  /** Menús de un grupo con contraseña, si es la correcta. */
  async unlockGroup(tenantId: string, groupId: string, password: string) {
    const group = await this.prisma.webMenuGroup.findFirst({
      where: { id: groupId, tenantId, visible: true },
    });
    if (!group) {
      throw new NotFoundException();
    }
    if (
      group.passwordHash &&
      !(await bcrypt.compare(password, group.passwordHash))
    ) {
      throw new UnauthorizedException("Contraseña incorrecta.");
    }
    const menus = await this.menus(tenantId, { groupId, visible: true });
    return { menus: menus.filter((m) => m.published).map(toPublicCard) };
  }

  // ── Internos ──────────────────────────────────────────────

  private async groupData(tenantId: string, dto: SaveWebMenuGroupDto) {
    const data: Prisma.WebMenuGroupUncheckedUpdateInput = {};
    if (dto.description !== undefined) {
      data.description = dto.description?.trim() || null;
    }
    if (dto.visible !== undefined) {
      data.visible = dto.visible;
    }
    if (dto.password !== undefined) {
      data.passwordHash =
        dto.password === null ? null : await bcrypt.hash(dto.password, 10);
    }
    if (dto.translations !== undefined) {
      data.translations = sanitizeTranslations(
        dto.translations,
        await this.targetLocales(tenantId),
        GROUP_FIELDS,
      ) as Prisma.InputJsonValue;
    }
    return data as Omit<
      Prisma.WebMenuGroupUncheckedCreateInput,
      "tenantId" | "name"
    >;
  }

  private async menuData(tenantId: string, dto: WebMenuDto) {
    const data: Prisma.WebMenuUncheckedUpdateInput = {};
    const text = (v: string | null | undefined) =>
      v === undefined ? undefined : v?.trim() || null;
    if (dto.name !== undefined) {
      data.name = dto.name.trim();
    }
    if (dto.groupId !== undefined) {
      data.groupId = dto.groupId;
    }
    if (dto.label !== undefined) {
      data.label = text(dto.label);
    }
    if (dto.photoUrl !== undefined) {
      data.photoUrl = dto.photoUrl;
    }
    if (dto.posProductId !== undefined) {
      data.posProductId = dto.posProductId;
    }
    if (dto.manualPrice !== undefined) {
      data.manualPrice = dto.manualPrice;
    }
    if (dto.availabilityTag !== undefined) {
      data.availabilityTag = text(dto.availabilityTag);
    }
    if (dto.info !== undefined) {
      data.info = text(dto.info);
    }
    if (dto.schedule !== undefined) {
      data.schedule = text(dto.schedule);
    }
    if (dto.weekDays !== undefined) {
      data.weekDays = [...dto.weekDays].sort();
    }
    if (dto.startDate !== undefined) {
      data.startDate = dto.startDate
        ? new Date(dto.startDate.slice(0, 10))
        : null;
    }
    if (dto.endDate !== undefined) {
      data.endDate = dto.endDate ? new Date(dto.endDate.slice(0, 10)) : null;
    }
    if (dto.descriptionHtml !== undefined) {
      const html = dto.descriptionHtml
        ? sanitizeMenuHtml(dto.descriptionHtml)
        : "";
      data.descriptionHtml = hasVisibleText(html) ? html : null;
    }
    if (dto.pdfUrl !== undefined) {
      data.pdfUrl = dto.pdfUrl;
    }
    if (dto.visible !== undefined) {
      data.visible = dto.visible;
    }
    if (dto.translations !== undefined) {
      data.translations = sanitizeTranslations(
        dto.translations,
        await this.targetLocales(tenantId),
        MENU_FIELDS,
      ) as Prisma.InputJsonValue;
    }
    const start = dto.startDate?.slice(0, 10);
    const end = dto.endDate?.slice(0, 10);
    if (start && end && end < start) {
      throw new BadRequestException(
        "La fecha de fin es anterior a la de inicio.",
      );
    }
    return data;
  }

  /** Idiomas de la web distintos del principal. */
  private async targetLocales(tenantId: string): Promise<string[]> {
    const site = await this.prisma.webSite.findUnique({
      where: { tenantId },
      select: { defaultLocale: true, locales: true },
    });
    return (site?.locales ?? []).filter((l) => l !== site?.defaultLocale);
  }

  /**
   * Slug libre. Al crear se numera solo («menu-2»); al cambiarlo a mano,
   * uno repetido es un error para no mover otro menú sin querer.
   */
  private async freeSlug(
    tenantId: string,
    wanted: string,
    selfId: string | null,
    strict = false,
  ) {
    const base = menuSlug(wanted);
    const rows = await this.prisma.webMenu.findMany({
      where: {
        tenantId,
        slug: { startsWith: base },
        ...(selfId ? { id: { not: selfId } } : {}),
      },
      select: { slug: true },
    });
    const taken = new Set(rows.map((r) => r.slug));
    if (strict && taken.has(base)) {
      throw new BadRequestException(
        `Ya hay otro menú con la dirección «${base}».`,
      );
    }
    return uniqueSlug(base, taken);
  }

  private async assertRefs(tenantId: string, dto: WebMenuDto) {
    if (dto.groupId) {
      await this.requireGroup(tenantId, dto.groupId);
    }
    if (dto.posProductId) {
      const ok = await this.prisma.posProduct.count({
        where: { tenantId, id: dto.posProductId },
      });
      if (!ok) {
        throw new NotFoundException("El menú del TPV no existe.");
      }
    }
  }

  private async requireGroup(tenantId: string, id: string) {
    const row = await this.prisma.webMenuGroup.findFirst({
      where: { id, tenantId },
    });
    if (!row) {
      throw new NotFoundException("El grupo no existe.");
    }
    return row;
  }

  private async requireMenu(tenantId: string, id: string): Promise<WebMenu> {
    const row = await this.prisma.webMenu.findFirst({
      where: { id, tenantId },
    });
    if (!row) {
      throw new NotFoundException("El menú no existe.");
    }
    return row;
  }
}
