import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { toPublicCarta } from "../carta/web-carta-public";
import { WebCartaQueryService } from "../carta/web-carta-query.service";
import { WebSiteService } from "../services/web-site.service";
import { UnlockWebMenuGroupDto } from "../menus/web-menu.dto";
import { WebMenuService } from "../menus/web-menu.service";

/**
 * API pública de solo lectura para la app `sites/`, sin autenticación.
 * Nunca devuelve ids internos ni nada que no se vea en la web. Un host sin
 * web, o una web en borrador sin vista previa válida, responde 404.
 * El límite es alto porque todas las visitas llegan desde el servidor de
 * `sites/`, que además guarda en caché la respuesta.
 */
@Controller("api/v1/public/web")
@Throttle({ default: { limit: 600, ttl: 60000 } })
export class PublicWebController {
  constructor(
    private readonly sites: WebSiteService,
    private readonly carta: WebCartaQueryService,
    private readonly menus: WebMenuService,
  ) {}

  @Get("resolve")
  resolve(@Query("host") host = "", @Query("preview") preview?: string) {
    return this.sites.requireVisible(host, preview);
  }

  /** Carta publicada: categorías visibles con sus platos, precios y alérgenos. */
  @Get("carta")
  async getCarta(@Query("host") host = "", @Query("preview") preview?: string) {
    const tenantId = await this.sites.requireVisibleTenantId(host, preview);
    const [categories, dishes] = await Promise.all([
      this.carta.categories(tenantId),
      this.carta.dishes(tenantId, { visible: true }),
    ]);
    return { categories: toPublicCarta(categories, dishes) };
  }

  /** Menús publicados: los sueltos y los grupos (los de contraseña, bloqueados). */
  @Get("menus")
  async getMenus(@Query("host") host = "", @Query("preview") preview?: string) {
    const tenantId = await this.sites.requireVisibleTenantId(host, preview);
    return this.menus.publicMenus(tenantId);
  }

  /** Página de un menú publicado. */
  @Get("menus/:slug")
  async getMenu(
    @Param("slug") slug: string,
    @Query("host") host = "",
    @Query("preview") preview?: string,
  ) {
    const tenantId = await this.sites.requireVisibleTenantId(host, preview);
    return this.menus.publicMenu(tenantId, slug);
  }

  /**
   * Menús de un grupo con contraseña. Los intentos fallidos se limitan por
   * grupo en el servicio (aquí todas las peticiones vienen de `sites/`).
   */
  @Post("menu-groups/:id/unlock")
  async unlockGroup(
    @Param("id") id: string,
    @Query("host") host = "",
    @Query("preview") preview: string | undefined,
    @Body() dto: UnlockWebMenuGroupDto,
  ) {
    const tenantId = await this.sites.requireVisibleTenantId(host, preview);
    return this.menus.unlockGroup(tenantId, id, dto.password);
  }
}
