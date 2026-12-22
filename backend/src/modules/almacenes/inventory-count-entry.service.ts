import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import {
  STOCK_RAW,
  stockStateFor,
  type StockState,
} from "../../common/utils/stock-state.util";
import {
  AddInventoryCountEntryDto,
  SetProductShelfDto,
} from "./dto/almacenes.dto";
import { wasteYieldFactor } from "../../common/utils/product-costing.util";
import { pieceUnitOf, piecesToReference } from "./inventory-piece-weight";

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** Unidades de referencia que trae el formato de compra (1 si se compra suelto). */
export const formatSizeOf = (product: { unitSize: number }) =>
  product.unitSize > 0 ? product.unitSize : 1;

/**
 * Recuentos de un inventario abierto hechos por varias personas a la vez.
 * Cada recuento es una entrada con su usuario. La línea del inventario
 * (InventoryItem) guarda la suma de sus entradas, que es lo que se aplica al
 * cerrar. También guarda la balda de cada artículo en cada almacén.
 */
@Injectable()
export class InventoryCountEntryService {
  constructor(private readonly prisma: PrismaService) {}

  async addEntry(
    tenantId: string,
    userId: string,
    inventoryId: string,
    productId: string,
    dto: AddInventoryCountEntryDto,
  ) {
    const boxes = dto.boxes ?? null;
    const loose = dto.loose ?? null;
    const pieces = dto.pieces ?? null;
    const pieceWeight = pieces === null ? null : (dto.pieceWeight ?? null);
    if (boxes === null && loose === null && pieces === null) {
      throw new BadRequestException("Escribe cuánto has contado");
    }
    if (pieces !== null && pieceWeight === null) {
      throw new BadRequestException("Escribe cuánto pesa cada pieza");
    }

    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId },
      select: {
        id: true,
        name: true,
        storedClean: true,
        referenceUnit: true,
        purchaseFormat: true,
        unitSize: true,
        wastePercentage: true,
        portionWeight: true,
        countedClean: true,
      },
    });
    if (!product) {
      throw new NotFoundException("Artículo no encontrado");
    }
    const state = stockStateFor(product, dto.state);
    // El total se calcula aquí con el formato actual del artículo: el cliente
    // solo manda lo que se escribió.
    const fromPieces =
      pieces === null || pieceWeight === null
        ? 0
        : piecesToReference(pieces, pieceWeight, product, state);
    if (fromPieces === null) {
      throw new BadRequestException(
        "Este artículo ya va por unidades: apúntalas en su campo",
      );
    }
    if (dto.looseClean && !pieceUnitOf(product.referenceUnit)) {
      throw new BadRequestException(
        "El peso limpio solo vale para artículos que van por peso o volumen",
      );
    }
    // En el stock limpio lo suelto ya va sin merma: no hay nada que sumarle.
    const looseClean =
      dto.looseClean === true && loose !== null && state === STOCK_RAW;
    const looseQuantity = looseClean
      ? round4((loose ?? 0) / wasteYieldFactor(product.wastePercentage))
      : (loose ?? 0);
    const quantity =
      (boxes ?? 0) * formatSizeOf(product) + looseQuantity + fromPieces;
    const unit = product.referenceUnit || product.purchaseFormat || "ud";

    return this.prisma.$transaction(async (tx) => {
      await this.lockOpenInventory(tx, tenantId, inventoryId);
      const entry = await tx.inventoryCountEntry.create({
        data: {
          tenantId,
          inventoryId,
          productId,
          state,
          boxes,
          loose,
          looseClean,
          pieces,
          pieceWeight,
          quantity,
          userId,
        },
      });
      // El peso de la pieza y si se pesa limpio se recuerdan para el próximo
      // recuento.
      const remember = {
        ...(pieceWeight !== null && pieceWeight !== product.portionWeight
          ? { portionWeight: pieceWeight }
          : {}),
        ...(dto.looseClean !== undefined &&
        loose !== null &&
        state === STOCK_RAW &&
        looseClean !== product.countedClean
          ? { countedClean: looseClean }
          : {}),
      };
      if (Object.keys(remember).length > 0) {
        await tx.product.updateMany({
          where: { id: productId, tenantId },
          data: remember,
        });
      }
      const counted = await this.syncItem(
        tx,
        inventoryId,
        productId,
        state,
        unit,
      );
      return { entryId: entry.id, productId, state, quantity, counted };
    });
  }

  /** Borra un recuento equivocado; la línea pasa a la suma de los que quedan. */
  async deleteEntry(tenantId: string, inventoryId: string, entryId: string) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockOpenInventory(tx, tenantId, inventoryId);
      const entry = await tx.inventoryCountEntry.findFirst({
        where: { id: entryId, inventoryId, tenantId },
      });
      if (!entry) {
        throw new NotFoundException("Recuento no encontrado");
      }
      await tx.inventoryCountEntry.delete({ where: { id: entry.id } });
      const item = await tx.inventoryItem.findUnique({
        where: {
          inventoryId_productId_state: {
            inventoryId,
            productId: entry.productId,
            state: entry.state,
          },
        },
        select: { unit: true },
      });
      const counted = await this.syncItem(
        tx,
        inventoryId,
        entry.productId,
        entry.state as StockState,
        item?.unit ?? "ud",
      );
      return { productId: entry.productId, state: entry.state, counted };
    });
  }

  /** Pone o quita (null) la balda de un artículo en un almacén. */
  async setShelf(
    tenantId: string,
    warehouseId: string,
    productId: string,
    dto: SetProductShelfDto,
  ) {
    const [warehouse, product] = await Promise.all([
      this.prisma.warehouse.findFirst({
        where: { id: warehouseId, tenantId },
        select: { id: true },
      }),
      this.prisma.product.findFirst({
        where: { id: productId, tenantId },
        select: { id: true },
      }),
    ]);
    if (!warehouse) {
      throw new NotFoundException("Almacén no encontrado");
    }
    if (!product) {
      throw new NotFoundException("Artículo no encontrado");
    }

    if (dto.shelf === null || dto.shelf === undefined) {
      await this.prisma.productShelf.deleteMany({
        where: { tenantId, warehouseId, productId },
      });
      return { productId, warehouseId, shelf: null };
    }
    await this.prisma.productShelf.upsert({
      where: { productId_warehouseId: { productId, warehouseId } },
      create: { tenantId, productId, warehouseId, shelf: dto.shelf },
      update: { shelf: dto.shelf },
    });
    return { productId, warehouseId, shelf: dto.shelf };
  }

  /**
   * Bloquea la fila del inventario hasta el final de la transacción y
   * comprueba que sigue abierto. Así dos recuentos a la vez se suman en orden
   * y ninguno entra en un inventario que se está cerrando.
   */
  private async lockOpenInventory(
    tx: any,
    tenantId: string,
    inventoryId: string,
  ) {
    const rows: { status: string }[] = await tx.$queryRaw`
      SELECT "status" FROM "inventories"
      WHERE "id" = ${inventoryId} AND "tenantId" = ${tenantId}
      FOR UPDATE`;
    if (rows.length === 0) {
      throw new NotFoundException("Inventario no encontrado");
    }
    if (rows[0].status !== "PENDING") {
      throw new BadRequestException("Este inventario ya está cerrado");
    }
  }

  /**
   * Deja la línea del inventario igual a la suma de sus entradas. Sin
   * entradas, la línea se borra y el artículo vuelve a «sin contar».
   */
  private async syncItem(
    tx: any,
    inventoryId: string,
    productId: string,
    state: StockState,
    unit: string,
  ): Promise<number | null> {
    const agg = await tx.inventoryCountEntry.aggregate({
      where: { inventoryId, productId, state },
      _sum: { quantity: true },
      _count: { _all: true },
    });
    if (agg._count._all === 0) {
      await tx.inventoryItem.deleteMany({
        where: { inventoryId, productId, state },
      });
      return null;
    }
    const counted = agg._sum.quantity ?? 0;
    await tx.inventoryItem.upsert({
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
      update: { quantity: counted, actualQuantity: counted },
    });
    return counted;
  }
}
