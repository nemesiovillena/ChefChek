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
import {
  STOCK_CLEAN,
  STOCK_RAW,
  stockStateFor,
  type StockState,
} from "../../common/utils/stock-state.util";
import {
  STOCK_VALUATION_PRODUCT_FIELDS,
  roundMoney,
  stockUnitCost,
} from "../../common/utils/stock-valuation.util";
import { wasteYieldFactor } from "../../common/utils/product-costing.util";

/**
 * Inventario físico de un almacén. Se cuenta artículo a artículo (borrador
 * PENDING, se guarda sobre la marcha) y al cerrarlo:
 *  - ADJUST: el stock del almacén pasa a ser lo contado; cada diferencia queda
 *    como movimiento ADJUSTMENT.
 *  - DISTRIBUTE: lo contado se trae del almacén predeterminado («General»):
 *    salida en General y entrada en el almacén. Sirve para repartir el stock
 *    inicial de General en varios almacenes sin duplicar el total.
 * Los artículos sin contar no se tocan. Sucio y limpio se cuentan y se ajustan
 * por separado. Al cerrar, cada línea guarda su precio y su valor, así el
 * inventario sigue valiendo lo mismo aunque luego cambien los precios.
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
    const inventories = await this.prisma.inventory.findMany({
      where: { tenantId },
      include: {
        warehouse: { select: { id: true, name: true } },
        items: { select: { productId: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    // Artículos contados: uno contado sucio y limpio cuenta una vez.
    return inventories.map(({ items, ...inv }) => ({
      ...inv,
      _count: { items: new Set(items.map((i) => i.productId)).size },
    }));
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
      },
      select: {
        productId: true,
        warehouseId: true,
        state: true,
        quantity: true,
      },
    });
    const qtyIn = (warehouseId: string, productId: string, state: string) =>
      stocks.find(
        (s) =>
          s.warehouseId === warehouseId &&
          s.productId === productId &&
          s.state === state,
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
        storedClean: true,
        ...STOCK_VALUATION_PRODUCT_FIELDS,
      },
      orderBy: { name: "asc" },
    });
    const itemOf = new Map(
      inventory.items.map((i) => [`${i.productId}:${i.state}`, i]),
    );
    const open = inventory.status === "PENDING";

    let countedValue = 0;
    const countedProducts = new Set<string>();
    const lines = products.map((p) => {
      const hasClean =
        p.storedClean ||
        itemOf.has(`${p.id}:${STOCK_CLEAN}`) ||
        qtyIn(inventory.warehouseId, p.id, STOCK_CLEAN) !== 0 ||
        qtyIn(sourceWarehouseId, p.id, STOCK_CLEAN) !== 0;
      const states: StockState[] = hasClean
        ? [STOCK_RAW, STOCK_CLEAN]
        : [STOCK_RAW];
      const counts = states.map((state) => {
        const item = itemOf.get(`${p.id}:${state}`);
        // Abierto: precio de hoy. Cerrado: el que quedó guardado al cerrar.
        const unitCost =
          !open && item?.unitCost !== null && item?.unitCost !== undefined
            ? item.unitCost
            : stockUnitCost(p, state);
        // Cerrados antes de guardar el valor: sin valor, no a precio de hoy.
        const value = item
          ? open
            ? roundMoney(item.actualQuantity * unitCost)
            : item.value
          : null;
        if (item) {
          countedValue += value ?? 0;
          countedProducts.add(p.id);
        }
        return {
          state,
          unitCost,
          // Lo que hay ahora en el almacén del inventario y, si es un
          // reparto, lo que queda en General para traer.
          systemQuantity: qtyIn(inventory.warehouseId, p.id, state),
          sourceQuantity: qtyIn(sourceWarehouseId, p.id, state),
          counted: item ? item.actualQuantity : null,
          difference: item ? item.difference : null,
          value,
        };
      });
      return {
        productId: p.id,
        productName: p.name,
        unit: p.referenceUnit || p.purchaseFormat || "",
        // Formato de compra para contar en cajas: nombre y cuántas unidades
        // de referencia lleva (1 si se compra suelto).
        purchaseFormat: p.purchaseFormat,
        formatSize: p.unitSize > 0 ? p.unitSize : 1,
        wastePercentage: p.wastePercentage,
        counts,
      };
    });

    const { items, ...rest } = inventory;
    return {
      ...rest,
      sourceWarehouse,
      countedCount: countedProducts.size,
      countedValue: roundMoney(countedValue),
      lines,
    };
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

    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId },
      select: {
        id: true,
        name: true,
        storedClean: true,
        referenceUnit: true,
        purchaseFormat: true,
      },
    });
    if (!product) {
      throw new NotFoundException("Artículo no encontrado");
    }
    // Borrar un recuento limpio siempre se puede, aunque se haya desmarcado.
    const state =
      dto.countedQuantity === null || dto.countedQuantity === undefined
        ? (dto.state ?? STOCK_RAW)
        : stockStateFor(product, dto.state);

    if (dto.countedQuantity === null || dto.countedQuantity === undefined) {
      await this.prisma.inventoryItem.deleteMany({
        where: { inventoryId, productId, state },
      });
      return { productId, state, counted: null };
    }

    const unit =
      dto.unit || product.referenceUnit || product.purchaseFormat || "ud";
    const counted = dto.countedQuantity;
    await this.prisma.inventoryItem.upsert({
      where: {
        inventoryId_productId_state: { inventoryId, productId, state },
      },
      create: {
        inventoryId,
        productId,
        state,
        quantity: counted,
        actualQuantity: counted,
        unit,
      },
      update: { quantity: counted, actualQuantity: counted, unit },
    });
    return { productId, state, counted };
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

      const products = await tx.product.findMany({
        where: {
          tenantId,
          id: { in: [...new Set(inventory.items.map((i) => i.productId))] },
        },
        select: {
          id: true,
          name: true,
          storedClean: true,
          ...STOCK_VALUATION_PRODUCT_FIELDS,
        },
      });
      const productOf = new Map(products.map((p) => [p.id, p]));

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
      let totalValue = 0;
      const sourceBelowZero: string[] = [];
      const cleanFromRaw: string[] = [];
      for (const item of inventory.items) {
        // Un artículo borrado después de contarlo se ajusta igual, sin valor.
        const product = productOf.get(item.productId);
        const state = product
          ? stockStateFor(product, item.state as StockState)
          : (item.state as StockState);
        const unitCost = product ? stockUnitCost(product, state) : 0;
        const value = roundMoney(item.actualQuantity * unitCost);
        totalValue += value;

        const current = await tx.stock.findFirst({
          where: {
            tenantId,
            productId: item.productId,
            warehouseId: target.id,
            state,
          },
          select: { id: true, quantity: true },
        });
        const before = current?.quantity ?? 0;
        const delta = item.actualQuantity - before;
        await tx.inventoryItem.update({
          where: { id: item.id },
          data: {
            theoreticalQuantity: before,
            difference: delta,
            unitCost,
            value,
          },
        });
        if (delta === 0) {
          continue;
        }
        changed++;

        await this.setQuantity(tx, tenantId, item.productId, target.id, state, {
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
              state,
              reason,
            },
          });
          continue;
        }

        // Reparto: lo que entra en el almacén sale de General (o vuelve a
        // General si se contó menos de lo que ya tenía el almacén). Lo
        // contado limpio sale del limpio de General; si allí no hay limpio,
        // sale del sucio, con los kilos sucios que hicieron falta (÷ 1 − merma).
        let sourceState: StockState = state;
        let sourceQty = delta;
        if (state === STOCK_CLEAN && delta > 0) {
          const sourceClean = await tx.stock.findFirst({
            where: {
              tenantId,
              productId: item.productId,
              warehouseId: source!.id,
              state: STOCK_CLEAN,
            },
            select: { quantity: true },
          });
          if (!sourceClean || sourceClean.quantity <= 0) {
            sourceState = STOCK_RAW;
            sourceQty = delta / wasteYieldFactor(product?.wastePercentage);
            cleanFromRaw.push(item.productId);
          }
        }
        const sourceAfter = await this.setQuantity(
          tx,
          tenantId,
          item.productId,
          source!.id,
          sourceState,
          { increment: -sourceQty },
        );
        if (sourceAfter < 0) {
          sourceBelowZero.push(item.productId);
        }
        const out =
          delta > 0
            ? {
                warehouseId: source!.id,
                quantity: sourceQty,
                state: sourceState,
              }
            : { warehouseId: target.id, quantity: -delta, state };
        const into =
          delta > 0
            ? { warehouseId: target.id, quantity: delta, state }
            : { warehouseId: source!.id, quantity: -delta, state };
        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            type: "EXIT",
            unit: item.unit,
            reason,
            ...out,
          },
        });
        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            type: "ENTRANCE",
            unit: item.unit,
            reason,
            ...into,
          },
        });
      }

      totalValue = roundMoney(totalValue);
      await tx.inventory.update({
        where: { id: inventory.id },
        data: { totalValue },
      });

      return {
        success: true,
        data: {
          id: inventory.id,
          mode: inventory.mode,
          counted: inventory.items.length,
          changed,
          totalValue,
          // Reparto: artículos con los que General se ha quedado en negativo
          // (se contó más de lo que figuraba). Se corrige con un inventario
          // de General en modo ajuste.
          sourceBelowZero,
          // Reparto: artículos contados limpios que salieron del sucio de
          // General porque allí no figuraba limpio.
          cleanFromRaw,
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
    state: StockState,
    change: { set: number } | { increment: number },
  ): Promise<number> {
    const row = await tx.stock.findFirst({
      where: { tenantId, productId, warehouseId, state },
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
      data: { tenantId, productId, warehouseId, state, quantity },
    });
    return quantity;
  }
}
