import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import type { StockState } from "../../common/utils/stock-state.util";
import { ALREADY_IN_STOCK_UNIT } from "../../common/utils/stock-units.util";
import { resolveDefaultWarehouseId } from "./default-warehouse";
import type { MoveOutOfWarehouseDto } from "./dto/almacenes.dto";
import {
  lockOpenInventory,
  syncInventoryItem,
} from "./inventory-count-entry.service";

interface StockRow {
  id: string;
  productId: string;
  state: string;
  quantity: number;
  reservedStock: number;
}

/**
 * Saca de un almacén, durante su recuento, los artículos que no se guardan en
 * él: les pone su sitio, o los deja sin sitio decidido.
 *
 * Un negativo no son existencias, son salidas que nunca debieron contarse
 * aquí: pasa siempre al almacén bueno (o al predeterminado). Con existencias
 * reales decide quien cuenta.
 */
@Injectable()
export class InventoryMoveOutService {
  constructor(private readonly prisma: PrismaService) {}

  async moveOut(
    tenantId: string,
    userId: string,
    inventoryId: string,
    dto: MoveOutOfWarehouseDto,
  ) {
    const productIds = [...new Set(dto.productIds)];
    const targetId = dto.warehouseId ?? null;
    const leftover = dto.leftover ?? "KEEP";
    if (leftover === "MOVE" && !targetId) {
      throw new BadRequestException(
        "Para traspasar las existencias hay que elegir un almacén",
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await lockOpenInventory(tx, tenantId, inventoryId);
      const { warehouse: from } = await tx.inventory.findFirstOrThrow({
        where: { id: inventoryId, tenantId },
        select: {
          warehouse: { select: { id: true, name: true, isDefault: true } },
        },
      });
      if (targetId === from.id) {
        throw new BadRequestException(
          `Elige un almacén distinto de ${from.name}`,
        );
      }
      if (!targetId && from.isDefault) {
        throw new BadRequestException(
          `Lo que no tiene sitio se cuenta en ${from.name}: elige a qué almacén va`,
        );
      }
      const target = await tx.warehouse.findFirst({
        where: {
          id: targetId ?? (await resolveDefaultWarehouseId(tx, tenantId)),
          tenantId,
          isActive: true,
          deletedAt: null,
        },
        select: { id: true, name: true },
      });
      if (!target) {
        throw new NotFoundException("El almacén no existe o no está activo");
      }

      const products = await tx.product.findMany({
        where: { tenantId, id: { in: productIds }, deletedAt: null },
        select: {
          id: true,
          name: true,
          referenceUnit: true,
          purchaseFormat: true,
        },
      });
      if (products.length !== productIds.length) {
        throw new NotFoundException("Artículo no encontrado");
      }
      const productOf = new Map(products.map((p) => [p.id, p]));
      const counted = await tx.inventoryItem.findFirst({
        where: { inventoryId, productId: { in: productIds } },
        select: { productId: true },
      });
      if (counted) {
        throw new BadRequestException(
          `${productOf.get(counted.productId)!.name} ya está contado aquí. Borra antes su recuento`,
        );
      }

      await tx.product.updateMany({
        where: { tenantId, id: { in: productIds } },
        data: { storageWarehouseId: targetId, storageUndecided: !targetId },
      });

      // En el predeterminado figura también lo que está por repartir: sale de
      // ahí al contar cada almacén, no al cambiar el sitio.
      const stocks: StockRow[] = from.isDefault
        ? []
        : await tx.stock.findMany({
            where: {
              tenantId,
              warehouseId: from.id,
              productId: { in: productIds },
              quantity: { not: 0 },
            },
            select: {
              id: true,
              productId: true,
              state: true,
              quantity: true,
              reservedStock: true,
            },
          });
      const kept = new Set<string>();
      for (const stock of stocks) {
        const product = productOf.get(stock.productId)!;
        const unit = product.referenceUnit || product.purchaseFormat || "ud";
        if (stock.quantity < 0 || leftover === "MOVE") {
          if (stock.quantity > 0 && stock.reservedStock > 0) {
            throw new BadRequestException(
              `${product.name} tiene existencias reservadas en ${from.name}: libéralas antes de traspasarlo`,
            );
          }
          await this.moveStock(tx, tenantId, stock, unit, from, target);
        } else if (leftover === "ZERO") {
          const state = stock.state as StockState;
          await tx.inventoryCountEntry.create({
            data: {
              tenantId,
              inventoryId,
              productId: product.id,
              state,
              loose: 0,
              quantity: 0,
              userId,
            },
          });
          await syncInventoryItem(tx, inventoryId, product.id, state, unit);
        } else {
          kept.add(product.id);
        }
      }
      return { moved: productIds.length, kept: kept.size };
    });
  }

  /** Pasa todo lo que figura de un sitio a otro; un negativo viaja al revés. */
  private async moveStock(
    tx: any,
    tenantId: string,
    stock: StockRow,
    unit: string,
    from: { id: string; name: string },
    target: { id: string; name: string },
  ) {
    const { productId, state } = stock;
    await tx.stock.update({
      where: { id: stock.id },
      data: {
        quantity: { decrement: stock.quantity },
        lastUpdated: new Date(),
      },
    });
    const destination = await tx.stock.findFirst({
      where: { tenantId, productId, warehouseId: target.id, state },
      select: { id: true },
    });
    if (destination) {
      await tx.stock.update({
        where: { id: destination.id },
        data: {
          quantity: { increment: stock.quantity },
          lastUpdated: new Date(),
        },
      });
    } else {
      await tx.stock.create({
        data: {
          tenantId,
          productId,
          warehouseId: target.id,
          state,
          quantity: stock.quantity,
        },
      });
    }
    const [out, into] = stock.quantity > 0 ? [from, target] : [target, from];
    const quantity = Math.abs(stock.quantity);
    const movement = {
      productId,
      quantity,
      unit,
      originalQuantity: quantity,
      originalUnit: ALREADY_IN_STOCK_UNIT,
      state,
      reason: `Traspaso ${out.name} → ${into.name}: no se guarda en ${from.name}`,
    };
    await tx.stockMovement.create({
      data: { ...movement, warehouseId: out.id, type: "EXIT" },
    });
    await tx.stockMovement.create({
      data: { ...movement, warehouseId: into.id, type: "ENTRANCE" },
    });
  }
}
