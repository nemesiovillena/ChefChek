import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { BunnyStorageService } from "../../../common/bunny/bunny-storage.service";
import { storeUploadedImage } from "../../../common/utils/store-uploaded-image.util";
import { Roles } from "../../../decorators/roles.decorator";
import { AuthGuard } from "../../../guards/auth.guard";
import { ModuleGuard, RequireModule } from "../../../guards/module.guard";
import { RolesGuard } from "../../../guards/roles.guard";
import { TenantGuard } from "../../../guards/tenant.guard";
import { WebCartaTranslateService } from "./web-carta-translate.service";
import { PosCatalogService } from "./pos-catalog.service";
import {
  AddDishesFromPosDto,
  CreateWebDishDto,
  GenerateDishDescriptionDto,
  PosCatalogQueryDto,
  ReorderDto,
  SaveWebCategoryDto,
  SetFamilyExcludedDto,
  TranslateWebTextDto,
  UpdateWebCategoryDto,
  UpdateWebDishDto,
} from "./web-carta.dto";
import { WebCartaEditService } from "./web-carta-edit.service";
import { WebCartaQueryService } from "./web-carta-query.service";
import { WebCartaDescriptionService } from "./web-carta-description.service";
import { DEFAULT_DESCRIPTION_TONE } from "./web-carta-description-check.util";

/** Carta de la web y catálogo del TPV para elegir sus platos: solo gerencia. */
@ApiTags("Web")
@ApiBearerAuth()
@Controller("api/v1/web/carta")
@UseGuards(AuthGuard, TenantGuard, RolesGuard, ModuleGuard)
@RequireModule("web")
@Roles("ADMIN", "OWNER", "SUPERADMIN")
export class WebCartaController {
  constructor(
    private readonly query: WebCartaQueryService,
    private readonly edit: WebCartaEditService,
    private readonly pos: PosCatalogService,
    private readonly bunny: BunnyStorageService,
    private readonly translator: WebCartaTranslateService,
    private readonly descriptions: WebCartaDescriptionService,
  ) {}

  /** Propuesta de descripción con IA desde la ficha técnica del plato (no guarda). */
  @Post("dishes/:id/description-suggestion")
  suggestDescription(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: GenerateDishDescriptionDto,
  ) {
    return this.descriptions.suggest(
      req.tenantId,
      id,
      dto.tone ?? DEFAULT_DESCRIPTION_TONE,
    );
  }

  /** Propuesta de traducción de un plato a los idiomas de la web (no guarda). */
  @Post("translate")
  translate(@Req() req: any, @Body() dto: TranslateWebTextDto) {
    return this.translator.preview(req.tenantId, dto);
  }

  /** Traduce y guarda lo que falta de toda la carta, sin pisar lo escrito a mano. */
  @Post("translate-missing")
  translateMissing(@Req() req: any) {
    return this.translator.translateMissing(req.tenantId);
  }

  /** Foto de un plato (jpg, png o webp, hasta 5 MB): devuelve su URL para la ficha. */
  @Post("photos")
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: 5 * 1024 * 1024 } }),
  )
  async uploadPhoto(@UploadedFile() file?: Express.Multer.File) {
    if (
      !file ||
      !["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)
    ) {
      throw new BadRequestException("Sube una foto jpg, png o webp.");
    }
    return { photoUrl: await storeUploadedImage(this.bunny, "web", file) };
  }

  @Get("categories")
  categories(@Req() req: any) {
    return this.query.categories(req.tenantId);
  }

  @Post("categories")
  createCategory(@Req() req: any, @Body() dto: SaveWebCategoryDto) {
    return this.edit.createCategory(req.tenantId, dto);
  }

  @Put("categories/order")
  reorderCategories(@Req() req: any, @Body() dto: ReorderDto) {
    return this.edit.reorderCategories(req.tenantId, dto.ids);
  }

  @Patch("categories/:id")
  updateCategory(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: UpdateWebCategoryDto,
  ) {
    return this.edit.updateCategory(req.tenantId, id, dto);
  }

  @Delete("categories/:id")
  @HttpCode(204)
  deleteCategory(@Req() req: any, @Param("id") id: string) {
    return this.edit.deleteCategory(req.tenantId, id);
  }

  @Put("categories/:id/dishes/order")
  reorderDishes(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: ReorderDto,
  ) {
    return this.edit.reorderDishes(req.tenantId, id, dto.ids);
  }

  @Get("dishes")
  dishes(@Req() req: any) {
    return this.query.dishes(req.tenantId);
  }

  @Post("dishes")
  createDish(@Req() req: any, @Body() dto: CreateWebDishDto) {
    return this.edit.createDish(req.tenantId, dto);
  }

  @Post("dishes/from-pos")
  addFromPos(@Req() req: any, @Body() dto: AddDishesFromPosDto) {
    return this.edit.addFromPos(req.tenantId, dto);
  }

  @Patch("dishes/:id")
  updateDish(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: UpdateWebDishDto,
  ) {
    return this.edit.updateDish(req.tenantId, id, dto);
  }

  @Delete("dishes/:id")
  @HttpCode(204)
  deleteDish(@Req() req: any, @Param("id") id: string) {
    return this.edit.deleteDish(req.tenantId, id);
  }

  @Get("pos-catalog")
  posCatalog(@Req() req: any, @Query() q: PosCatalogQueryDto) {
    return this.pos.search(req.tenantId, {
      q: q.q,
      type: q.type,
      soldWithinDays: q.soldWithinDays,
      unsoldForDays: q.unsoldForDays,
      includeExcludedFamilies: q.includeExcludedFamilies === "true",
      includeInWeb: q.includeInWeb === "true",
      includeRetired: q.includeRetired === "true",
    });
  }

  @Get("pos-catalog/families")
  families(@Req() req: any) {
    return this.pos.families(req.tenantId);
  }

  @Put("pos-catalog/families")
  setFamilyExcluded(@Req() req: any, @Body() dto: SetFamilyExcludedDto) {
    return this.pos.setFamilyExcluded(
      req.tenantId,
      dto.source,
      dto.family,
      dto.excluded,
    );
  }
}
