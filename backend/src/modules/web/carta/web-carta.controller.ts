import {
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
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Roles } from "../../../decorators/roles.decorator";
import { AuthGuard } from "../../../guards/auth.guard";
import { ModuleGuard, RequireModule } from "../../../guards/module.guard";
import { RolesGuard } from "../../../guards/roles.guard";
import { TenantGuard } from "../../../guards/tenant.guard";
import { PosCatalogService } from "./pos-catalog.service";
import {
  AddDishesFromPosDto,
  CreateWebDishDto,
  PosCatalogQueryDto,
  ReorderDto,
  SaveWebCategoryDto,
  SetFamilyExcludedDto,
  UpdateWebCategoryDto,
  UpdateWebDishDto,
} from "./web-carta.dto";
import { WebCartaEditService } from "./web-carta-edit.service";
import { WebCartaQueryService } from "./web-carta-query.service";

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
  ) {}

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
