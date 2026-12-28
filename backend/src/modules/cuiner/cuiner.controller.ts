import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { Response } from "express";
import { ApiTags } from "@nestjs/swagger";
import { CuinerExportStatus } from "@prisma/client";
import { AuthGuard } from "../../guards/auth.guard";
import { TenantGuard } from "../../guards/tenant.guard";
import { RolesGuard } from "../../guards/roles.guard";
import { ModuleGuard, RequireModule } from "../../guards/module.guard";
import { Roles } from "../../decorators/roles.decorator";
import { CuinerTenantRequiredGuard } from "./guards/cuiner-tenant-required.guard";
import { CuinerLinkSuggestionsService } from "./cuiner-link-suggestions.service";
import { CuinerConfigService } from "./cuiner-config.service";
import { CuinerExportService } from "./cuiner-export.service";
import { CuinerMenuSharesService } from "./cuiner-menu-shares.service";
import { CuinerMappingService } from "./cuiner-mapping.service";
import { CuinerOverviewService } from "./cuiner-overview.service";
import {
  CuinerSalesReportExportService,
  SALES_REPORT_CONTENT_TYPES,
} from "./cuiner-sales-report-export.service";
import { CuinerSalesReportService } from "./cuiner-sales-report.service";
import { CuinerSalesService } from "./cuiner-sales.service";
import { CuinerServingMeasuresService } from "./cuiner-serving-measures.service";
import { CuinerStockService } from "./cuiner-stock.service";
import {
  CreateServingMeasureDto,
  SalesReportExportQueryDto,
  SalesReportQueryDto,
  SetDishMapDto,
  DeleteDishMapsBulkDto,
  SetDishMapsBulkDto,
  MenuShareKeyDto,
  SetMenuShareDto,
  SetProductMapDto,
  SetSupplierMapDto,
  UpdateCuinerConfigDto,
  UpdateServingMeasureDto,
} from "./dto/cuiner.dto";

const ADMIN_ROLES = ["ADMIN", "OWNER", "SUPERADMIN"] as const;
/** Usan Cuiner: enlaces, envío de albaranes y aplicar ventas. */
const CUINER_ROLES = [...ADMIN_ROLES, "USER_CUINER"] as const;
/** Enviar albaranes a Cuiner: también la oficina (GESTION), que lleva los albaranes. */
const ALBARAN_SEND_ROLES = [...CUINER_ROLES, "GESTION"] as const;

/** Lo que AuthGuard y TenantGuard dejan en la petición. */
interface AuthedRequest {
  tenantId: string;
  user: { id: string };
}

/**
 * Gestión de la integración con Cuiner desde ChefChek: configuración del
 * conector, enlaces con los códigos de Cuiner y envío manual de albaranes.
 * Lo usan administradores y el rol USER_CUINER; cambiar la configuración del
 * conector (modo real, token, centro) queda solo para administradores.
 */
@ApiTags("Cuiner")
@Controller("api/v1/cuiner")
@UseGuards(
  AuthGuard,
  TenantGuard,
  CuinerTenantRequiredGuard,
  RolesGuard,
  ModuleGuard,
)
@RequireModule("cuiner")
@Roles(...CUINER_ROLES)
export class CuinerController {
  constructor(
    private readonly configService: CuinerConfigService,
    private readonly mappingService: CuinerMappingService,
    private readonly exportService: CuinerExportService,
    private readonly salesService: CuinerSalesService,
    private readonly overviewService: CuinerOverviewService,
    private readonly stockService: CuinerStockService,
    private readonly servingMeasuresService: CuinerServingMeasuresService,
    private readonly menuSharesService: CuinerMenuSharesService,
    private readonly linkSuggestionsService: CuinerLinkSuggestionsService,
    private readonly salesReportService: CuinerSalesReportService,
    private readonly salesReportExport: CuinerSalesReportExportService,
  ) {}

  // ─── Informe de ventas (facturación: solo gerencia) ────────────────────

  @Get("reports/sales")
  @Roles(...ADMIN_ROLES)
  salesReport(@Req() req: AuthedRequest, @Query() query: SalesReportQueryDto) {
    return this.salesReportService.build(req.tenantId, query);
  }

  @Get("reports/sales/export")
  @Roles(...ADMIN_ROLES)
  async exportSalesReport(
    @Req() req: AuthedRequest,
    @Query() query: SalesReportExportQueryDto,
    @Res() res: Response,
  ) {
    const { format, ...reportQuery } = query;
    const report = await this.salesReportService.build(
      req.tenantId,
      reportQuery,
    );
    const buffer =
      format === "csv"
        ? this.salesReportExport.toCsv(report)
        : format === "xlsx"
          ? await this.salesReportExport.toXlsx(report)
          : await this.salesReportExport.toPdf(report);
    res.set({
      "Content-Type": SALES_REPORT_CONTENT_TYPES[format],
      "Content-Disposition": `attachment; filename="${this.salesReportExport.fileName(report, format)}"`,
      "Cache-Control": "no-store",
    });
    res.send(buffer);
  }

  // ─── Configuración ─────────────────────────────────────────────────────

  @Get("config")
  async getStatus(@Req() req: AuthedRequest) {
    const [config, catalog, sales] = await Promise.all([
      this.configService.getConfig(req.tenantId),
      this.mappingService.getCatalogCounts(req.tenantId),
      this.salesService.countByStatus(req.tenantId),
    ]);
    return { config, catalog, sales };
  }

  @Put("config")
  @Roles(...ADMIN_ROLES)
  updateConfig(@Req() req: AuthedRequest, @Body() dto: UpdateCuinerConfigDto) {
    return this.configService.updateConfig(req.tenantId, dto);
  }

  @Post("config/connector-token")
  @Roles(...ADMIN_ROLES)
  regenerateToken(@Req() req: AuthedRequest) {
    return this.configService.regenerateConnectorToken(req.tenantId);
  }

  // ─── Enlaces ───────────────────────────────────────────────────────────

  @Get("maps")
  listMaps(@Req() req: AuthedRequest) {
    return this.mappingService.listMaps(req.tenantId);
  }

  @Put("maps/suppliers")
  setSupplierMap(@Req() req: AuthedRequest, @Body() dto: SetSupplierMapDto) {
    return this.mappingService.setSupplierMap(req.tenantId, dto);
  }

  @Delete("maps/suppliers/:supplierId")
  deleteSupplierMap(
    @Req() req: AuthedRequest,
    @Param("supplierId") supplierId: string,
  ) {
    return this.mappingService.deleteSupplierMap(req.tenantId, supplierId);
  }

  @Put("maps/products")
  setProductMap(@Req() req: AuthedRequest, @Body() dto: SetProductMapDto) {
    return this.mappingService.setProductMap(req.tenantId, dto);
  }

  @Delete("maps/products/:productId")
  deleteProductMap(
    @Req() req: AuthedRequest,
    @Param("productId") productId: string,
  ) {
    return this.mappingService.deleteProductMap(req.tenantId, productId);
  }

  @Put("maps/dishes")
  setDishMap(@Req() req: AuthedRequest, @Body() dto: SetDishMapDto) {
    return this.mappingService.setDishMap(req.tenantId, dto);
  }

  /** Platos vendidos sin enlazar, con la receta o el artículo propuesto. */
  @Get("maps/dishes/suggestions")
  linkSuggestions(@Req() req: AuthedRequest) {
    return this.linkSuggestionsService.list(req.tenantId);
  }

  @Put("maps/dishes/bulk")
  setDishMapsBulk(@Req() req: AuthedRequest, @Body() dto: SetDishMapsBulkDto) {
    return this.mappingService.setDishMaps(req.tenantId, dto.items);
  }

  /** Deshace un enlace en bloque. */
  @Post("maps/dishes/unlink-bulk")
  deleteDishMapsBulk(
    @Req() req: AuthedRequest,
    @Body() dto: DeleteDishMapsBulkDto,
  ) {
    return this.mappingService.deleteDishMaps(req.tenantId, dto.items);
  }

  @Delete("maps/dishes/:tipo/:producto")
  deleteDishMap(
    @Req() req: AuthedRequest,
    @Param("tipo") tipo: string,
    @Param("producto") producto: string,
  ) {
    return this.mappingService.deleteDishMap(req.tenantId, tipo, producto);
  }

  // ─── Platos compartidos dentro de un menú ───────────────────────────────

  @Get("menu-shares")
  listMenuShares(@Req() req: AuthedRequest) {
    return this.menuSharesService.list(req.tenantId);
  }

  @Put("menu-shares")
  setMenuShare(@Req() req: AuthedRequest, @Body() dto: SetMenuShareDto) {
    return this.menuSharesService.set(req.tenantId, dto);
  }

  @Delete("menu-shares/:menuTipo/:menuProducto/:producto")
  deleteMenuShare(@Req() req: AuthedRequest, @Param() key: MenuShareKeyDto) {
    return this.menuSharesService.remove(req.tenantId, key);
  }

  // ─── Medidas de servicio (chupito, copa, caña…) ─────────────────────────

  @Get("serving-measures")
  listServingMeasures(@Req() req: AuthedRequest) {
    return this.servingMeasuresService.list(req.tenantId);
  }

  @Post("serving-measures")
  createServingMeasure(
    @Req() req: AuthedRequest,
    @Body() dto: CreateServingMeasureDto,
  ) {
    return this.servingMeasuresService.create(req.tenantId, dto);
  }

  @Patch("serving-measures/:id")
  updateServingMeasure(
    @Req() req: AuthedRequest,
    @Param("id") id: string,
    @Body() dto: UpdateServingMeasureDto,
  ) {
    return this.servingMeasuresService.update(req.tenantId, id, dto);
  }

  @Delete("serving-measures/:id")
  deleteServingMeasure(@Req() req: AuthedRequest, @Param("id") id: string) {
    return this.servingMeasuresService.remove(req.tenantId, id);
  }

  // ─── Vistas para las pantallas de enlace ───────────────────────────────

  @Get("overview/suppliers")
  suppliersOverview(@Req() req: AuthedRequest) {
    return this.overviewService.suppliers(req.tenantId);
  }

  @Get("overview/products")
  productsOverview(
    @Req() req: AuthedRequest,
    @Query("search") search?: string,
    @Query("onlyUnmapped") onlyUnmapped?: string,
    @Query("page") page?: string,
  ) {
    return this.overviewService.products(req.tenantId, {
      search,
      onlyUnmapped: onlyUnmapped === "true",
      page: Number(page) || 1,
    });
  }

  @Get("overview/dishes")
  dishesOverview(
    @Req() req: AuthedRequest,
    @Query("tipo") tipo?: string,
    @Query("search") search?: string,
    @Query("onlyUnmapped") onlyUnmapped?: string,
    @Query("page") page?: string,
  ) {
    return this.overviewService.dishes(req.tenantId, {
      tipo,
      search,
      onlyUnmapped: onlyUnmapped === "true",
      page: Number(page) || 1,
    });
  }

  @Get("catalog/search")
  searchCatalog(
    @Req() req: AuthedRequest,
    @Query("kind") kind = "article",
    @Query("q") q = "",
  ) {
    return this.overviewService.searchCatalog(req.tenantId, kind, q);
  }

  // ─── Ventas → stock de ChefChek ────────────────────────────────────────

  @Get("sales/preview")
  salesPreview(@Req() req: AuthedRequest) {
    return this.stockService.preview(req.tenantId);
  }

  @Post("sales/apply")
  applySales(@Req() req: AuthedRequest) {
    return this.stockService.apply(req.tenantId);
  }

  @Post("sales/requeue-unmapped")
  requeueUnmapped(@Req() req: AuthedRequest) {
    return this.stockService.requeueUnmapped(req.tenantId);
  }

  // ─── Envío de albaranes ────────────────────────────────────────────────

  @Get("albaranes/:albaranId/preview")
  @Roles(...ALBARAN_SEND_ROLES)
  preview(@Req() req: AuthedRequest, @Param("albaranId") albaranId: string) {
    return this.exportService.preview(req.tenantId, albaranId);
  }

  @Get("albaranes/:albaranId/export")
  @Roles(...ALBARAN_SEND_ROLES)
  getExport(@Req() req: AuthedRequest, @Param("albaranId") albaranId: string) {
    return this.exportService.getForAlbaran(req.tenantId, albaranId);
  }

  @Post("albaranes/:albaranId/send")
  @Roles(...ALBARAN_SEND_ROLES)
  send(@Req() req: AuthedRequest, @Param("albaranId") albaranId: string) {
    return this.exportService.requestSend(req.tenantId, albaranId, req.user.id);
  }

  @Get("exports")
  listExports(
    @Req() req: AuthedRequest,
    @Query("status") status?: CuinerExportStatus,
  ) {
    const valid = status && status in CuinerExportStatus ? status : undefined;
    return this.exportService.list(req.tenantId, valid);
  }
}
