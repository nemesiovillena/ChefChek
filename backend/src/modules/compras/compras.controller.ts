import {
  BadRequestException,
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
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { assertAllowedImageType } from "../../common/utils/image-upload.util";
import { storeUploadedImage } from "../../common/utils/store-uploaded-image.util";
import { BunnyStorageService } from "../../common/bunny/bunny-storage.service";
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { LocationsService } from "./services/locations.service";
import { PurchaseListService } from "./services/purchase-list.service";
import { PurchaseOrderService } from "./services/purchase-order.service";
import { PurchaseOrderStatusService } from "./services/purchase-order-status.service";
import {
  isIncidentKind,
  isIncidentResolution,
  PurchaseOrderIncidentService,
} from "./services/purchase-order-incident.service";
import { PurchaseOrderPdfService } from "./services/purchase-order-pdf.service";
import { PurchaseOrderConfigService } from "./services/purchase-order-config.service";
import { OrderSendingService } from "./services/order-sending.service";
import { OrderReconciliationService } from "./services/order-reconciliation.service";
import { InvoiceService } from "./services/invoice.service";
import { PriceAgreementService } from "./services/price-agreement.service";
import { AgreedPriceReviewService } from "./services/agreed-price-review.service";
import { ReviewAgreedPricesDto } from "./dto/agreed-price-review.dto";
import { OfferResolutionService } from "./services/offer-resolution.service";
import { CatalogImportService } from "./services/catalog-import.service";
import { CheaperSupplierService } from "./services/cheaper-supplier.service";
import { CatalogComparisonService } from "./services/catalog-comparison.service";
import { PurchaseScheduleService } from "./services/purchase-schedule.service";
import { PurchaseAnalyticsService } from "./services/purchase-analytics.service";
import { MailService } from "../mail/mail.service";
import { CreateLocationDto, UpdateLocationDto } from "./dto/location.dto";
import { SendOrderDto } from "./dto/send-order.dto";
import { SmtpConfigDto, SmtpTestDto } from "../mail/dto/smtp-config.dto";
import { CreateInvoiceDto, InvoicesQueryDto } from "./dto/invoice.dto";
import {
  PriceDeviationsQueryDto,
  UpdatePriceDeviationDto,
  UpdatePriceToleranceDto,
} from "./dto/price-deviation.dto";
import { UpdateCatalogImportLineDto } from "./dto/catalog-import.dto";
import {
  CreatePurchaseScheduleDto,
  SchedulePurchaseOrderDto,
  UpdatePurchaseScheduleDto,
} from "./dto/purchase-schedule.dto";
import {
  AnalyticsQueryDto,
  PriceComparisonQueryDto,
} from "./dto/purchase-analytics.dto";
import {
  CreatePurchaseListDto,
  GenerateOrderDto,
  UpdatePurchaseListDto,
} from "./dto/purchase-list.dto";
import {
  CreatePurchaseOrderDto,
  PurchaseOrdersQueryDto,
  RevertPurchaseOrderDto,
  TransitionPurchaseOrderDto,
  UpdatePurchaseOrderDto,
  UpdatePurchaseOrderIncidentDto,
} from "./dto/purchase-order.dto";
import { UpdatePurchaseOrderConfigDto } from "./dto/purchase-order-config.dto";
import { Roles } from "../../decorators/roles.decorator";
import { AuthGuard } from "../../guards/auth.guard";
import { TenantGuard } from "../../guards/tenant.guard";
import { RolesGuard } from "../../guards/roles.guard";
import { ModuleGuard, RequireModule } from "../../guards/module.guard";
import {
  AllowWriteForRoles,
  ReadOnlyForRoles,
  ReadOnlyRolesGuard,
} from "../../guards/read-only-roles.guard";
import {
  SectionAccessGuard,
  RequireSection,
  RequireSectionAny,
} from "../../guards/section-access.guard";
import { PurchaseListScopeService } from "../role-access/purchase-list-scope.service";

/**
 * Pedidos, listas y programaciones (con sus buscadores y la lista de locales)
 * se abren con Compras entero o con el permiso por persona «compras-pedidos».
 * El resto de Compras (catálogos, facturas, desviaciones, analítica…) exige
 * la sección completa.
 */
const PEDIDOS_SECTIONS = ["compras", "compras-pedidos"];

@ApiTags("Compras")
@ApiBearerAuth()
@Controller("api/v1/compras")
@UseGuards(
  AuthGuard,
  TenantGuard,
  RolesGuard,
  ModuleGuard,
  SectionAccessGuard,
  ReadOnlyRolesGuard,
)
@RequireModule("compras")
@RequireSection("compras")
// La oficina (GESTION) consulta pedidos y listas, pero no los crea ni envía.
@ReadOnlyForRoles("GESTION")
export class ComprasController {
  constructor(
    private readonly locationsService: LocationsService,
    private readonly purchaseListService: PurchaseListService,
    private readonly purchaseOrderService: PurchaseOrderService,
    private readonly purchaseOrderStatusService: PurchaseOrderStatusService,
    private readonly purchaseOrderPdfService: PurchaseOrderPdfService,
    private readonly purchaseOrderConfigService: PurchaseOrderConfigService,
    private readonly orderSendingService: OrderSendingService,
    private readonly orderReconciliationService: OrderReconciliationService,
    private readonly invoiceService: InvoiceService,
    private readonly priceAgreementService: PriceAgreementService,
    private readonly offerResolutionService: OfferResolutionService,
    private readonly cheaperSupplierService: CheaperSupplierService,
    private readonly catalogImportService: CatalogImportService,
    private readonly catalogComparisonService: CatalogComparisonService,
    private readonly purchaseScheduleService: PurchaseScheduleService,
    private readonly purchaseAnalyticsService: PurchaseAnalyticsService,
    private readonly mailService: MailService,
    private readonly bunny: BunnyStorageService,
    private readonly purchaseListScope: PurchaseListScopeService,
    private readonly purchaseOrderIncidentService: PurchaseOrderIncidentService,
    private readonly agreedPriceReviewService: AgreedPriceReviewService,
  ) {}

  /** Alcance de quien entra solo con «compras-pedidos»; null = sin límite. */
  private scopeOf(req: any) {
    return this.purchaseListScope.resolve(req.tenantId, req.user);
  }

  /** Comprueba que el pedido entra en el alcance de la persona (si no, 404). */
  private async assertOrderScope(req: any, orderId: string) {
    await this.purchaseListScope.assertOrder(
      req.tenantId,
      await this.scopeOf(req),
      orderId,
    );
  }

  // ── Texto fijo del pedido al proveedor (generado desde lista) ──

  @Get("config-pedido")
  @Roles("ADMIN", "USER", "VIEWER")
  @ApiOperation({
    summary: "Texto fijo añadido a los pedidos generados desde lista",
  })
  async getPurchaseOrderConfig(@Req() req: any) {
    const data = await this.purchaseOrderConfigService.getConfig(req.tenantId);
    return { success: true, data };
  }

  @Patch("config-pedido")
  @Roles("ADMIN")
  @ApiOperation({ summary: "Editar el texto fijo del pedido al proveedor" })
  async updatePurchaseOrderConfig(
    @Req() req: any,
    @Body() dto: UpdatePurchaseOrderConfigDto,
  ) {
    const data = await this.purchaseOrderConfigService.updateConfig(
      req.tenantId,
      dto,
      req.user?.id,
    );
    return { success: true, data };
  }

  // ── Configuración SMTP del tenant (envío de pedidos por email) ──

  @Get("smtp")
  @Roles("ADMIN")
  @ApiOperation({ summary: "Configuración SMTP (nunca devuelve el password)" })
  async getSmtpConfig(@Req() req: any) {
    const data = await this.mailService.getPublicConfig(req.tenantId);
    return { success: true, data };
  }

  @Put("smtp")
  @Roles("ADMIN")
  @ApiOperation({ summary: "Guardar configuración SMTP (password cifrado)" })
  async saveSmtpConfig(@Req() req: any, @Body() dto: SmtpConfigDto) {
    const data = await this.mailService.saveConfig(
      req.tenantId,
      dto,
      req.user?.id,
    );
    return { success: true, data };
  }

  @Post("smtp/test")
  @Roles("ADMIN")
  @ApiOperation({ summary: "Enviar email de prueba con la config guardada" })
  async testSmtp(@Req() req: any, @Body() dto: SmtpTestDto) {
    const data = await this.mailService.sendTest(req.tenantId, dto.to);
    return { success: true, data };
  }

  // ── Selectores de artículo/proveedor propios de Compras ──

  @Get("product-options")
  @Roles("ADMIN", "USER", "VIEWER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({
    summary:
      "Artículos para los selectores de Compras (catálogo del proveedor o búsqueda)",
  })
  async productOptions(
    @Req() req: any,
    @Query("supplierId") supplierId?: string,
    @Query("search") search?: string,
  ) {
    const scope = await this.scopeOf(req);
    if (scope && supplierId && !scope.supplierIds.includes(supplierId)) {
      return { success: true, data: [] };
    }
    const data = await this.purchaseListService.productOptions(req.tenantId, {
      supplierId,
      search,
      supplierIds: scope?.supplierIds,
    });
    return { success: true, data };
  }

  @Get("supplier-options")
  @Roles("ADMIN", "USER", "VIEWER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({
    summary: "Proveedores activos para los selectores de Compras",
  })
  async supplierOptions(@Req() req: any) {
    const scope = await this.scopeOf(req);
    const all = await this.purchaseListService.supplierOptions(req.tenantId);
    const data = scope
      ? all.filter((s) => scope.supplierIds.includes(s.id))
      : all;
    return { success: true, data };
  }

  // ── Listas de compra (checklist por proveedor) ──

  @Get("listas")
  @Roles("ADMIN", "USER", "VIEWER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "Listar listas de compra" })
  async findAllLists(@Req() req: any) {
    const scope = await this.scopeOf(req);
    const all = await this.purchaseListService.findAll(req.tenantId);
    const data = scope ? all.filter((l) => scope.listIds.includes(l.id)) : all;
    return { success: true, data };
  }

  @Post("listas")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "Crear lista de compra" })
  async createList(@Req() req: any, @Body() dto: CreatePurchaseListDto) {
    this.purchaseListScope.assertUnrestricted(
      await this.scopeOf(req),
      "Solo gerencia puede crear listas de compra",
    );
    const data = await this.purchaseListService.create(req.tenantId, dto);
    return { success: true, data };
  }

  @Get("listas/:id")
  @Roles("ADMIN", "USER", "VIEWER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "Detalle de una lista de compra" })
  async findOneList(@Req() req: any, @Param("id") id: string) {
    this.purchaseListScope.assertList(await this.scopeOf(req), id);
    const data = await this.purchaseListService.findOne(req.tenantId, id);
    return { success: true, data };
  }

  @Get("listas/:id/mas-baratos")
  @Roles("ADMIN", "USER", "VIEWER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({
    summary:
      "Artículos del proveedor de la lista que otro proveedor tiene más baratos",
  })
  async findCheaperForList(@Req() req: any, @Param("id") id: string) {
    const scope = await this.scopeOf(req);
    this.purchaseListScope.assertList(scope, id);
    const list = await this.purchaseListService.findOne(req.tenantId, id);
    const data = await this.cheaperSupplierService.findCheaper(
      req.tenantId,
      list.supplierId,
      scope?.supplierIds,
    );
    return { success: true, data };
  }

  @Patch("listas/:id")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "Actualizar lista (items reemplaza el checklist)" })
  async updateList(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: UpdatePurchaseListDto,
  ) {
    this.purchaseListScope.assertList(await this.scopeOf(req), id);
    const data = await this.purchaseListService.update(req.tenantId, id, dto);
    return { success: true, data };
  }

  @Delete("listas/:id")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "Eliminar (soft) una lista de compra" })
  async removeList(@Req() req: any, @Param("id") id: string) {
    this.purchaseListScope.assertUnrestricted(
      await this.scopeOf(req),
      "Solo gerencia puede eliminar listas de compra",
    );
    const data = await this.purchaseListService.remove(req.tenantId, id);
    return { success: true, data };
  }

  @Post("listas/:id/generar-pedido")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({
    summary:
      "Generar pedido BORRADOR desde la lista (cantidades sugeridas por stock mín/máx si no se envía selección)",
  })
  async generateOrderFromList(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: GenerateOrderDto,
  ) {
    this.purchaseListScope.assertList(await this.scopeOf(req), id);
    const data = await this.purchaseListService.generateOrder(
      req.tenantId,
      id,
      req.user?.id,
      dto,
    );
    return { success: true, data };
  }

  // ── Pedidos de compra ──

  @Get("pedidos")
  @Roles("ADMIN", "USER", "VIEWER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "Listar pedidos (paginado y filtrable)" })
  async findAllOrders(@Req() req: any, @Query() query: PurchaseOrdersQueryDto) {
    const scope = await this.scopeOf(req);
    return this.purchaseOrderService.findAll(
      req.tenantId,
      query,
      scope?.supplierIds,
    );
  }

  @Post("pedidos")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "Crear pedido manual (BORRADOR)" })
  async createOrder(@Req() req: any, @Body() dto: CreatePurchaseOrderDto) {
    this.purchaseListScope.assertUnrestricted(
      await this.scopeOf(req),
      "Haz el pedido desde una de tus listas",
    );
    const data = await this.purchaseOrderService.create(
      req.tenantId,
      req.user?.id,
      dto,
    );
    return { success: true, data };
  }

  @Get("pedidos/pendientes-recepcion")
  @Roles("ADMIN", "USER", "VIEWER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({
    summary:
      "Pedidos enviados/parciales de un proveedor cercanos a una fecha, para vincular un albarán",
  })
  async findPendingReception(
    @Req() req: any,
    @Query("supplierId") supplierId: string,
    @Query("date") date?: string,
  ) {
    const scope = await this.scopeOf(req);
    if (!this.purchaseListScope.hasSupplier(scope, supplierId)) {
      return { success: true, data: [] };
    }
    const data = await this.orderReconciliationService.suggestOrders(
      req.tenantId,
      supplierId,
      date ? new Date(date) : undefined,
    );
    return { success: true, data };
  }

  @Get("pedidos/:id")
  @Roles("ADMIN", "USER", "VIEWER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "Detalle de pedido con líneas y eventos" })
  async findOneOrder(@Req() req: any, @Param("id") id: string) {
    await this.assertOrderScope(req, id);
    const data = await this.purchaseOrderService.findOne(req.tenantId, id);
    return { success: true, data };
  }

  @Get("pedidos/:id/envio")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({
    summary: "Vista previa de envío: texto, canales del proveedor y wa.me",
  })
  async getSendPreview(@Req() req: any, @Param("id") id: string) {
    await this.assertOrderScope(req, id);
    const data = await this.orderSendingService.getSendPreview(
      req.tenantId,
      id,
    );
    return { success: true, data };
  }

  @Post("pedidos/:id/enviar")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({
    summary:
      "Enviar pedido: EMAIL envía vía SMTP con PDF adjunto; WHATSAPP/PHONE/WEB registran el envío manual",
  })
  @ApiResponse({ status: 400, description: "Canal no admitido o SMTP fallido" })
  async sendOrder(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: SendOrderDto,
  ) {
    await this.assertOrderScope(req, id);
    const data = await this.orderSendingService.send(
      req.tenantId,
      id,
      req.user?.id,
      dto.channel,
    );
    return { success: true, data };
  }

  @Post("pedidos/:id/programar")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({
    summary:
      "Programar pedidos recurrentes como este: copia sus artículos a una lista nueva y crea una programación (BORRADOR + notificación en el día/hora elegidos, nunca envía)",
  })
  @ApiResponse({
    status: 400,
    description: "El pedido no tiene artículos de catálogo",
  })
  async schedulePurchaseOrder(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: SchedulePurchaseOrderDto,
  ) {
    this.purchaseListScope.assertUnrestricted(
      await this.scopeOf(req),
      "Solo gerencia puede programar pedidos nuevos desde un pedido",
    );
    const data = await this.purchaseScheduleService.createFromOrder(
      req.tenantId,
      req.user?.id,
      id,
      dto,
    );
    return { success: true, data };
  }

  @Get("pedidos/:id/pdf")
  @Roles("ADMIN", "USER", "VIEWER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "PDF del pedido" })
  async getOrderPdf(@Req() req: any, @Param("id") id: string, @Res() res: any) {
    await this.assertOrderScope(req, id);
    const order = await this.purchaseOrderService.findOne(req.tenantId, id);
    const pdf = await this.purchaseOrderPdfService.generate(req.tenantId, id);
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${order.orderNumber}.pdf"`,
      "Content-Length": pdf.length,
    });
    res.send(pdf);
  }

  @Patch("pedidos/:id/estado")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "Transicionar estado del pedido" })
  @ApiResponse({ status: 400, description: "Transición no válida" })
  async transitionOrder(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: TransitionPurchaseOrderDto,
  ) {
    await this.assertOrderScope(req, id);
    const data = await this.purchaseOrderStatusService.transition(
      req.tenantId,
      id,
      dto.status,
      req.user?.id,
      dto.reason,
    );
    return { success: true, data };
  }

  @Post("pedidos/:id/incidencias")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({
    summary:
      "Anotar una incidencia del pedido (productos, qué pasó, solución, nota y foto); queda abierta hasta cerrarla y no cambia el estado",
  })
  @ApiConsumes("multipart/form-data")
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  async reportOrderIncident(
    @Req() req: any,
    @Param("id") id: string,
    @Body("description") description: string | undefined,
    @Body("productIds") productIdsRaw: string | string[] | undefined,
    @Body("kind") kind: string | undefined,
    @Body("resolution") resolution: string | undefined,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    await this.assertOrderScope(req, id);
    // Multipart: productIds llega como campo repetido o como JSON.
    const productIds = parseIdList(productIdsRaw);
    const note = description?.trim() || null;
    // Sin producto elegido, el texto es lo único que explica el error.
    if (productIds.length === 0 && (!note || note.length < 10)) {
      throw new BadRequestException(
        "Elige el producto o describe el error (mínimo 10 caracteres).",
      );
    }
    if (kind && !isIncidentKind(kind)) {
      throw new BadRequestException("Tipo de incidencia no válido.");
    }
    if (resolution && !isIncidentResolution(resolution)) {
      throw new BadRequestException("Solución no válida.");
    }

    let photoUrl: string | null = null;
    if (file) {
      assertAllowedImageType(file);
      photoUrl = await storeUploadedImage(this.bunny, "pedidos-compra", file);
    }

    await this.purchaseOrderIncidentService.create(
      req.tenantId,
      id,
      req.user?.id,
      {
        productIds,
        kind: kind && isIncidentKind(kind) ? kind : "OTRO",
        resolution:
          resolution && isIncidentResolution(resolution) ? resolution : null,
        note,
        photoUrl,
      },
    );
    const data = await this.purchaseOrderService.findOne(req.tenantId, id);
    return { success: true, data };
  }

  @Patch("pedidos/:id/incidencias/:incidentId")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({
    summary: "Cambiar la solución de una incidencia del pedido o cerrarla",
  })
  async updateOrderIncident(
    @Req() req: any,
    @Param("id") id: string,
    @Param("incidentId") incidentId: string,
    @Body() dto: UpdatePurchaseOrderIncidentDto,
  ) {
    await this.assertOrderScope(req, id);
    await this.purchaseOrderIncidentService.update(
      req.tenantId,
      id,
      incidentId,
      req.user?.id,
      { ...dto, resolutionNote: dto.resolutionNote?.trim() || null },
    );
    const data = await this.purchaseOrderService.findOne(req.tenantId, id);
    return { success: true, data };
  }

  @Patch("pedidos/:id/deshacer-envio")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({
    summary: "Volver a BORRADOR un pedido de WhatsApp que no se llegó a enviar",
  })
  @ApiResponse({ status: 400, description: "No está enviado por WhatsApp" })
  @ApiResponse({
    status: 409,
    description: "Hay recepción o albarán vinculado",
  })
  async undoWhatsappSend(@Req() req: any, @Param("id") id: string) {
    await this.assertOrderScope(req, id);
    const data = await this.purchaseOrderStatusService.undoWhatsappSend(
      req.tenantId,
      id,
      req.user?.id,
    );
    return { success: true, data };
  }

  @Patch("pedidos/:id/revertir")
  @Roles("ADMIN")
  @ApiOperation({
    summary:
      "Corrección administrativa: fuerza la vuelta a BORRADOR desde ENVIADO/RECIBIDO_PARCIAL/RECIBIDO/CANCELADO",
  })
  @ApiResponse({
    status: 400,
    description: "El estado actual no admite revertir",
  })
  @ApiResponse({
    status: 409,
    description:
      "Hay recepción o albarán vinculado, requiere corrección manual",
  })
  async revertOrder(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: RevertPurchaseOrderDto,
  ) {
    const data = await this.purchaseOrderStatusService.revertToDraft(
      req.tenantId,
      id,
      req.user?.id,
      dto.reason,
    );
    return { success: true, data };
  }

  @Patch("pedidos/:id")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "Editar pedido (solo BORRADOR o PENDIENTE_ENVIO)" })
  @ApiResponse({
    status: 400,
    description: "Solo BORRADOR y PENDIENTE_ENVIO son editables",
  })
  async updateOrder(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: UpdatePurchaseOrderDto,
  ) {
    await this.assertOrderScope(req, id);
    const data = await this.purchaseOrderService.update(req.tenantId, id, dto);
    return { success: true, data };
  }

  @Delete("pedidos/:id")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "Eliminar (soft) pedido BORRADOR o CANCELADO" })
  @ApiResponse({ status: 400, description: "Estado no eliminable" })
  async removeOrder(@Req() req: any, @Param("id") id: string) {
    await this.assertOrderScope(req, id);
    const data = await this.purchaseOrderService.remove(req.tenantId, id);
    return { success: true, data };
  }

  // ── Facturas (registro mínimo, enlazado a albarán/pedido) ──

  @Get("facturas")
  @Roles("ADMIN", "USER", "VIEWER")
  @ApiOperation({ summary: "Listar facturas (filtrable por albarán o pedido)" })
  async findAllInvoices(@Req() req: any, @Query() query: InvoicesQueryDto) {
    const data = await this.invoiceService.findAll(req.tenantId, query);
    return { success: true, data };
  }

  @Post("facturas")
  // Las facturas de pedido son trabajo de oficina: GESTION sí escribe aquí.
  @AllowWriteForRoles("GESTION")
  @Roles("ADMIN", "USER")
  @ApiOperation({ summary: "Registrar factura mínima" })
  async createInvoice(@Req() req: any, @Body() dto: CreateInvoiceDto) {
    const data = await this.invoiceService.create(req.tenantId, dto);
    return { success: true, data };
  }

  @Delete("facturas/:id")
  // Las facturas de pedido son trabajo de oficina: GESTION sí escribe aquí.
  @AllowWriteForRoles("GESTION")
  @Roles("ADMIN", "USER")
  @ApiOperation({ summary: "Eliminar (soft) una factura" })
  async removeInvoice(@Req() req: any, @Param("id") id: string) {
    const data = await this.invoiceService.remove(req.tenantId, id);
    return { success: true, data };
  }

  // ── Precios pactados: tolerancia global y desviaciones ──

  @Get("tolerancia")
  @Roles("ADMIN", "USER", "VIEWER")
  @ApiOperation({
    summary: "Tolerancia % global de desviación de precio pactado",
  })
  async getTolerance(@Req() req: any) {
    const tolerancePercent = await this.priceAgreementService.getTolerance(
      req.tenantId,
    );
    return { success: true, data: { tolerancePercent } };
  }

  @Put("tolerancia")
  @Roles("ADMIN")
  @ApiOperation({ summary: "Actualizar la tolerancia % global" })
  async setTolerance(@Req() req: any, @Body() dto: UpdatePriceToleranceDto) {
    const data = await this.priceAgreementService.setTolerance(
      req.tenantId,
      dto.tolerancePercent,
      req.user?.id,
    );
    return { success: true, data };
  }

  @Get("desviaciones")
  @Roles("ADMIN", "USER", "VIEWER")
  @ApiOperation({
    summary: "Listar desviaciones de precio pactado (filtrable)",
  })
  async findAllDeviations(
    @Req() req: any,
    @Query() query: PriceDeviationsQueryDto,
  ) {
    const data = await this.priceAgreementService.findAll(req.tenantId, query);
    return { success: true, data };
  }

  @Patch("desviaciones/:id")
  @Roles("ADMIN", "USER")
  @ApiOperation({
    summary: "Cambiar estado de una desviación (pendiente/reclamada/resuelta)",
  })
  @ApiResponse({ status: 404, description: "Desviación no encontrada" })
  async updateDeviation(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: UpdatePriceDeviationDto,
  ) {
    const data = await this.priceAgreementService.updateStatus(
      req.tenantId,
      id,
      dto,
    );
    return { success: true, data };
  }

  @Get("precios-pactados/repasar")
  @Roles("ADMIN", "USER", "VIEWER")
  @ApiOperation({
    summary: "Pactados que no coinciden con el último precio pagado",
  })
  async listAgreedPricesToReview(@Req() req: any) {
    const data = await this.agreedPriceReviewService.list(req.tenantId);
    return { success: true, data };
  }

  @Post("precios-pactados/repasar")
  @Roles("ADMIN")
  @ApiOperation({
    summary: "Decidir varios pactados: precio de ahora, mantener u otro precio",
  })
  async reviewAgreedPrices(
    @Req() req: any,
    @Body() dto: ReviewAgreedPricesDto,
  ) {
    const data = await this.agreedPriceReviewService.review(
      req.tenantId,
      dto.decisions,
    );
    return { success: true, data };
  }

  // ── Catálogos/tarifas de proveedor (importación vía IA) ──

  @Get("catalogos")
  @Roles("ADMIN", "USER", "VIEWER")
  @ApiOperation({ summary: "Listar importaciones de catálogo" })
  async findAllCatalogImports(@Req() req: any) {
    const data = await this.catalogImportService.findAll(req.tenantId);
    return { success: true, data };
  }

  @Post("catalogos")
  @Roles("ADMIN", "USER")
  @ApiConsumes("multipart/form-data")
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: 10 * 1024 * 1024 } }),
  )
  @ApiOperation({
    summary:
      "Subir tarifa/catálogo (imagen o PDF) y extraer líneas propuestas vía IA",
  })
  @ApiResponse({
    status: 400,
    description: "Falta la key de IA o la extracción falló",
  })
  async createCatalogImport(
    @Req() req: any,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException("No se ha subido ningún archivo");
    }
    const { supplierId, ai_model: aiModel, ai_api_key: aiApiKey } = req.body;
    if (!supplierId) {
      throw new BadRequestException("Falta supplierId");
    }
    if (!aiModel || !aiApiKey) {
      throw new BadRequestException(
        "Se requiere modelo y API key de IA para leer catálogos",
      );
    }
    const data = await this.catalogImportService.createFromUpload(
      req.tenantId,
      supplierId,
      req.user?.id,
      {
        buffer: file.buffer,
        filename: file.originalname,
        mimetype: file.mimetype,
      },
      aiModel,
      aiApiKey,
    );
    return { success: true, data };
  }

  @Get("catalogos/comparar")
  @Roles("ADMIN", "USER", "VIEWER")
  @ApiOperation({
    summary:
      "Comparar líneas en crudo entre 2+ catálogos ya extraídos (sin aplicar)",
  })
  @ApiQuery({
    name: "ids",
    description: "IDs de importación de catálogo separados por coma",
  })
  async compareCatalogImports(@Req() req: any, @Query("ids") ids?: string) {
    const catalogImportIds = (ids ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
    const data = await this.catalogComparisonService.compare(
      req.tenantId,
      catalogImportIds,
    );
    return { success: true, data };
  }

  @Get("catalogos/:id")
  @Roles("ADMIN", "USER", "VIEWER")
  @ApiOperation({ summary: "Detalle de una importación con sus líneas" })
  async findOneCatalogImport(@Req() req: any, @Param("id") id: string) {
    const data = await this.catalogImportService.findOne(req.tenantId, id);
    return { success: true, data };
  }

  @Patch("catalogos/:id/lineas/:lineId")
  @Roles("ADMIN", "USER")
  @ApiOperation({
    summary: "Aceptar/rechazar una línea propuesta, o reasignar su artículo",
  })
  async updateCatalogImportLine(
    @Req() req: any,
    @Param("id") id: string,
    @Param("lineId") lineId: string,
    @Body() dto: UpdateCatalogImportLineDto,
  ) {
    const data = await this.catalogImportService.updateLine(
      req.tenantId,
      id,
      lineId,
      dto,
    );
    return { success: true, data };
  }

  @Post("catalogos/:id/aplicar")
  @Roles("ADMIN", "USER")
  @ApiOperation({
    summary:
      "Aplicar las líneas ACEPTADA: crea/actualiza ofertas y evalúa precios pactados",
  })
  @ApiResponse({
    status: 400,
    description: "Sin líneas aceptadas o sin artículo asignado",
  })
  async applyCatalogImport(@Req() req: any, @Param("id") id: string) {
    const data = await this.catalogImportService.apply(
      req.tenantId,
      id,
      req.user?.id,
    );
    return { success: true, data };
  }

  @Post("catalogos/:id/descartar")
  @Roles("ADMIN", "USER")
  @ApiOperation({ summary: "Descartar la importación sin aplicar nada" })
  async discardCatalogImport(@Req() req: any, @Param("id") id: string) {
    const data = await this.catalogImportService.discard(req.tenantId, id);
    return { success: true, data };
  }

  @Delete("catalogos/:id")
  @Roles("ADMIN", "USER")
  @ApiOperation({
    summary: "Borrar el registro de una importación de catálogo",
  })
  async removeCatalogImport(@Req() req: any, @Param("id") id: string) {
    await this.catalogImportService.remove(req.tenantId, id);
    return { success: true };
  }

  // ── Comparativa de proveedores y activación de oferta por local ──

  @Get("comparativa")
  @Roles("ADMIN", "USER", "VIEWER")
  @ApiOperation({
    summary:
      "Ofertas de un artículo con precio normalizado por unidad de referencia y mejor precio destacado",
  })
  async compareOffers(
    @Req() req: any,
    @Query("productId") productId: string,
    @Query("locationId") locationId?: string,
  ) {
    if (!productId) {
      throw new BadRequestException("Falta productId");
    }
    const data = await this.offerResolutionService.compareOffers(
      req.tenantId,
      productId,
      locationId,
    );
    return { success: true, data };
  }

  @Put("ofertas/:offerId/local/:locationId")
  @Roles("ADMIN", "USER")
  @ApiOperation({
    summary: "Activar/desactivar una oferta para un local puntual",
  })
  async setOfferLocationOverride(
    @Req() req: any,
    @Param("offerId") offerId: string,
    @Param("locationId") locationId: string,
    @Body("enabled") enabled: boolean,
  ) {
    await this.offerResolutionService.setLocationOverride(
      req.tenantId,
      offerId,
      locationId,
      enabled,
    );
    return { success: true };
  }

  // ── Programaciones de pedidos (Sprint 6) ──

  @Get("programaciones")
  @Roles("ADMIN", "USER", "VIEWER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "Listar programaciones de pedidos" })
  async findAllPurchaseSchedules(@Req() req: any) {
    const scope = await this.scopeOf(req);
    const all = await this.purchaseScheduleService.findAll(req.tenantId);
    const data = scope
      ? all.filter((p) => scope.listIds.includes(p.listId))
      : all;
    return { success: true, data };
  }

  @Get("programaciones/:id")
  @Roles("ADMIN", "USER", "VIEWER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "Detalle de una programación" })
  async findOnePurchaseSchedule(@Req() req: any, @Param("id") id: string) {
    await this.purchaseListScope.assertSchedule(
      req.tenantId,
      await this.scopeOf(req),
      id,
    );
    const data = await this.purchaseScheduleService.findOne(req.tenantId, id);
    return { success: true, data };
  }

  @Post("programaciones")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({
    summary:
      "Crear una programación: genera BORRADOR + notificación en el día/hora configurados, nunca envía",
  })
  async createPurchaseSchedule(
    @Req() req: any,
    @Body() dto: CreatePurchaseScheduleDto,
  ) {
    const scope = await this.scopeOf(req);
    this.purchaseListScope.assertList(scope, dto.listId);
    if (!this.purchaseListScope.hasSupplier(scope, dto.supplierId)) {
      throw new BadRequestException("El proveedor no es el de tu lista");
    }
    const data = await this.purchaseScheduleService.create(
      req.tenantId,
      req.user?.id,
      dto,
    );
    return { success: true, data };
  }

  @Patch("programaciones/:id")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({
    summary: "Actualizar días/hora/local/activación de una programación",
  })
  async updatePurchaseSchedule(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: UpdatePurchaseScheduleDto,
  ) {
    await this.purchaseListScope.assertSchedule(
      req.tenantId,
      await this.scopeOf(req),
      id,
    );
    const data = await this.purchaseScheduleService.update(
      req.tenantId,
      id,
      dto,
    );
    return { success: true, data };
  }

  @Delete("programaciones/:id")
  @Roles("ADMIN", "USER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "Eliminar una programación" })
  async removePurchaseSchedule(@Req() req: any, @Param("id") id: string) {
    await this.purchaseListScope.assertSchedule(
      req.tenantId,
      await this.scopeOf(req),
      id,
    );
    await this.purchaseScheduleService.remove(req.tenantId, id);
    return { success: true };
  }

  // ── Analítica de compras (Sprint 7) ──

  @Get("analitica/top-gasto")
  @Roles("ADMIN", "USER", "VIEWER")
  @ApiOperation({
    summary: "Top-20 artículos por gasto real, con % individual y acumulado",
  })
  async analyticsTopSpend(@Req() req: any, @Query() query: AnalyticsQueryDto) {
    const data = await this.purchaseAnalyticsService.topSpend(
      req.tenantId,
      query,
    );
    return { success: true, data };
  }

  @Get("analitica/por-proveedor")
  @Roles("ADMIN", "USER", "VIEWER")
  @ApiOperation({
    summary: "Totales, ticket medio y plazo medio de entrega por proveedor",
  })
  async analyticsBySupplier(
    @Req() req: any,
    @Query() query: AnalyticsQueryDto,
  ) {
    const data = await this.purchaseAnalyticsService.bySupplier(
      req.tenantId,
      query,
    );
    return { success: true, data };
  }

  @Get("analitica/desviaciones")
  @Roles("ADMIN", "USER", "VIEWER")
  @ApiOperation({
    summary: "Evolución semanal de desviaciones de precio pactado",
  })
  async analyticsDeviations(
    @Req() req: any,
    @Query() query: AnalyticsQueryDto,
  ) {
    const data = await this.purchaseAnalyticsService.deviationsOverTime(
      req.tenantId,
      query,
    );
    return { success: true, data };
  }

  @Get("analitica/comparativa")
  @Roles("ADMIN", "USER", "VIEWER")
  @ApiOperation({ summary: "Serie de precios por proveedor para un artículo" })
  async analyticsPriceComparison(
    @Req() req: any,
    @Query() query: PriceComparisonQueryDto,
  ) {
    const data = await this.purchaseAnalyticsService.priceComparison(
      req.tenantId,
      query,
    );
    return { success: true, data };
  }

  // ── Locales (multi-local) ──

  @Get("locales")
  @Roles("ADMIN", "USER", "VIEWER")
  @RequireSectionAny(...PEDIDOS_SECTIONS)
  @ApiOperation({ summary: "Listar locales del tenant" })
  @ApiResponse({ status: 200, description: "Listado de locales" })
  async findAllLocations(@Req() req: any) {
    const data = await this.locationsService.findAll(req.tenantId);
    return { success: true, data };
  }

  @Post("locales")
  @Roles("ADMIN")
  @ApiOperation({ summary: "Crear un local" })
  @ApiResponse({ status: 201, description: "Local creado" })
  async createLocation(@Req() req: any, @Body() dto: CreateLocationDto) {
    const data = await this.locationsService.create(req.tenantId, dto);
    return { success: true, data };
  }

  @Patch("locales/:id")
  @Roles("ADMIN")
  @ApiOperation({ summary: "Actualizar un local" })
  @ApiResponse({ status: 200, description: "Local actualizado" })
  @ApiResponse({ status: 404, description: "Local no encontrado" })
  async updateLocation(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: UpdateLocationDto,
  ) {
    const data = await this.locationsService.update(req.tenantId, id, dto);
    return { success: true, data };
  }

  @Delete("locales/:id")
  @Roles("ADMIN")
  @ApiOperation({ summary: "Eliminar (soft) un local no predeterminado" })
  @ApiResponse({ status: 200, description: "Local eliminado" })
  @ApiResponse({
    status: 400,
    description: "El local por defecto no puede eliminarse",
  })
  async removeLocation(@Req() req: any, @Param("id") id: string) {
    const data = await this.locationsService.remove(req.tenantId, id);
    return { success: true, data };
  }
}

/** Lista de ids de un campo multipart: repetido, JSON o separado por comas. */
function parseIdList(raw: string | string[] | undefined): string[] {
  if (!raw) {
    return [];
  }
  if (Array.isArray(raw)) {
    return raw.filter(Boolean);
  }
  const text = raw.trim();
  if (text.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(text);
      return Array.isArray(parsed)
        ? parsed.filter((v): v is string => typeof v === "string" && !!v)
        : [];
    } catch {
      throw new BadRequestException("Lista de productos no válida.");
    }
  }
  return text
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
}
