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
import { WebCartaTranslateService } from "../carta/web-carta-translate.service";
import {
  ReorderIdsDto,
  ReorderWebMenusDto,
  SaveWebMenuGroupDto,
  TranslateWebMenuDto,
  WebMenuDto,
} from "./web-menu.dto";
import { WebMenuService } from "./web-menu.service";

const FILE_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

/** Menús de la web y sus grupos: solo gerencia. */
@ApiTags("Web")
@ApiBearerAuth()
@Controller("api/v1/web/menus")
@UseGuards(AuthGuard, TenantGuard, RolesGuard, ModuleGuard)
@RequireModule("web")
@Roles("ADMIN", "OWNER", "SUPERADMIN")
export class WebMenuController {
  constructor(
    private readonly menus: WebMenuService,
    private readonly translator: WebCartaTranslateService,
    private readonly bunny: BunnyStorageService,
  ) {}

  @Get("groups")
  groups(@Req() req: any) {
    return this.menus.groups(req.tenantId);
  }

  @Post("groups")
  createGroup(@Req() req: any, @Body() dto: SaveWebMenuGroupDto) {
    return this.menus.createGroup(req.tenantId, dto);
  }

  @Put("groups/order")
  reorderGroups(@Req() req: any, @Body() dto: ReorderIdsDto) {
    return this.menus.reorderGroups(req.tenantId, dto.ids);
  }

  @Patch("groups/:id")
  updateGroup(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: SaveWebMenuGroupDto,
  ) {
    return this.menus.updateGroup(req.tenantId, id, dto);
  }

  @Delete("groups/:id")
  deleteGroup(@Req() req: any, @Param("id") id: string) {
    return this.menus.deleteGroup(req.tenantId, id);
  }

  /** Foto o PDF de un menú (jpg, png, webp o pdf, hasta 10 MB). */
  @Post("files")
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: 10 * 1024 * 1024 } }),
  )
  async upload(@UploadedFile() file?: Express.Multer.File) {
    if (!file || !FILE_TYPES.includes(file.mimetype)) {
      throw new BadRequestException("Sube una foto (jpg, png, webp) o un PDF.");
    }
    return { url: await storeUploadedImage(this.bunny, "web", file) };
  }

  /** Propuesta de traducción de un menú a los idiomas de la web (no guarda). */
  @Post("translate")
  translate(@Req() req: any, @Body() dto: TranslateWebMenuDto) {
    return this.translator.previewMenu(req.tenantId, dto.fields);
  }

  @Get()
  list(@Req() req: any) {
    return this.menus.menus(req.tenantId);
  }

  @Post()
  create(@Req() req: any, @Body() dto: WebMenuDto) {
    return this.menus.createMenu(req.tenantId, dto);
  }

  @Put("order")
  reorder(@Req() req: any, @Body() dto: ReorderWebMenusDto) {
    return this.menus.reorderMenus(req.tenantId, dto);
  }

  @Patch(":id")
  update(@Req() req: any, @Param("id") id: string, @Body() dto: WebMenuDto) {
    return this.menus.updateMenu(req.tenantId, id, dto);
  }

  @Delete(":id")
  remove(@Req() req: any, @Param("id") id: string) {
    return this.menus.deleteMenu(req.tenantId, id);
  }
}
