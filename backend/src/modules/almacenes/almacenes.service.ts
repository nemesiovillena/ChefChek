import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import {
  CreateWarehouseDto,
  UpdateWarehouseDto,
  CreateStockMovementDto,
  StockDto,
  StockQueryDto,
  TransferStockDto,
} from "./dto/almacenes.dto";
import { resolveDefaultWarehouseId } from "./default-warehouse";
import {
  STOCK_UNIT_PRODUCT_FIELDS,
  toStockEntry,
} from "../../common/utils/stock-units.util";
import {
  STOCK_CLEAN,
  STOCK_RAW,
  type StockState,
} from "../../common/utils/stock-state.util";

/**
 * El stock limpio solo existe en artículos marcados «Puede guardarse limpio».
 * Devuelve el estado pedido (sucio si no se indica).
 */
function stockStateFor(
  product: { name: string; storedClean: boolean },
  state: StockState | undefined,
): StockState {
  if (state === STOCK_CLEAN && !product.storedClean) {
    throw new BadRequestException(
      `${product.name} no está marcado «Puede guardarse limpio»: su stock es solo sucio`,
    );
  }
  return state ?? STOCK_RAW;
}

@Injectable()
export class WarehousesService {
  constructor(private readonly prisma: PrismaService) {}

  // Gestión de Almacenes
  async createWarehouse(tenantId: string, dto: CreateWarehouseDto) {
    const warehouse = await this.prisma.warehouse.create({
      data: {
        tenantId,
        ...dto,
        isActive: dto.isActive !== undefined ? dto.isActive : true,
      },
    });

    return {
      success: true,
      data: warehouse,
      message: "Warehouse created successfully",
    };
  }

  async getWarehouses(tenantId: string): Promise<any[]> {
    // Todo tenant tiene su «General»; si es nuevo, se crea aquí.
    await resolveDefaultWarehouseId(this.prisma, tenantId);
    return await this.prisma.warehouse.findMany({
      where: { tenantId },
      include: {
        stocks: {
          include: { product: true },
        },
      },
      orderBy: [{ isDefault: "desc" }, { name: "asc" }],
    });
  }

  /**
   * Marca un almacén como predeterminado (recibe el stock que no indica
   * almacén). Solo puede haber uno: se desmarca el anterior en la misma
   * transacción, antes de marcar el nuevo (índice único parcial en BD).
   */
  async setDefaultWarehouse(warehouseId: string, tenantId: string) {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, tenantId },
    });
    if (!warehouse) {
      throw new NotFoundException("Almacén no encontrado");
    }
    if (!warehouse.isActive) {
      throw new BadRequestException(
        "Un almacén inactivo no puede ser el predeterminado",
      );
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.warehouse.updateMany({
        where: { tenantId, isDefault: true, id: { not: warehouseId } },
        data: { isDefault: false },
      });
      return tx.warehouse.update({
        where: { id: warehouseId },
        data: { isDefault: true },
      });
    });

    return {
      success: true,
      data: updated,
      message: "Almacén predeterminado actualizado",
    };
  }

  async getWarehouseById(warehouseId: string, tenantId: string): Promise<any> {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, tenantId },
      include: {
        stocks: {
          include: { product: true },
        },
        movements: {
          orderBy: { createdAt: "desc" },
          take: 50,
        },
      },
    });

    if (!warehouse) {
      throw new NotFoundException("Warehouse not found");
    }

    // Calcular stock total
    const totalStock = warehouse.stocks.reduce(
      (sum, stock) => sum + stock.quantity,
      0,
    );
    const totalCapacity = warehouse.capacity || 0;
    const utilizationRate =
      totalCapacity > 0 ? (totalStock / totalCapacity) * 100 : 0;

    return {
      success: true,
      data: {
        ...warehouse,
        statistics: {
          totalStock,
          totalCapacity,
          utilizationRate: Math.min(utilizationRate, 100),
          productCount: warehouse.stocks.length,
        },
      },
    };
  }

  async updateWarehouse(
    warehouseId: string,
    tenantId: string,
    dto: UpdateWarehouseDto,
  ): Promise<any> {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, tenantId },
    });

    if (!warehouse) {
      throw new NotFoundException("Warehouse not found");
    }

    if (warehouse.isDefault && dto.isActive === false) {
      throw new BadRequestException(
        "No se puede desactivar el almacén predeterminado. Elige antes otro como predeterminado.",
      );
    }

    const updated = await this.prisma.warehouse.update({
      where: { id: warehouseId },
      data: dto as any,
    });

    return {
      success: true,
      data: updated,
      message: "Warehouse updated successfully",
    };
  }

  /**
   * Borrado suave (va a la papelera). No se permite si es el predeterminado,
   * si tiene existencias (cantidad distinta de 0) o si Cuiner descuenta de él.
   * Las filas de stock a 0 se conservan: vuelven con el almacén si se recupera.
   */
  async deleteWarehouse(warehouseId: string, tenantId: string): Promise<any> {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, tenantId },
      include: { stocks: { where: { quantity: { not: 0 } } } },
    });

    if (!warehouse) {
      throw new NotFoundException("Warehouse not found");
    }

    if (warehouse.isDefault) {
      throw new BadRequestException(
        "No se puede eliminar el almacén predeterminado. Elige antes otro como predeterminado.",
      );
    }

    if (warehouse.stocks.length > 0) {
      throw new BadRequestException(
        "No se puede eliminar un almacén con existencias. Traspasa o ajusta antes su stock.",
      );
    }

    const cuinerConfig = await this.prisma.cuinerConfig.findFirst({
      where: { tenantId, warehouseId },
      select: { id: true },
    });
    if (cuinerConfig) {
      throw new BadRequestException(
        "Las ventas de Cuiner descuentan de este almacén. Cambia antes el almacén en la configuración de Cuiner.",
      );
    }

    await this.prisma.warehouse.delete({
      where: { id: warehouseId },
    });

    return {
      success: true,
      message: "Warehouse deleted successfully",
    };
  }

  // Control de Stock
  async getStock(tenantId: string, query: StockQueryDto): Promise<any[]> {
    const where: any = { tenantId };

    if (query.warehouseId) {
      where.warehouseId = query.warehouseId;
    }

    if (query.productId) {
      where.productId = query.productId;
    }

    const stocks = await this.prisma.stock.findMany({
      where,
      include: {
        product: true,
        warehouse: true,
      },
      orderBy: { quantity: "asc" },
    });

    // Filtrar por stock bajo si se solicita
    const baseStocks = query.includeLowStock
      ? stocks.filter((s) => s.quantity <= s.minimumStock)
      : stocks;

    // Filtrar reservados si se solicita
    const result =
      query.includeReserved !== false
        ? baseStocks
        : baseStocks.filter((s) => s.quantity > s.reservedStock);

    // Calcular stock disponible
    const stocksWithAvailability = result.map((stock) => ({
      ...stock,
      availableQuantity: Math.max(0, stock.quantity - stock.reservedStock),
      isLowStock: stock.quantity <= stock.minimumStock,
      isCriticalStock: stock.quantity <= stock.minimumStock * 0.5,
    }));

    return stocksWithAvailability;
  }

  async updateStock(tenantId: string, dto: StockDto): Promise<any> {
    const stock = await this.prisma.stock.findFirst({
      where: {
        productId: dto.productId,
        warehouseId: dto.warehouseId,
        state: dto.state ?? STOCK_RAW,
      },
      include: { product: true },
    });

    if (!stock) {
      throw new NotFoundException("Stock not found");
    }

    // Verificar si estamos intentando reservar más de lo disponible
    if (dto.reservedStock !== undefined) {
      const availableQuantity = stock.quantity - stock.reservedStock;
      const newReservedStock = dto.reservedStock;

      if (newReservedStock > availableQuantity) {
        throw new BadRequestException(
          `Insufficient stock. Available: ${availableQuantity}, Requested: ${newReservedStock}`,
        );
      }
    }

    const updatedStock = await this.prisma.stock.update({
      where: { id: stock.id },
      data: {
        ...(dto.quantity !== undefined && { quantity: dto.quantity }),
        ...(dto.reservedStock !== undefined && {
          reservedStock: dto.reservedStock,
        }),
        ...(dto.minimumStock !== undefined && {
          minimumStock: dto.minimumStock,
        }),
        ...(dto.maximumStock !== undefined && {
          maximumStock: dto.maximumStock,
        }),
        ...(dto.reorderLevel !== undefined && {
          reorderLevel: dto.reorderLevel,
        }),
        lastUpdated: new Date(),
      },
    });

    // Verificar si hay alertas de stock bajo
    if (dto.quantity !== undefined) {
      await this.checkLowStockAlert(updatedStock);
    }

    return {
      success: true,
      data: updatedStock,
      message: "Stock updated successfully",
    };
  }

  async reserveStock(
    tenantId: string,
    productId: string,
    quantity: number,
    warehouseId?: string,
  ): Promise<any> {
    const where: any = {
      productId,
      tenantId,
      state: STOCK_RAW,
    };

    if (warehouseId) {
      where.warehouseId = warehouseId;
    }

    const stock = await this.prisma.stock.findFirst({
      where,
    });

    if (!stock) {
      throw new NotFoundException("Stock not found");
    }

    const availableQuantity = stock.quantity - stock.reservedStock;

    if (availableQuantity < quantity) {
      throw new BadRequestException(
        `Insufficient stock. Available: ${availableQuantity}, Requested: ${quantity}`,
      );
    }

    const updated = await this.prisma.stock.update({
      where: { id: stock.id },
      data: {
        reservedStock: stock.reservedStock + quantity,
      },
    });

    return {
      success: true,
      data: updated,
      message: "Stock reserved successfully",
    };
  }

  async releaseStock(
    tenantId: string,
    stockId: string,
    quantity: number,
  ): Promise<any> {
    const stock = await this.prisma.stock.findFirst({
      where: { id: stockId, tenantId },
    });

    if (!stock) {
      throw new NotFoundException("Stock not found");
    }

    const newReservedStock = Math.max(0, stock.reservedStock - quantity);

    const updated = await this.prisma.stock.update({
      where: { id: stock.id },
      data: {
        reservedStock: newReservedStock,
      },
    });

    return {
      success: true,
      data: updated,
      message: "Stock released successfully",
    };
  }

  /**
   * Traspasa existencias de un almacén a otro en una sola transacción: salida
   * en el origen y entrada en el destino, con un movimiento en cada uno. El
   * origen se descuenta primero y, si se queda por debajo de lo reservado
   * (otra operación se adelantó), se deshace todo. Los lotes no se mueven.
   */
  async transferStock(tenantId: string, dto: TransferStockDto) {
    if (dto.fromWarehouseId === dto.toWarehouseId) {
      throw new BadRequestException(
        "El almacén de origen y el de destino son el mismo",
      );
    }
    const product = await this.prisma.product.findFirst({
      where: { id: dto.productId, tenantId },
      select: { id: true, name: true, storedClean: true },
    });
    if (!product) {
      throw new NotFoundException("Artículo no encontrado");
    }
    const state = stockStateFor(product, dto.state);
    const [from, to] = await Promise.all([
      this.prisma.warehouse.findFirst({
        where: { id: dto.fromWarehouseId, tenantId },
        select: { id: true, name: true },
      }),
      this.prisma.warehouse.findFirst({
        where: { id: dto.toWarehouseId, tenantId, isActive: true },
        select: { id: true, name: true },
      }),
    ]);
    if (!from || !to) {
      throw new NotFoundException(
        "Almacén de origen o destino no encontrado o inactivo",
      );
    }

    const reason =
      `Traspaso${state === STOCK_CLEAN ? " (limpio)" : ""} ${from.name} → ${to.name}` +
      (dto.reason ? `: ${dto.reason}` : "");

    const result = await this.prisma.$transaction(async (tx) => {
      const origin = await tx.stock.findFirst({
        where: {
          tenantId,
          productId: product.id,
          warehouseId: from.id,
          state,
        },
        select: { id: true },
      });
      if (!origin) {
        throw new BadRequestException(
          `No hay existencias${state === STOCK_CLEAN ? " limpias" : ""} de ${product.name} en ${from.name}`,
        );
      }
      const originAfter = await tx.stock.update({
        where: { id: origin.id },
        data: {
          quantity: { decrement: dto.quantity },
          lastUpdated: new Date(),
        },
      });
      if (originAfter.quantity - originAfter.reservedStock < 0) {
        const availableBefore =
          originAfter.quantity + dto.quantity - originAfter.reservedStock;
        throw new BadRequestException(
          `Stock insuficiente en ${from.name}: hay ${availableBefore} disponible y se piden ${dto.quantity}`,
        );
      }

      const destination = await tx.stock.findFirst({
        where: {
          tenantId,
          productId: product.id,
          warehouseId: to.id,
          state,
        },
        select: { id: true },
      });
      const destinationAfter = destination
        ? await tx.stock.update({
            where: { id: destination.id },
            data: {
              quantity: { increment: dto.quantity },
              lastUpdated: new Date(),
            },
          })
        : await tx.stock.create({
            data: {
              tenantId,
              productId: product.id,
              warehouseId: to.id,
              state,
              quantity: dto.quantity,
            },
          });

      await tx.stockMovement.create({
        data: {
          productId: product.id,
          warehouseId: from.id,
          type: "EXIT",
          quantity: dto.quantity,
          unit: dto.unit,
          state,
          reason,
        },
      });
      await tx.stockMovement.create({
        data: {
          productId: product.id,
          warehouseId: to.id,
          type: "ENTRANCE",
          quantity: dto.quantity,
          unit: dto.unit,
          state,
          reason,
        },
      });

      return { from: originAfter, to: destinationAfter };
    });

    return {
      success: true,
      data: result,
      message: reason,
    };
  }

  // Movimientos de Stock
  async createStockMovement(
    tenantId: string,
    dto: CreateStockMovementDto,
  ): Promise<any> {
    // Sin almacén indicado, el movimiento va al predeterminado.
    dto = {
      ...dto,
      warehouseId:
        dto.warehouseId ||
        (await resolveDefaultWarehouseId(this.prisma, tenantId)),
    };

    // La cantidad se pasa a la unidad de referencia del artículo, la del
    // stock: «2 cajas» de 24 latas son 48 ud.
    const product = await this.prisma.product.findFirst({
      where: { id: dto.productId, tenantId },
      select: { name: true, storedClean: true, ...STOCK_UNIT_PRODUCT_FIELDS },
    });
    if (!product) {
      throw new NotFoundException("Artículo no encontrado");
    }
    const state = stockStateFor(product, dto.state);
    const entry = toStockEntry(product, dto.quantity, dto.unit);

    // Verificar stock disponible para salidas
    if (dto.type === "EXIT") {
      await this.verifyStockAvailability(
        dto.productId,
        entry.quantity,
        state,
        dto.warehouseId,
      );
    }

    const movement = await this.prisma.stockMovement.create({
      data: {
        productId: dto.productId,
        warehouseId: dto.warehouseId,
        type: dto.type,
        ...entry.movement,
        state,
        reason: dto.reason,
      },
    });

    // Actualizar stock correspondiente
    await this.updateStockFromMovement(movement, tenantId);

    return {
      success: true,
      data: movement,
      message: "Stock movement recorded successfully",
    };
  }

  async getStockMovements(
    tenantId: string,
    filters?: {
      productId?: string;
      warehouseId?: string;
      type?: string;
      startDate?: Date;
      endDate?: Date;
    },
  ): Promise<any[]> {
    const where: any = {
      product: {
        tenantId,
      },
    };

    if (filters?.productId) {
      where.productId = filters.productId;
    }

    if (filters?.warehouseId) {
      where.warehouseId = filters.warehouseId;
    }

    if (filters?.type) {
      where.type = filters.type;
    }

    if (filters?.startDate || filters?.endDate) {
      where.createdAt = {};
      if (filters.startDate) {
        (where.createdAt as any).gte = filters.startDate;
      }
      if (filters.endDate) {
        (where.createdAt as any).lte = filters.endDate;
      }
    }

    return await this.prisma.stockMovement.findMany({
      where,
      include: {
        product: true,
        warehouse: true,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  }

  async getStockMovementsByDateRange(
    tenantId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<any> {
    const movements = await this.getStockMovements(tenantId, {
      startDate,
      endDate,
    });

    // Agrupar por tipo
    const summary = movements.reduce((acc, movement) => {
      if (!acc[movement.type]) {
        acc[movement.type] = { count: 0, quantity: 0 };
      }
      acc[movement.type].count++;
      acc[movement.type].quantity += movement.quantity;
      return acc;
    }, {});

    return {
      success: true,
      data: {
        movements,
        summary,
        total: movements.length,
        dateRange: { startDate, endDate },
      },
    };
  }

  private async verifyStockAvailability(
    productId: string,
    quantity: number,
    state: StockState,
    warehouseId?: string,
  ): Promise<void> {
    const where: any = {
      productId,
      state,
    };

    if (warehouseId) {
      where.warehouseId = warehouseId;
    }

    const stocks = await this.prisma.stock.findMany({
      where,
    });

    const totalAvailable = stocks.reduce(
      (sum, stock) => sum + (stock.quantity - stock.reservedStock),
      0,
    );

    if (totalAvailable < quantity) {
      throw new BadRequestException(
        `Insufficient stock. Total Available: ${totalAvailable}, Requested: ${quantity}`,
      );
    }
  }

  private async updateStockFromMovement(
    movement: any,
    tenantId: string,
  ): Promise<void> {
    const stock = await this.prisma.stock.findFirst({
      where: {
        productId: movement.productId,
        warehouseId: movement.warehouseId,
        state: movement.state,
      },
    });

    if (!stock) {
      // Crear stock si no existe
      await this.prisma.stock.create({
        data: {
          tenantId,
          productId: movement.productId,
          warehouseId: movement.warehouseId,
          state: movement.state,
          quantity: movement.type === "ENTRANCE" ? movement.quantity : 0,
          minimumStock: 0,
          maximumStock: null,
          reorderLevel: 0,
        },
      });
      return;
    }

    const newQuantity =
      movement.type === "ENTRANCE"
        ? stock.quantity + movement.quantity
        : stock.quantity - movement.quantity;

    await this.prisma.stock.update({
      where: { id: stock.id },
      data: {
        quantity: Math.max(0, newQuantity),
        lastUpdated: new Date(),
      },
    });
  }

  private async checkLowStockAlert(stock: any): Promise<void> {
    if (stock.quantity <= stock.minimumStock) {
      await (this.prisma as any).alert.create({
        data: {
          tenantId: stock.tenantId,
          type: "STOCK",
          alertType: "STOCK_LOW",
          severity:
            stock.quantity <= stock.minimumStock * 0.5 ? "HIGH" : "MEDIUM",
          message: `Low stock alert for product ID ${stock.productId} in warehouse ${stock.warehouseId}. Current: ${stock.quantity}, Minimum: ${stock.minimumStock}`,
          isResolved: false,
          createdBy: "system",
        } as any,
      });
    }
  }
}
