import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  Req,
  Res,
  UseGuards,
  UseInterceptors,
  UploadedFiles,
  BadRequestException,
} from "@nestjs/common";
import { FilesInterceptor } from "@nestjs/platform-express";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiConsumes,
  ApiBearerAuth,
} from "@nestjs/swagger";
import { AlbaranesService } from "./albaranes.service";
import { ManualAlbaranService } from "./services/manual-albaran.service";
import { AuthGuard } from "../../guards/auth.guard";
import { TenantGuard } from "../../guards/tenant.guard";
import { ModuleGuard, RequireModule } from "../../guards/module.guard";
import {
  SectionAccessGuard,
  RequireSection,
} from "../../guards/section-access.guard";
import {
  CreateAlbaranDto,
  CreateAlbaranLineDto,
} from "./dto/create-albaran.dto";
import { ManualAlbaranDto } from "./dto/manual-albaran.dto";
import {
  UpdateAlbaranDateDto,
  UpdateAlbaranDto,
  UpdateAlbaranStatusDto,
  UpdateAlbaranLineDto,
  MatchLineDto,
  CorrectAlbaranLinePriceDto,
  CorrectAlbaranLineVatDto,
  CorrectAlbaranLineQuantityDto,
} from "./dto/update-albaran.dto";
import { AlbaranQueryDto } from "./dto/albaran-query.dto";
import {
  ApplyAlbaranReturnDto,
  CoverAlbaranReturnDto,
  CreateAlbaranReturnDto,
  DiscardAlbaranReturnDto,
} from "./dto/albaran-return.dto";
import { AlbaranReturnService } from "./services/albaran-return.service";
import { AlbaranReturnReceiptPdfService } from "./services/albaran-return-receipt-pdf.service";
import type { Response } from "express";

@ApiTags("Albaranes")
@ApiBearerAuth()
@Controller("api/v1/albaranes")
@UseGuards(AuthGuard, TenantGuard, ModuleGuard, SectionAccessGuard)
@RequireModule("albaranes")
@RequireSection("albaranes")
export class AlbaranesController {
  constructor(
    private readonly albaranesService: AlbaranesService,
    private readonly manualAlbaranService: ManualAlbaranService,
    private readonly albaranReturnService: AlbaranReturnService,
    private readonly returnReceiptPdf: AlbaranReturnReceiptPdfService,
  ) {}

  @Post()
  @ApiOperation({ summary: "Crear albarán manual" })
  @ApiResponse({ status: 201, description: "Albarán creado" })
  async create(@Body() dto: CreateAlbaranDto, @Req() req: any) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.create(dto, tenantId);
  }

  @Post("manual")
  @ApiOperation({ summary: "Alta manual de albarán con productos y stock" })
  @ApiResponse({ status: 201, description: "Albarán manual procesado" })
  @ApiResponse({ status: 400, description: "Datos inválidos" })
  async createManual(@Body() dto: ManualAlbaranDto, @Req() req: any) {
    const tenantId = req.user?.tenantId || dto.tenantId;
    return this.manualAlbaranService.process(dto, tenantId, req.user?.id);
  }

  @Post("from-upload")
  @ApiConsumes("multipart/form-data")
  @UseInterceptors(
    FilesInterceptor("file", 10, { limits: { fileSize: 10 * 1024 * 1024 } }),
  )
  @ApiOperation({ summary: "Crear albarán desde upload + OCR" })
  @ApiResponse({ status: 201, description: "Albarán creado desde OCR" })
  async createFromUpload(
    @UploadedFiles() files: Express.Multer.File[],
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    if (!files || files.length === 0) {
      throw new BadRequestException("No files uploaded");
    }

    // Extraer modelo IA, API key y pedido de origen del body (campos opcionales del FormData)
    const aiModel = req.body?.ai_model || undefined;
    const aiApiKey = req.body?.ai_api_key || undefined;
    const purchaseOrderId = req.body?.purchase_order_id || undefined;

    const albaran = await this.albaranesService.createFromUpload(
      files,
      tenantId,
      aiModel,
      aiApiKey,
      purchaseOrderId,
    );

    // Return format compatible with frontend upload hook: { products, albaran }
    return {
      albaran,
      products: (albaran.lines || []).map((line: any) => ({
        name: line.description,
        description: line.description,
        quantity: line.quantity,
        unit: line.unit,
        unit_price: line.unitPrice,
        // Neto del papel si el OCR lo trajo; si no, se recalcula del bruto.
        total_price:
          line.totalPrice ?? (line.quantity || 0) * (line.unitPrice || 0),
        supplier: (albaran as any).supplier?.name || "IMPORTADO",
        category: "",
        allergens: [],
        confidence: line.confidence ?? 0,
        matchStatus: line.matchStatus,
        matchedProductId: line.matchedProductId,
        suggestedProductId: line.suggestedProductId,
      })),
    };
  }

  @Get()
  @ApiOperation({ summary: "Listar albaranes" })
  @ApiResponse({ status: 200, description: "Lista de albaranes" })
  async findAll(@Query() query: AlbaranQueryDto, @Req() req: any) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.findAll(query, tenantId);
  }

  // Debe ir ANTES de @Get(":id") para que NestJS no lo capture como id.
  @Get("almacenes")
  @ApiOperation({
    summary: "Almacenes activos que se pueden elegir en un albarán",
  })
  @ApiResponse({ status: 200, description: "[{ id, name, isDefault }]" })
  async warehouseOptions(@Req() req: any) {
    return this.albaranesService.listWarehouseOptions(req.user?.tenantId);
  }

  // Debe ir ANTES de @Get(":id") para que NestJS no lo capture como id.
  // Números de los botones de estado del listado (Todos/Pendientes/Confirmados).
  @Get("status-counts")
  @ApiOperation({ summary: "Recuento de albaranes por estado" })
  @ApiResponse({ status: 200, description: "{ all, pending, confirmed }" })
  async statusCounts(
    @Query("since") since: string | undefined,
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    const validSince =
      since && /^\d{4}-\d{2}-\d{2}$/.test(since) ? since : undefined;
    return this.albaranesService.countByStatus(tenantId, validSince);
  }

  // Debe ir ANTES de @Get(":id") para que NestJS no lo capture como id.
  // Advisory-only: devuelve el albarán existente del mismo proveedor con el
  // mismo número, si lo hay. No bloquea el alta (ni manual ni OCR).
  @Get("check-duplicate")
  @ApiOperation({
    summary: "Comprobar si el número de albarán ya existe para el proveedor",
  })
  @ApiResponse({
    status: 200,
    description: "Albarán existente con ese número, o null",
  })
  async checkDuplicate(
    @Query("supplierId") supplierId: string | undefined,
    @Query("albaranNumber") albaranNumber: string | undefined,
    @Query("excludeId") excludeId: string | undefined,
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    const match = await this.albaranesService.checkDuplicate(
      tenantId,
      supplierId,
      albaranNumber,
      excludeId,
    );
    return { success: true, data: match };
  }

  // Debe ir ANTES de @Get(":id") para que NestJS no lo capture como id.
  @Get("returns/pending-credit-notes")
  @ApiOperation({
    summary: "Devoluciones de un proveedor pendientes de abono aparte",
  })
  async pendingCreditNotes(
    @Query("supplierId") supplierId: string | undefined,
    @Req() req: any,
  ) {
    if (!supplierId) {
      return { success: true, data: [] };
    }
    const data = await this.albaranReturnService.listPendingCreditNotes(
      req.user?.tenantId,
      supplierId,
    );
    return { success: true, data };
  }

  @Get(":id/returns")
  @ApiOperation({ summary: "Devoluciones al proveedor de un albarán" })
  async listReturns(@Param("id") id: string, @Req() req: any) {
    const data = await this.albaranReturnService.list(id, req.user?.tenantId);
    return { success: true, data };
  }

  @Post(":id/returns")
  @ApiOperation({
    summary:
      "Anotar una devolución al proveedor (con lineId+settlement se aplica ya)",
  })
  async createReturn(
    @Param("id") id: string,
    @Body() dto: CreateAlbaranReturnDto,
    @Req() req: any,
  ) {
    const data = await this.albaranReturnService.create(
      id,
      dto,
      req.user?.tenantId,
      req.user?.name,
    );
    return { success: true, data };
  }

  @Get(":id/returns/:returnId/receipt")
  @ApiOperation({ summary: "Justificante de la devolución en PDF" })
  async returnReceipt(
    @Param("id") id: string,
    @Param("returnId") returnId: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.returnReceiptPdf.generate(
      req.user?.tenantId,
      id,
      returnId,
    );
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
    res.send(buffer);
  }

  @Post(":id/returns/:returnId/apply")
  @ApiOperation({ summary: "Aplicar la devolución a una línea del albarán" })
  async applyReturn(
    @Param("id") id: string,
    @Param("returnId") returnId: string,
    @Body() dto: ApplyAlbaranReturnDto,
    @Req() req: any,
  ) {
    const data = await this.albaranReturnService.apply(
      id,
      returnId,
      dto,
      req.user?.tenantId,
    );
    return { success: true, data };
  }

  @Post(":id/returns/:returnId/unapply")
  @ApiOperation({ summary: "Deshacer una devolución aplicada (sin confirmar)" })
  async unapplyReturn(
    @Param("id") id: string,
    @Param("returnId") returnId: string,
    @Req() req: any,
  ) {
    const data = await this.albaranReturnService.unapply(
      id,
      returnId,
      req.user?.tenantId,
    );
    return { success: true, data };
  }

  @Post(":id/returns/:returnId/discard")
  @ApiOperation({ summary: "Descartar una devolución anotada" })
  async discardReturn(
    @Param("id") id: string,
    @Param("returnId") returnId: string,
    @Body() dto: DiscardAlbaranReturnDto,
    @Req() req: any,
  ) {
    const data = await this.albaranReturnService.discard(
      id,
      returnId,
      dto,
      req.user?.tenantId,
    );
    return { success: true, data };
  }

  @Put(":id/lines/:lineId/cover-return")
  @ApiOperation({
    summary: "Enlazar una línea de abono con la devolución que cubre",
  })
  async coverReturn(
    @Param("id") id: string,
    @Param("lineId") lineId: string,
    @Body() dto: CoverAlbaranReturnDto,
    @Req() req: any,
  ) {
    return this.albaranReturnService.coverReturn(
      id,
      lineId,
      dto.returnId,
      req.user?.tenantId,
    );
  }

  @Post(":id/lines")
  @ApiOperation({
    summary:
      "Añadir línea manual al albarán (en uno confirmado exige artículo y asienta stock/precios al crearla)",
  })
  @ApiResponse({ status: 201, description: "Línea añadida" })
  async addLine(
    @Param("id") id: string,
    @Body() dto: CreateAlbaranLineDto,
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.addLine(id, dto, tenantId);
  }

  @Get(":id")
  @ApiOperation({ summary: "Obtener albarán por ID" })
  @ApiResponse({ status: 200, description: "Detalle del albarán" })
  async findOne(@Param("id") id: string, @Req() req: any) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.findOneWithPricePreview(id, tenantId);
  }

  @Put(":id")
  @ApiOperation({ summary: "Actualizar cabecera del albarán" })
  @ApiResponse({ status: 200, description: "Albarán actualizado" })
  async update(
    @Param("id") id: string,
    @Body() dto: UpdateAlbaranDto,
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.update(id, dto, tenantId);
  }

  @Put(":id/date")
  @ApiOperation({
    summary: "Corregir la fecha del albarán (también si está confirmado)",
  })
  @ApiResponse({ status: 200, description: "Fecha corregida" })
  async updateDate(
    @Param("id") id: string,
    @Body() dto: UpdateAlbaranDateDto,
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.updateDate(id, dto, tenantId);
  }

  @Put(":id/status")
  @ApiOperation({ summary: "Transicionar estado del albarán" })
  @ApiResponse({ status: 200, description: "Estado actualizado" })
  async updateStatus(
    @Param("id") id: string,
    @Body() dto: UpdateAlbaranStatusDto,
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.updateStatus(id, dto.status, tenantId);
  }

  @Put(":id/lines/:lineId")
  @ApiOperation({ summary: "Actualizar línea del albarán" })
  @ApiResponse({ status: 200, description: "Línea actualizada" })
  async updateLine(
    @Param("id") id: string,
    @Param("lineId") lineId: string,
    @Body() dto: UpdateAlbaranLineDto,
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.updateLine(id, lineId, dto, tenantId);
  }

  @Put(":id/lines/:lineId/correct-price")
  @ApiOperation({
    summary:
      "Corregir el precio de una línea confirmada y re-sincronizar costes",
  })
  @ApiResponse({
    status: 200,
    description:
      "Precio corregido; oferta, coste, histórico y pedido actualizados",
  })
  async correctLinePrice(
    @Param("id") id: string,
    @Param("lineId") lineId: string,
    @Body() dto: CorrectAlbaranLinePriceDto,
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.correctConfirmedLinePrice(
      id,
      lineId,
      dto,
      tenantId,
    );
  }

  @Put(":id/lines/:lineId/correct-quantity")
  @ApiOperation({
    summary:
      "Corregir la cantidad de una línea confirmada y ajustar stock y lote",
  })
  @ApiResponse({
    status: 200,
    description: "Cantidad corregida; stock, lote e importe ajustados",
  })
  async correctLineQuantity(
    @Param("id") id: string,
    @Param("lineId") lineId: string,
    @Body() dto: CorrectAlbaranLineQuantityDto,
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.correctConfirmedLineQuantity(
      id,
      lineId,
      dto,
      tenantId,
    );
  }

  @Put(":id/lines/:lineId/correct-vat")
  @ApiOperation({
    summary: "Corregir el tipo de IVA de una línea de un albarán confirmado",
  })
  @ApiResponse({ status: 200, description: "IVA de la línea corregido" })
  async correctLineVat(
    @Param("id") id: string,
    @Param("lineId") lineId: string,
    @Body() dto: CorrectAlbaranLineVatDto,
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.correctConfirmedLineVat(
      id,
      lineId,
      dto,
      tenantId,
    );
  }

  @Post(":id/lines/:lineId/match")
  @ApiOperation({ summary: "Asignar producto a una línea" })
  @ApiResponse({ status: 200, description: "Producto asignado" })
  async matchLine(
    @Param("id") id: string,
    @Param("lineId") lineId: string,
    @Body() dto: MatchLineDto,
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.matchLine(
      id,
      lineId,
      dto.productId,
      tenantId,
      req.user?.id,
    );
  }

  @Delete(":id/lines/:lineId/match")
  @ApiOperation({ summary: "Quitar el artículo enlazado a una línea" })
  @ApiResponse({ status: 200, description: "Enlace quitado" })
  async unmatchLine(
    @Param("id") id: string,
    @Param("lineId") lineId: string,
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.unmatchLine(id, lineId, tenantId);
  }

  @Put(":id/lines/:lineId/confirm")
  @ApiOperation({ summary: "Confirmar línea del albarán" })
  @ApiResponse({ status: 200, description: "Línea confirmada" })
  async confirmLine(
    @Param("id") id: string,
    @Param("lineId") lineId: string,
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.setLineStatus(
      id,
      lineId,
      "CONFIRMADO",
      tenantId,
    );
  }

  @Put(":id/lines/:lineId/dismiss-suggestion")
  @ApiOperation({ summary: "Descartar la sugerencia automática de una línea" })
  @ApiResponse({ status: 200, description: "Sugerencia descartada" })
  async dismissSuggestion(
    @Param("id") id: string,
    @Param("lineId") lineId: string,
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.dismissSuggestion(id, lineId, tenantId);
  }

  @Put(":id/lines/:lineId/reject")
  @ApiOperation({ summary: "Rechazar línea del albarán" })
  @ApiResponse({ status: 200, description: "Línea rechazada" })
  async rejectLine(
    @Param("id") id: string,
    @Param("lineId") lineId: string,
    @Req() req: any,
  ) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.setLineStatus(
      id,
      lineId,
      "RECHAZADO",
      tenantId,
    );
  }

  @Delete(":id")
  @ApiOperation({ summary: "Eliminar albarán (solo PENDIENTE/REVISADO)" })
  @ApiResponse({ status: 200, description: "Albarán eliminado" })
  async remove(@Param("id") id: string, @Req() req: any) {
    const tenantId = req.user?.tenantId;
    return this.albaranesService.remove(id, tenantId);
  }
}
