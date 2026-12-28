import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
  Req,
} from "@nestjs/common";
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
  ApiBearerAuth,
} from "@nestjs/swagger";
import { AuthGuard } from "../../guards/auth.guard";
import { TenantGuard } from "../../guards/tenant.guard";
import { RolesGuard } from "../../guards/roles.guard";
import { ModuleGuard, RequireModule } from "../../guards/module.guard";
import {
  SectionAccessGuard,
  RequireSection,
} from "../../guards/section-access.guard";
import { WarehousesService } from "./almacenes.service";
import { InventoryService } from "./inventory.service";
import { StockUnitReviewService } from "./stock-unit-review.service";
import { InventoryMoveOutService } from "./inventory-move-out.service";
import { InventoryRecipesService } from "./inventory-recipes.service";
import { InventoryCountEntryService } from "./inventory-count-entry.service";
import { ProductBarcodeService } from "./product-barcode.service";
import { StorageWarehouseService } from "./storage-warehouse.service";
import {
  CreateWarehouseDto,
  UpdateWarehouseDto,
  CreateStockMovementDto,
  StockDto,
  CreateInventoryDto,
  AddInventoryCountEntryDto,
  AddInventoryRecipeEntryDto,
  CompleteInventoryDto,
  MoveOutOfWarehouseDto,
  SetProductShelfDto,
  SetProductBarcodeDto,
  SetStorageWarehouseDto,
  StockQueryDto,
  TransferStockDto,
  ConfirmStockUnitsDto,
} from "./dto/almacenes.dto";

@ApiTags("Almacenes")
@Controller("api/v1/almacenes")
@UseGuards(AuthGuard, TenantGuard, RolesGuard, ModuleGuard, SectionAccessGuard)
@RequireModule("almacenes")
@RequireSection("almacenes")
export class AlmacenesController {
  constructor(
    private readonly warehousesService: WarehousesService,
    private readonly inventoryService: InventoryService,
    private readonly stockUnitReviewService: StockUnitReviewService,
    private readonly countEntryService: InventoryCountEntryService,
    private readonly inventoryRecipes: InventoryRecipesService,
    private readonly barcodeService: ProductBarcodeService,
    private readonly storageService: StorageWarehouseService,
    private readonly moveOutService: InventoryMoveOutService,
  ) {}

  // Revisión de unidades del stock (antes de las rutas con :id)
  @Get("revisar-unidades")
  @ApiOperation({ summary: "Artículos con dudas en la unidad de su stock" })
  async listStockUnitReview(@Req() req: any) {
    return this.stockUnitReviewService.list(req.tenantId);
  }

  @Get("revisar-unidades/resumen")
  @ApiOperation({ summary: "Cuántos artículos tienen dudas de unidades" })
  async countStockUnitReview(@Req() req: any) {
    return this.stockUnitReviewService.count(req.tenantId);
  }

  @Post("revisar-unidades/:productId")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Confirmar el stock de un artículo en su unidad" })
  @ApiParam({ name: "productId" })
  async confirmStockUnits(
    @Req() req: any,
    @Param("productId") productId: string,
    @Body() dto: ConfirmStockUnitsDto,
  ) {
    return this.stockUnitReviewService.confirm(req.tenantId, productId, dto);
  }

  // Gestión de Almacenes
  @Post()
  @ApiOperation({ summary: "Crear un nuevo almacén" })
  @ApiResponse({ status: 201, description: "Almacén creado exitosamente" })
  @ApiResponse({ status: 400, description: "Datos inválidos" })
  async createWarehouse(@Req() req: any, @Body() dto: CreateWarehouseDto) {
    return await this.warehousesService.createWarehouse(req.tenantId, dto);
  }

  @Get()
  @ApiOperation({ summary: "Listar todos los almacenes del tenant" })
  @ApiResponse({ status: 200, description: "Lista de almacenes" })
  async getWarehouses(@Req() req: any) {
    return await this.warehousesService.getWarehouses(req.tenantId);
  }

  // Debe ir ANTES de @Get(":id") para que NestJS no lo capture como id.
  @Get("inventarios")
  @ApiOperation({ summary: "Listar inventarios" })
  async getInventories(@Req() req: any) {
    return await this.inventoryService.list(req.tenantId);
  }

  // Dónde se guarda cada cosa (antes de las rutas con :id)
  @Get("donde-se-guarda")
  @ApiOperation({
    summary: "Almacén de cada categoría y de los artículos que van aparte",
  })
  async getStoragePlaces(@Req() req: any) {
    return this.storageService.list(req.tenantId);
  }

  @Put("donde-se-guarda/categorias/:categoryId")
  @ApiOperation({ summary: "Elegir dónde se guarda una categoría" })
  async setCategoryStorage(
    @Req() req: any,
    @Param("categoryId") categoryId: string,
    @Body() dto: SetStorageWarehouseDto,
  ) {
    return this.storageService.setCategory(
      req.tenantId,
      categoryId,
      dto.warehouseId ?? null,
    );
  }

  @Put("donde-se-guarda/articulos/:productId")
  @ApiOperation({ summary: "Elegir dónde se guarda un artículo" })
  async setProductStorage(
    @Req() req: any,
    @Param("productId") productId: string,
    @Body() dto: SetStorageWarehouseDto,
  ) {
    return this.storageService.setProduct(
      req.tenantId,
      productId,
      dto.warehouseId ?? null,
    );
  }

  @Get(":id")
  @ApiOperation({ summary: "Obtener un almacén por ID" })
  @ApiParam({ name: "id", description: "ID del almacén" })
  @ApiResponse({ status: 200, description: "Almacén encontrado" })
  @ApiResponse({ status: 404, description: "Almacén no encontrado" })
  async getWarehouseById(@Req() req: any, @Param("id") id: string) {
    return await this.warehousesService.getWarehouseById(id, req.tenantId);
  }

  @Get(":id/articulos")
  @ApiOperation({ summary: "Artículos que se guardan o hay en un almacén" })
  @ApiParam({ name: "id", description: "ID del almacén" })
  async getWarehouseArticles(@Req() req: any, @Param("id") id: string) {
    return this.storageService.listArticles(req.tenantId, id);
  }

  @Put(":id")
  @ApiOperation({ summary: "Actualizar un almacén" })
  @ApiParam({ name: "id", description: "ID del almacén" })
  @ApiResponse({ status: 200, description: "Almacén actualizado exitosamente" })
  @ApiResponse({ status: 404, description: "Almacén no encontrado" })
  async updateWarehouse(
    @Req() req: any,
    @Param("id") id: string,
    @Body() dto: UpdateWarehouseDto,
  ) {
    return await this.warehousesService.updateWarehouse(id, req.tenantId, dto);
  }

  @Put(":id/predeterminado")
  @ApiOperation({ summary: "Marcar un almacén como predeterminado" })
  @ApiParam({ name: "id", description: "ID del almacén" })
  @ApiResponse({
    status: 200,
    description: "Almacén predeterminado actualizado",
  })
  @ApiResponse({ status: 404, description: "Almacén no encontrado" })
  async setDefaultWarehouse(@Req() req: any, @Param("id") id: string) {
    return await this.warehousesService.setDefaultWarehouse(id, req.tenantId);
  }

  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Eliminar un almacén" })
  @ApiParam({ name: "id", description: "ID del almacén" })
  @ApiResponse({ status: 204, description: "Almacén eliminado exitosamente" })
  async deleteWarehouse(@Req() req: any, @Param("id") id: string) {
    return await this.warehousesService.deleteWarehouse(id, req.tenantId);
  }

  // Control de Stock
  @Get("stock/consulta")
  @ApiOperation({ summary: "Consultar stock con filtros" })
  @ApiResponse({ status: 200, description: "Stock consultado exitosamente" })
  async getStock(@Req() req: any, @Query() query: StockQueryDto) {
    return await this.warehousesService.getStock(req.tenantId, query);
  }

  @Put("stock/actualizar")
  @ApiOperation({ summary: "Actualizar stock manualmente" })
  @ApiResponse({ status: 200, description: "Stock actualizado exitosamente" })
  async updateStock(@Req() req: any, @Body() dto: StockDto) {
    return await this.warehousesService.updateStock(req.tenantId, dto);
  }

  @Post("stock/traspasar")
  @ApiOperation({ summary: "Traspasar stock de un almacén a otro" })
  @ApiResponse({ status: 201, description: "Traspaso registrado" })
  @ApiResponse({
    status: 400,
    description: "Stock insuficiente o mismo almacén",
  })
  async transferStock(@Req() req: any, @Body() dto: TransferStockDto) {
    return await this.warehousesService.transferStock(req.tenantId, dto);
  }

  @Post("stock/reservar")
  @ApiOperation({ summary: "Reservar stock para pedido" })
  @ApiResponse({ status: 200, description: "Stock reservado exitosamente" })
  async reserveStock(
    @Req() req: any,
    @Body() body: { productId: string; quantity: number; warehouseId?: string },
  ) {
    return await this.warehousesService.reserveStock(
      req.tenantId,
      body.productId,
      body.quantity,
      body.warehouseId,
    );
  }

  @Post("stock/liberar")
  @ApiOperation({ summary: "Liberar stock reservado" })
  @ApiResponse({ status: 200, description: "Stock liberado exitosamente" })
  async releaseStock(
    @Req() req: any,
    @Body() body: { stockId: string; quantity: number },
  ) {
    return await this.warehousesService.releaseStock(
      req.tenantId,
      body.stockId,
      body.quantity,
    );
  }

  // Movimientos de Stock
  @Post("movimientos")
  @ApiOperation({
    summary: "Crear movimiento de stock (entrada/salida/ajuste)",
  })
  @ApiResponse({ status: 201, description: "Movimiento creado exitosamente" })
  async createStockMovement(
    @Req() req: any,
    @Body() dto: CreateStockMovementDto,
  ) {
    return await this.warehousesService.createStockMovement(req.tenantId, dto);
  }

  @Get("movimientos/historial")
  @ApiOperation({ summary: "Consultar historial de movimientos" })
  @ApiResponse({ status: 200, description: "Historial de movimientos" })
  async getStockMovements(
    @Req() req: any,
    @Query("productId") productId?: string,
    @Query("warehouseId") warehouseId?: string,
    @Query("type") type?: string,
    @Query("startDate") startDate?: Date,
    @Query("endDate") endDate?: Date,
  ) {
    return await this.warehousesService.getStockMovements(req.tenantId, {
      productId,
      warehouseId,
      type,
      startDate,
      endDate,
    });
  }

  @Get("movimientos/rango-fechas")
  @ApiOperation({ summary: "Consultar movimientos por rango de fechas" })
  @ApiResponse({ status: 200, description: "Movimientos en rango de fechas" })
  async getStockMovementsByDateRange(
    @Req() req: any,
    @Query("startDate") startDate: Date,
    @Query("endDate") endDate: Date,
  ) {
    return await this.warehousesService.getStockMovementsByDateRange(
      req.tenantId,
      startDate,
      endDate,
    );
  }

  // Inventarios
  @Post("inventarios")
  @ApiOperation({
    summary:
      "Abrir un inventario de un almacén (ajuste o reparto desde General)",
  })
  @ApiResponse({ status: 201, description: "Inventario abierto" })
  async createInventory(@Req() req: any, @Body() dto: CreateInventoryDto) {
    return await this.inventoryService.create(req.tenantId, req.user?.id, dto);
  }

  @Get("inventarios/almacenes")
  @ApiOperation({ summary: "Qué almacenes faltan por contar" })
  async getInventoryWarehouses(@Req() req: any) {
    return this.inventoryService.warehouseStatus(req.tenantId);
  }

  @Post("inventarios/:id/no-se-guardan-aqui")
  @ApiOperation({
    summary: "Sacar artículos del almacén que se cuenta y decir dónde van",
  })
  async moveOutOfWarehouse(
    @Req() req: any,
    @Param("id") inventoryId: string,
    @Body() dto: MoveOutOfWarehouseDto,
  ) {
    return this.moveOutService.moveOut(
      req.tenantId,
      req.user?.id,
      inventoryId,
      dto,
    );
  }

  @Get("inventarios/:id")
  @ApiOperation({ summary: "Inventario con sus líneas de recuento" })
  @ApiParam({ name: "id", description: "ID del inventario" })
  async getInventory(@Req() req: any, @Param("id") inventoryId: string) {
    return await this.inventoryService.findOne(req.tenantId, inventoryId);
  }

  @Get("inventarios/piezas/:productId")
  @ApiOperation({
    summary: "Peso por pieza de un artículo que se añade a mano al recuento",
  })
  async getInventoryPieces(
    @Req() req: any,
    @Param("productId") productId: string,
  ) {
    return await this.inventoryService.pieceCountingOf(req.tenantId, productId);
  }

  @Post("inventarios/:id/recuentos/:productId")
  @ApiOperation({
    summary:
      "Apuntar un recuento de un artículo a nombre de quien cuenta; se suma a los demás",
  })
  async addInventoryCountEntry(
    @Req() req: any,
    @Param("id") inventoryId: string,
    @Param("productId") productId: string,
    @Body() dto: AddInventoryCountEntryDto,
  ) {
    return await this.countEntryService.addEntry(
      req.tenantId,
      req.user?.id,
      inventoryId,
      productId,
      dto,
    );
  }

  @Delete("inventarios/:id/recuentos/:entryId")
  @ApiOperation({ summary: "Borrar un recuento equivocado" })
  async deleteInventoryCountEntry(
    @Req() req: any,
    @Param("id") inventoryId: string,
    @Param("entryId") entryId: string,
  ) {
    return await this.countEntryService.deleteEntry(
      req.tenantId,
      inventoryId,
      entryId,
    );
  }

  @Get("inventarios/:id/elaborados")
  @ApiOperation({
    summary: "Platos elaborados que se pueden contar en un inventario",
  })
  async getInventoryRecipes(@Req() req: any, @Param("id") inventoryId: string) {
    return await this.inventoryRecipes.candidates(req.tenantId, inventoryId);
  }

  @Post("inventarios/:id/elaborados/:recipeId")
  @ApiOperation({
    summary: "Apuntar raciones o kilos de un plato elaborado",
  })
  async addInventoryRecipeEntry(
    @Req() req: any,
    @Param("id") inventoryId: string,
    @Param("recipeId") recipeId: string,
    @Body() dto: AddInventoryRecipeEntryDto,
  ) {
    return await this.inventoryRecipes.addEntry(
      req.tenantId,
      req.user?.id,
      inventoryId,
      recipeId,
      dto,
    );
  }

  @Delete("inventarios/:id/elaborados/:entryId")
  @ApiOperation({ summary: "Borrar un recuento de un plato elaborado" })
  async deleteInventoryRecipeEntry(
    @Req() req: any,
    @Param("id") inventoryId: string,
    @Param("entryId") entryId: string,
  ) {
    return await this.inventoryRecipes.deleteEntry(
      req.tenantId,
      inventoryId,
      entryId,
    );
  }

  @Get("codigo/:code")
  @ApiOperation({
    summary: "Artículos con ese código de barras (para encontrarlos al contar)",
  })
  async findProductsByBarcode(@Req() req: any, @Param("code") code: string) {
    return await this.barcodeService.findByBarcode(req.tenantId, code);
  }

  @Put("articulos/:productId/codigo")
  @ApiOperation({
    summary: "Guardar el código de barras del envase en un artículo",
  })
  async setProductBarcode(
    @Req() req: any,
    @Param("productId") productId: string,
    @Body() dto: SetProductBarcodeDto,
  ) {
    return await this.barcodeService.setBarcode(
      req.tenantId,
      productId,
      dto.barcode,
    );
  }

  @Put(":warehouseId/baldas/:productId")
  @ApiOperation({
    summary: "Poner o quitar la balda de un artículo en un almacén",
  })
  async setProductShelf(
    @Req() req: any,
    @Param("warehouseId") warehouseId: string,
    @Param("productId") productId: string,
    @Body() dto: SetProductShelfDto,
  ) {
    return await this.countEntryService.setShelf(
      req.tenantId,
      warehouseId,
      productId,
      dto,
    );
  }

  @Post("inventarios/:id/completar")
  @ApiOperation({ summary: "Cerrar el inventario y aplicar lo contado" })
  @ApiParam({ name: "id", description: "ID del inventario" })
  async completeInventory(
    @Req() req: any,
    @Param("id") inventoryId: string,
    @Body() dto: CompleteInventoryDto,
  ) {
    return await this.inventoryService.complete(
      req.tenantId,
      inventoryId,
      dto?.zeroUncounted ?? false,
    );
  }

  @Delete("inventarios/:id")
  @ApiOperation({ summary: "Descartar un inventario abierto" })
  async discardInventory(@Req() req: any, @Param("id") inventoryId: string) {
    return await this.inventoryService.discard(req.tenantId, inventoryId);
  }
}
