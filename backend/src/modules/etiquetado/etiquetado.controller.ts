import {
  BadRequestException,
  Body,
  Controller,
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
import type { Response } from "express";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AuthGuard } from "../../guards/auth.guard";
import { TenantGuard } from "../../guards/tenant.guard";
import { RolesGuard } from "../../guards/roles.guard";
import { Roles } from "../../decorators/roles.decorator";
import { ModuleGuard, RequireModule } from "../../guards/module.guard";
import {
  RequireSection,
  SectionAccessGuard,
} from "../../guards/section-access.guard";
import { FoodLabelService } from "./services/food-label.service";
import { FoodLabelContextService } from "./services/food-label-context.service";
import { FoodLabelPdfService } from "./services/food-label-pdf.service";
import { FoodLabelZplService } from "./services/food-label-zpl.service";
import { zplSpec } from "./constants/zpl-presets";
import { CreateFoodLabelDto } from "./dto/create-food-label.dto";
import { UpdateFoodLabelDto } from "./dto/update-food-label.dto";
import { FreezeFoodLabelDto } from "./dto/freeze-food-label.dto";
import { ListFoodLabelsDto } from "./dto/list-food-labels.dto";
import { VoidFoodLabelDto } from "./dto/void-food-label.dto";
import { RetireFoodLabelsDto } from "./dto/retire-food-labels.dto";
import { UpdateEtiquetadoConfigDto } from "./dto/update-etiquetado-config.dto";
import { SetDefaultLabelFormatDto } from "./dto/set-default-label-format.dto";
import { EtiquetadoConfigService } from "./services/etiquetado-config.service";
import { LabelPrintLogService } from "./services/label-print-log.service";
import { CreateLabelPrintLogDto } from "./dto/create-label-print-log.dto";

@ApiTags("Etiquetado")
@ApiBearerAuth()
@Controller("api/v1/etiquetado")
@UseGuards(AuthGuard, TenantGuard, RolesGuard, ModuleGuard, SectionAccessGuard)
@RequireModule("etiquetado")
@RequireSection("etiquetado")
export class EtiquetadoController {
  constructor(
    private readonly foodLabels: FoodLabelService,
    private readonly context: FoodLabelContextService,
    private readonly pdf: FoodLabelPdfService,
    private readonly zpl: FoodLabelZplService,
    private readonly config: EtiquetadoConfigService,
    private readonly printLogs: LabelPrintLogService,
  ) {}

  /** Resultado de un intento de impresión térmica (lo manda el navegador). */
  @Post("print-logs")
  @RequireSection("etiquetado.emit")
  async createPrintLog(@Req() req: any, @Body() dto: CreateLabelPrintLogDto) {
    return this.printLogs.create(
      req.tenantId,
      req.user,
      dto,
      req.headers?.["user-agent"],
    );
  }

  /** Últimas impresiones térmicas, para diagnosticar la etiquetadora. */
  @Get("print-logs")
  @Roles("ADMIN")
  async listPrintLogs(@Req() req: any, @Query("limit") limit?: string) {
    return this.printLogs.list(req.tenantId, Number(limit) || 50);
  }

  @Get("config")
  async getConfig(@Req() req: any) {
    return this.config.getConfig(req.tenantId);
  }

  @Put("config")
  @Roles("ADMIN")
  async updateConfig(@Req() req: any, @Body() dto: UpdateEtiquetadoConfigDto) {
    if (
      dto.thermalProfiles === undefined &&
      dto.defaultFormat === undefined &&
      dto.expiryWarningDays === undefined
    ) {
      throw new BadRequestException("Nada que actualizar");
    }
    if (dto.thermalProfiles !== undefined) {
      const profiles = await this.config.setThermalProfiles(
        req.tenantId,
        dto.thermalProfiles,
        req.user.id,
      );
      if (dto.defaultFormat !== undefined) {
        await this.config.setDefaultFormat(
          req.tenantId,
          req.user.id,
          dto.defaultFormat,
          profiles,
        );
      }
    } else if (dto.defaultFormat !== undefined) {
      await this.config.setDefaultFormat(
        req.tenantId,
        req.user.id,
        dto.defaultFormat,
      );
    }
    if (dto.expiryWarningDays !== undefined) {
      await this.config.setExpiryWarningDays(
        req.tenantId,
        dto.expiryWarningDays,
        req.user.id,
      );
    }
    return this.config.getConfig(req.tenantId);
  }

  /**
   * Cambiar el formato de impresión al cambiar el rollo. Lo hace cocina con su
   * propia cuenta, así que basta con poder emitir etiquetas; las medidas de
   * los rollos siguen siendo solo de administración (PUT /config).
   */
  @Put("config/default-format")
  @Roles("ADMIN", "USER")
  @RequireSection("etiquetado.emit")
  async setDefaultFormat(
    @Req() req: any,
    @Body() dto: SetDefaultLabelFormatDto,
  ) {
    await this.config.setDefaultFormat(
      req.tenantId,
      req.user.id,
      dto.defaultFormat,
    );
    return this.config.getConfig(req.tenantId);
  }

  @Post("labels")
  @Roles("ADMIN", "USER")
  @RequireSection("etiquetado.emit")
  async create(@Req() req: any, @Body() dto: CreateFoodLabelDto) {
    return this.foodLabels.create(req.tenantId, req.user, dto);
  }

  @Get("labels")
  async list(@Req() req: any, @Query() query: ListFoodLabelsDto) {
    return this.foodLabels.list(req.tenantId, query);
  }

  @Get("labels/:id")
  async getOne(@Req() req: any, @Param("id") id: string) {
    return this.foodLabels.getById(req.tenantId, id);
  }

  @Patch("labels/:id")
  @Roles("ADMIN", "USER")
  @RequireSection("etiquetado.emit")
  async update(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: UpdateFoodLabelDto,
  ) {
    return this.foodLabels.update(req.tenantId, req.user, id, dto);
  }

  @Get("labels/:id/pdf")
  @RequireSection("etiquetado.emit")
  async pdfLabel(
    @Req() req: any,
    @Res() res: Response,
    @Param("id") id: string,
    @Query("format") format?: string,
    @Query("copies") copies?: string,
    @Query("reprint") reprint?: string,
  ) {
    const label = await this.foodLabels.getById(req.tenantId, id);
    const spec = await this.config.resolveSpec(req.tenantId, format);
    const buffer = await this.pdf.generate(label, spec, Number(copies) || 1);
    if (reprint === "1") {
      await this.foodLabels.markReprinted(req.tenantId, id);
    }
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="etiqueta-${label.lotNumber}.pdf"`,
      "Content-Length": buffer.length,
    });
    res.send(buffer);
  }

  /** ZPL crudo para etiquetadoras térmicas Zebra (envío directo por USB vía Zebra Browser Print). */
  @Get("labels/:id/zpl")
  @RequireSection("etiquetado.emit")
  async zplLabel(
    @Req() req: any,
    @Res() res: Response,
    @Param("id") id: string,
    @Query("format") format?: string,
    @Query("copies") copies?: string,
    @Query("reprint") reprint?: string,
  ) {
    const label = await this.foodLabels.getById(req.tenantId, id);
    const profile = await this.config.resolveThermalProfile(
      req.tenantId,
      format,
    );
    const spec = zplSpec(profile.widthMm, profile.heightMm, profile.dpi);
    const zpl = this.zpl.generate(label, spec, Number(copies) || 1);
    if (reprint === "1") {
      await this.foodLabels.markReprinted(req.tenantId, id);
    }
    res.set({
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `inline; filename="etiqueta-${label.lotNumber}.zpl"`,
    });
    res.send(zpl);
  }

  @Post("labels/:id/void")
  @Roles("ADMIN", "USER")
  @RequireSection("etiquetado.emit")
  async void(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: VoidFoodLabelDto,
  ) {
    return this.foodLabels.void(req.tenantId, id, dto.reason, req.user);
  }

  /** Congela una etiqueta ya emitida (cualquier día, si no había caducado). */
  @Post("labels/:id/freeze")
  @Roles("ADMIN", "USER")
  @RequireSection("etiquetado.emit")
  async freeze(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: FreezeFoodLabelDto,
  ) {
    return this.foodLabels.freeze(req.tenantId, req.user, id, dto);
  }

  /** Marca como gastadas/desechadas (una o varias) — cierra sus alertas de caducidad. */
  @Post("labels/retire")
  @Roles("ADMIN", "USER")
  @RequireSection("etiquetado.emit")
  async retire(@Req() req: any, @Body() dto: RetireFoodLabelsDto) {
    return this.foodLabels.retire(
      req.tenantId,
      req.user,
      dto.ids,
      dto.disposition,
    );
  }

  @Post("labels/:id/unretire")
  @Roles("ADMIN", "USER")
  @RequireSection("etiquetado.emit")
  async unretire(@Req() req: any, @Param("id") id: string) {
    return this.foodLabels.unretire(req.tenantId, req.user, id);
  }

  @Get("responsibles")
  @RequireSection("etiquetado.emit")
  async responsibles(@Req() req: any) {
    return this.foodLabels.listResponsibleCandidates(req.tenantId);
  }

  @Get("product-options")
  @RequireSection("etiquetado.emit")
  async productOptions(@Req() req: any, @Query("search") search?: string) {
    return this.context.searchProducts(req.tenantId, search);
  }

  @Get("prep-context")
  @RequireSection("etiquetado.emit")
  async prepContext(
    @Req() req: any,
    @Query("recipeId") recipeId?: string,
    @Query("productId") productId?: string,
  ) {
    if (recipeId) {
      return this.context.forRecipe(req.tenantId, recipeId);
    }
    if (productId) {
      return this.context.forProduct(req.tenantId, productId);
    }
    throw new BadRequestException("Indica recipeId o productId");
  }
}
