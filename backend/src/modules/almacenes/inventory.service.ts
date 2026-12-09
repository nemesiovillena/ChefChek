import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import { resolveDefaultWarehouseId } from "./default-warehouse";
import {
  CreateInventoryDto,
  InventoryCountDto,
  InventoryMode,
} from "./dto/almacenes.dto";
import { STOCK_RAW } from "../../common/utils/stock-state.util";

/**
 * Inventario físico de un almacén. Se cuenta artículo a artículo (borrador
 * PENDING, se guarda sobre la marcha) y al cerrarlo:
 *  - ADJUST: el stock del almacén pasa a ser lo contado; cada diferencia queda
 *    como movimiento ADJUSTMENT.
 *  - DISTRIBUTE: lo contado se trae del almacén predeterminado («General»):
 *    salida en General y entrada en el almacén. Sirve para repartir el stock
 *    inicial de General en varios almacenes sin duplicar el total.
 * Los artículos sin contar no se tocan.
 */
@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  async create(tenantId: string, userId: string, dto: CreateInventoryDto) {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: dto.warehouseId, tenantId },
      select: { id: true, name: true, isDefault: true },
    });
    if (!warehouse) {
      throw new NotFoundException("Almacén no encontrado");
    }
    const mode: InventoryMode = dto.mode ?? "ADJUST";
    if (mode === "DISTRIBUTE" && warehouse.isDefault) {
      throw new BadRequestException(
        "El reparto lleva el stock desde el almacén predeterminado a otro almacén: elige un almacén distinto",
      );
    }
    const open = await this.prisma.inventory.findFirst({
      where: { tenantId, warehouseId: warehouse.id, status: "PENDING" },
      select: { id: true },
    });
    if (open) {
      throw new BadRequestException(
        `Ya hay un inventario abierto en ${warehouse.name}: termínalo o descártalo antes`,
      );
    }

    const date = new Date().toLocaleDateString("es-ES");
    return this.prisma.inventory.create({
      data: {
        tenantId,
        warehouseId: warehouse.id,
        name:
          dto.name?.trim() ||
          `${mode === "DISTRIBUTE" ? "Reparto" : "Inventario"} ${warehouse.name} ${date}`,
        notes: dto.notes,
        mode,
        status: "PENDING",
        createdBy: userId,
      },
      include: { warehouse: { select: { id: true, name: true } } },
    });
  }

  async list(tenantId: string) {
    return this.prisma.inventory.findMany({
      where: { tenantId },
      include: {
        warehouse: { select: { id: true, name: true } },
        _count: { select: { items: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
  }

  /**
   * Detalle para la pantalla de recuento: una línea por artículo con stock en
   * el almacén (o en General, si es un reparto) más los ya contados.
   */
  async findOne(tenantId: string, inventoryId: string) {
    const inventory = await this.prisma.inventory.findFirst({
      where: { id: inventoryId, tenantId },
      include: {
        warehouse: { select: { id: true, name: true } },
        items: true,
      },
    });
    if (!inventory) {
      throw new NotFoundException("Inventario no encontrado");
    }

    const sourceWarehouseId =
      inventory.mode === "DISTRIBUTE"
        ? await resolveDefaultWarehouseId(this.prisma, tenantId)
        : inventory.warehouseId;
    const sourceWarehouse = await this.prisma.warehouse.findFirst({
      where: { id: sourceWarehouseId, tenantId },
      select: { id: true, name: true },
    });

    const stocks = await this.prisma.stock.findMany({
      where: {
        tenantId,
        warehouseId: { in: [inventory.warehouseId, sourceWarehouseId] },
        state: STOCK_RAW,
      },
      select: { productId: true, warehouseId: true, quantity: true },
    });
    const qtyIn = (warehouseId: string, productId: string) =>
      stocks.find(
        (s) => s.warehouseId === warehouseId && s.productId === productId,
      )?.quantity ?? 0;

    const productIds = new Set<string>([
      ...stocks
        .filter((s) => s.warehouseId === sourceWarehouseId && s.quantity !== 0)
        .map((s) => s.productId),
      ...inventory.items.map((i) => i.productId),
    ]);
    const products = await this.prisma.product.findMany({
      where: { tenantId, id: { in: [...productIds] }, tracksInventory: true },
      select: {
        id: true,
        name: true,
        referenceUnit: true,
        purchaseFormat: true,
      },
      orderBy: { name: "asc" },
    });
    const itemOf = new Map(inventory.items.map((i) => [i.productId, i]));

    const lines = products.map((p) => {
      const item = itemOf.get(p.id);
      return {
        productId: p.id,
        productName: p.name,
        unit: item?.unit ?? p.referenceUnit ?? p.purchaseFormat ?? "",
        // Lo que hay ahora en el almacén del inventario y, si es un reparto,
        // lo que queda en General para traer.
        systemQuantity: qtyIn(inventory.warehouseId, p.id),
        sourceQuantity: qtyIn(sourceWarehouseId, p.id),
        counted: item ? item.actualQuantity : null,
        difference: item ? item.difference : null,
      };
    });

    const { items, ...rest } = inventory;
    return { ...rest, sourceWarehouse, countedCount: items.length, lines };
  }

  /** Apunta (o borra, con null) lo contado de un artículo en un borrador. */
  async setCount(
    tenantId: string,
    inventoryId: string,
    productId: string,
    dto: InventoryCountDto,
  ) {
    const inventory = await this.prisma.inventory.findFirst({
      where: { id: inventoryId, tenantId },
      select: { id: true, status: true },
    });
    if (!inventory) {
      throw new NotFoundException("Inventario no encontrado");
    }
    if (inventory.status !== "PENDING") {
      throw new BadRequestException("Este inventario ya está cerrado");
    }

    if (dto.countedQuantity === null || dto.countedQuantity === undefined) {
      await this.prisma.inventoryItem.deleteMany({
        where: { inventoryId, productId },
      });
      return { productId, counted: null };
    }

    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId },
      select: { id: true, referenceUnit: true, purchaseFormat: true },
    });
    if (!product) {
      throw new NotFoundException("Artículo no encontrado");
    }
    const unit =
      dto.unit || product.referenceUnit || product.purchaseFormat || "ud";
    const counted = dto.countedQuantity;
    await this.prisma.inventoryItem.upsert({
      where: { inventoryId_productId: { inventoryId, productId } },
      create: {
        inventoryId,
        productId,
        quantity: counted,
        actualQuantity: counted,
        unit,
      },
      update: { quantity: counted, actualQuantity: counted, unit },
    });
    return { productId, counted };
  }

  /** Descarta un borrador (las líneas se borran con él). */
  async discard(tenantId: string, inventoryId: string) {
    const deleted = await this.prisma.inventory.deleteMany({
      where: { id: inventoryId, tenantId, status: "PENDING" },
    });
    if (deleted.count === 0) {
      throw new BadRequestException(
        "Solo se puede descartar un inventario abierto",
      );
    }
    return { success: true };
  }

  /**
   * Cierra el inventario y aplica lo contado, todo en una transacción. El
   * cambio PENDING→COMPLETED se hace primero y condicionado, así que dos
   * cierres simultáneos no aplican el recuento dos veces.
   */
  async complete(tenantId: string, inventoryId: string) {
    return this.prisma.$transaction(async (tx) => {
      const inventory = await tx.inventory.findFirst({
        where: { id: inventoryId, tenantId },
        include: {
          items: true,
          warehouse: { select: { id: true, name: true } },
        },
      });
      if (!inventory) {
        throw new NotFoundException("Inventario no encontrado");
      }
      const claimed = await tx.inventory.updateMany({
        where: { id: inventoryId, tenantId, status: "PENDING" },
        data: { status: "COMPLETED", completedAt: new Date() },
      });
      if (claimed.count === 0) {
        throw new BadRequestException("Este inventario ya está cerrado");
      }
      if (inventory.items.length === 0) {
        throw new BadRequestException(
          "No hay ningún artículo contado en este inventario",
        );
      }

      const target = inventory.warehouse;
      const distribute = inventory.mode === "DISTRIBUTE";
      const source = distribute
        ? await tx.warehouse.findFirst({
            where: {
              id: await resolveDefaultWarehouseId(tx, tenantId),
              tenantId,
            },
            select: { id: true, name: true },
          })
        : null;
      // El nombre ya dice si es reparto o inventario («Reparto Barra 7/12/2026»).
      const reason = distribute
        ? `${inventory.name}: ${source!.name} → ${target.name}`
        : inventory.name;

      let changed = 0;
      const sourceBelowZero: string[] = [];
      for (const item of inventory.items) {
        const current = await tx.stock.findFirst({
          where: {
            tenantId,
            productId: item.productId,
            warehouseId: target.id,
            state: STOCK_RAW,
          },
          select: { id: true, quantity: true },
        });
        const before = current?.quantity ?? 0;
        const delta = item.actualQuantity - before;
        await tx.inventoryItem.update({
          where: { id: item.id },
          data: { theoreticalQuantity: before, difference: delta },
        });
        if (delta === 0) {
          continue;
        }
        changed++;

        await this.setQuantity(tx, tenantId, item.productId, target.id, {
          set: item.actualQuantity,
        });

        if (!distribute) {
          await tx.stockMovement.create({
            data: {
              productId: item.productId,
              warehouseId: target.id,
              type: "ADJUSTMENT",
              quantity: delta,
              unit: item.unit,
              reason,
            },
          });
          continue;
        }

        // Reparto: lo que entra en el almacén sale de General (o vuelve a
        // General si se contó menos de lo que ya tenía el almacén).
        const sourceAfter = await this.setQuantity(
          tx,
          tenantId,
          item.productId,
          source!.id,
          { increment: -delta },
        );
        if (sourceAfter < 0) {
          sourceBelowZero.push(item.productId);
        }
        const [from, to] = delta > 0 ? [source!, target] : [target, source!];
        const qty = Math.abs(delta);
        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            warehouseId: from.id,
            type: "EXIT",
            quantity: qty,
            unit: item.unit,
            reason,
          },
        });
        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            warehouseId: to.id,
            type: "ENTRANCE",
            quantity: qty,
            unit: item.unit,
            reason,
          },
        });
      }

      return {
        success: true,
        data: {
          id: inventory.id,
          mode: inventory.mode,
          counted: inventory.items.length,
          changed,
          // Reparto: artículos con los que General se ha quedado en negativo
          // (se contó más de lo que figuraba). Se corrige con un inventario
          // de General en modo ajuste.
          sourceBelowZero,
        },
      };
    });
  }

  /** Fija o suma la cantidad de un artículo en un almacén; devuelve la nueva. */
  private async setQuantity(
    tx: any,
    tenantId: string,
    productId: string,
    warehouseId: string,
    change: { set: number } | { increment: number },
  ): Promise<number> {
    const row = await tx.stock.findFirst({
      where: { tenantId, productId, warehouseId, state: STOCK_RAW },
      select: { id: true },
    });
    const data =
      "set" in change
        ? { quantity: change.set }
        : { quantity: { increment: change.increment } };
    if (row) {
      const updated = await tx.stock.update({
        where: { id: row.id },
        data: { ...data, lastUpdated: new Date() },
        select: { quantity: true },
      });
      return updated.quantity;
    }
    const quantity = "set" in change ? change.set : change.increment;
    await tx.stock.create({
      data: { tenantId, productId, warehouseId, quantity },
    });
    return quantity;
  }
}
