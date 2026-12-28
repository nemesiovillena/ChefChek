import { STOCK_RAW } from "../../../common/utils/stock-state.util";
import { ALREADY_IN_STOCK_UNIT } from "../../../common/utils/stock-units.util";

/** Lo que una línea debe tener metido en stock, en la unidad de referencia. */
export interface LineStockTarget {
  productId: string;
  warehouseId: string | null;
  quantity: number;
  movement: {
    quantity: number;
    unit: string;
    originalQuantity?: number | null;
    originalUnit?: string | null;
    unitUncertain?: boolean;
  };
}

interface LedgerAlbaran {
  id: string;
  internalNumber: string;
  receivedAt?: Date | null;
  createdAt?: Date;
}

interface LedgerLine {
  id: string;
  stockedProductId?: string | null;
  stockedWarehouseId?: string | null;
  stockedQuantity?: number | null;
}

/** Cuándo llegó la mercancía; los albaranes antiguos no lo guardaban. */
export const arrivalOf = (albaran: LedgerAlbaran): Date | null =>
  albaran.receivedAt ?? albaran.createdAt ?? null;

/**
 * ¿Se ha contado el artículo en ese almacén después de llegar la mercancía? Lo
 * contado ya la incluye (o ya se había gastado), así que no se vuelve a sumar.
 */
export async function countedSince(
  tx: any,
  tenantId: string,
  productId: string,
  warehouseId: string | null,
  arrivedAt: Date | null,
): Promise<boolean> {
  if (!arrivedAt || !warehouseId) {
    return false;
  }
  const inventory = { tenantId, warehouseId, status: "COMPLETED" };
  const item = await tx.inventoryItem.findFirst({
    where: {
      productId,
      state: STOCK_RAW,
      OR: [
        { countedAt: { gte: arrivedAt }, inventory },
        {
          countedAt: null,
          inventory: { ...inventory, completedAt: { gte: arrivedAt } },
        },
      ],
    },
    select: { id: true },
  });
  if (item) {
    return true;
  }
  // Almacén contado entero: lo que no tiene línea estaba a 0, salvo que el
  // artículo no existiera todavía y nadie pudiera contarlo.
  const product = await tx.product.findFirst({
    where: { id: productId, tenantId },
    select: { createdAt: true },
  });
  const since = product?.createdAt > arrivedAt ? product.createdAt : arrivedAt;
  const full = await tx.inventory.findFirst({
    where: {
      ...inventory,
      fullCount: true,
      completedAt: { gte: since },
      items: { none: { productId, state: STOCK_RAW } },
    },
    select: { id: true },
  });
  return !!full;
}

/** Suma (o resta) al stock y deja el movimiento, salvo que ya esté contado. */
export async function moveReceivedStock(
  tx: any,
  tenantId: string,
  albaran: LedgerAlbaran,
  target: LineStockTarget,
  type: "ENTRANCE" | "ADJUSTMENT",
  reason: string,
  lotId?: string,
): Promise<void> {
  const { productId, warehouseId, quantity } = target;
  if (quantity === 0) {
    return;
  }
  const arrivedAt = arrivalOf(albaran);
  if (await countedSince(tx, tenantId, productId, warehouseId, arrivedAt)) {
    return;
  }
  await tx.stockMovement.create({
    data: {
      productId,
      warehouseId,
      lotId,
      type,
      ...target.movement,
      reason,
      arrivedAt,
    },
  });
  const stock = await tx.stock.findFirst({
    where: {
      productId,
      warehouseId: warehouseId || null,
      tenantId,
      state: STOCK_RAW,
    },
  });
  if (stock) {
    await tx.stock.update({
      where: { id: stock.id },
      data: { quantity: { increment: quantity } },
    });
  } else {
    await tx.stock.create({
      data: { tenantId, productId, warehouseId, quantity },
    });
  }
}

/**
 * Lleva el stock a lo que dice la línea ahora: la primera vez entra entera y
 * después solo se mueve la diferencia (o sale de un artículo o almacén y entra
 * en otro). Repetirlo sin cambios no hace nada. `target` null = no debe tener
 * nada en stock.
 */
export async function syncLineStock(
  tx: any,
  tenantId: string,
  albaran: LedgerAlbaran,
  line: LedgerLine,
  target: LineStockTarget | null,
  options: { reason?: string; lotId?: string } = {},
): Promise<void> {
  const label = `albarán ${albaran.internalNumber} (${albaran.id})`;
  const correction = options.reason ?? `Corrección en ${label}`;
  const previous = line.stockedProductId
    ? {
        productId: line.stockedProductId,
        warehouseId: line.stockedWarehouseId ?? null,
        quantity: Number(line.stockedQuantity ?? 0),
      }
    : null;
  if (!previous && !target) {
    return;
  }
  const samePlace =
    previous &&
    target &&
    previous.productId === target.productId &&
    previous.warehouseId === target.warehouseId;

  // Cambia de almacén algo que ya se contó donde entró: ese recuento lo
  // incluye, y sumarlo en el nuevo lo duplicaría.
  const countedWhereItWas =
    !!previous &&
    !samePlace &&
    previous.productId === target?.productId &&
    (await countedSince(
      tx,
      tenantId,
      previous.productId,
      previous.warehouseId,
      arrivalOf(albaran),
    ));

  if (previous) {
    const change =
      Math.round(
        ((samePlace ? target.quantity : 0) - previous.quantity) * 10000,
      ) / 10000;
    if (samePlace && change === 0) {
      return;
    }
    const unit = samePlace
      ? target.movement.unit
      : ((
          await tx.product.findFirst({
            where: { id: previous.productId, tenantId },
            select: { referenceUnit: true },
          })
        )?.referenceUnit ?? "");
    await moveReceivedStock(
      tx,
      tenantId,
      albaran,
      {
        ...previous,
        quantity: change,
        movement: {
          quantity: change,
          unit,
          originalQuantity: change,
          originalUnit: ALREADY_IN_STOCK_UNIT,
        },
      },
      "ADJUSTMENT",
      correction,
      options.lotId,
    );
  }
  if (target && !samePlace && !countedWhereItWas) {
    await moveReceivedStock(
      tx,
      tenantId,
      albaran,
      target,
      target.quantity < 0 ? "ADJUSTMENT" : "ENTRANCE",
      options.reason ?? `Entrada desde ${label}`,
      options.lotId,
    );
  }
  await tx.albaranLine.update({
    where: { id: line.id },
    data: {
      stockedProductId: target?.productId ?? null,
      stockedWarehouseId: target?.warehouseId ?? null,
      stockedQuantity: target?.quantity ?? null,
    },
  });
}
