import { Injectable, Logger } from "@nestjs/common";
import { resolveReturnIncident } from "./albaran-return-incident";
import { PrismaService } from "../../../common/services/prisma.service";
import { NotificationsService } from "../../core/notifications.service";
import { ProductSupplierOffersService } from "../../products/product-supplier-offers.service";
import { PriceAgreementService } from "../../compras/services/price-agreement.service";
import { CostingConfigService } from "../../costing-config/costing-config.service";
import { LotService } from "./lot.service";
import {
  applySupplierOffer,
  SUPPLIER_FORMAT_OFFER_FIELDS,
  withSupplierFormat,
} from "./supplier-stock-format";
import {
  detectChargeChange,
  previousChargeAmounts,
} from "./service-charge-price";
import { AlbaranStatus, LineStatus, LineMatchStatus } from "@prisma/client";
import { resolveAlbaranLineCost } from "../../../common/utils/albaran-line-cost.util";
import { normalizeProductNameCase } from "../../../common/utils/product-name-case.util";
import { resolveDefaultWarehouseId } from "../../almacenes/default-warehouse";
import { StorageWarehouseService } from "../../almacenes/storage-warehouse.service";
import {
  LineUnitBasisChoice,
  STOCK_UNIT_PRODUCT_FIELDS,
  StockUnitProduct,
  toFormatPrice,
  toReferenceQuantity,
  toStockEntry,
} from "../../../common/utils/stock-units.util";
import {
  LineStockTarget,
  moveReceivedStock,
  syncLineStock,
} from "./line-stock-ledger";

/**
 * Normaliza cualquier variante de unidad leída del OCR (kg, Kg, kilo, L,
 * litro, UD...) al símbolo real usado en el catálogo de unidades del tenant
 * (kilo/litro/unidad — no kg/L/und, que no coinciden con ningún símbolo real
 * y dejan el selector de "Unidad de referencia" en blanco al editar el
 * artículo). Espejo de frontend/src/lib/unit-symbols.ts +
 * create-product-inline.tsx resolveDefaultUnit — mismo criterio en ambos
 * lados. Si no reconoce nada, cae a "kilo" (la mayoría de artículos van por
 * kilos); si el valor ya es un símbolo custom del tenant (ej. "caja",
 * "bote"), se respeta tal cual.
 */
function normalizeUnit(unit: string): string {
  if (!unit) {
    return "kilo";
  }
  const u = unit.toLowerCase().trim();
  if (u === "kg" || u === "kilo" || u === "kilogramo" || u === "kilogramos") {
    return "kilo";
  }
  if (u === "l" || u === "litro" || u === "litros") {
    return "litro";
  }
  if (
    u === "und" ||
    u === "ud" ||
    u === "unida" ||
    u === "unidad" ||
    u === "unidades"
  ) {
    return "unidad";
  }
  return unit;
}

/** Entrada de stock en la unidad de referencia del artículo (ver toStockEntry). */
function stockEntry(
  product: Parameters<typeof toStockEntry>[0],
  quantity: number,
  unit: string | null | undefined,
  unitPrice?: number | null,
  basis?: LineUnitBasisChoice | null,
) {
  return toStockEntry(
    product,
    quantity,
    unit,
    unitPrice,
    normalizeUnit(product.referenceUnit || "kilo"),
    basis,
  );
}

/** Dos cambios a la vez en un albarán no pueden mover su stock dos veces. */
async function lockAlbaran(tx: any, albaranId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "albaranes" WHERE "id" = ${albaranId} FOR UPDATE`;
}

const returnReason = (albaran: { id: string; internalNumber: string }) =>
  `Devolución al proveedor en albarán ${albaran.internalNumber} (${albaran.id})`;

/** Lo que dejaría una línea en la ficha si se confirma (ver linePricePreviews). */
export interface LinePricePreview {
  /** € por formato que quedaría; null si es regalo o abono. */
  formatPrice: number | null;
  /** € por formato que tiene ahora la ficha (o la oferta del proveedor). */
  currentPrice: number | null;
  /** «ud» que el precio no aclara: hay que elegir formato o unidad suelta. */
  needsBasis: boolean;
  purchaseFormat: string | null;
  unitsPerFormat: number;
  referenceUnitSize: number;
  unitSize: number;
  referenceUnit: string | null;
}

/**
 * Precio de compra de la ficha (€ por formato) que deja una línea al
 * confirmarse. El proveedor factura en su unidad (litro, garrafa, caja) y la
 * ficha guarda el del formato que se pide: se convierte con la misma regla que
 * el stock (toFormatPrice). La «ud» dudosa la resuelve el usuario (unitBasis):
 * la confirmación no deja pasar una línea sin resolver.
 *
 * Excepción: un artículo creado inline durante la revisión de ESTE albarán ya
 * guarda el precio POR FORMATO convertido desde el precio por unidad de
 * referencia del papel ("72 ud × 1,3221" con caja de 24 → 31,73 €/caja). Se
 * detecta porque nació con el albarán y su precio coincide con línea × formato,
 * y la línea se lleva a esa misma base.
 */
function lineFormatPrice(
  product: {
    purchasePrice: number | null;
    unitSize: number;
    createdAt: Date;
  },
  stockProduct: StockUnitProduct,
  albaranCreatedAt: Date,
  line: {
    quantity: number;
    unit: string | null;
    unitPrice: number;
    totalPrice?: number | null;
    unitBasis?: LineUnitBasisChoice | null;
  },
  unitCost: number,
): number {
  const currentPrice = Number(product.purchasePrice);
  const grossLinePrice = Number(line.unitPrice);
  const createdInlineFromThisAlbaran =
    product.unitSize > 1 &&
    grossLinePrice > 0 &&
    product.createdAt >= albaranCreatedAt &&
    Math.abs(currentPrice - grossLinePrice * product.unitSize) <=
      Math.max(0.01, currentPrice * 0.005);
  if (createdInlineFromThisAlbaran) {
    return unitCost * product.unitSize;
  }
  return toFormatPrice(
    stockProduct,
    Number(line.quantity),
    line.unit || "kilo",
    grossLinePrice,
    unitCost,
    line.unitBasis,
    line.totalPrice === null || line.totalPrice === undefined
      ? null
      : Number(line.totalPrice),
  ).price;
}

@Injectable()
export class AlbaranStockService {
  private readonly logger = new Logger(AlbaranStockService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
    private readonly productSupplierOffersService: ProductSupplierOffersService,
    private readonly priceAgreementService: PriceAgreementService,
    private readonly lotService: LotService,
    private readonly costingConfigService: CostingConfigService,
    private readonly storageWarehouses: StorageWarehouseService,
  ) {}

  /**
   * Confirmación de oficina: precios, ofertas y lotes de cada línea. El stock
   * ya entró con «Mercancía recibida» y aquí solo se mueve la diferencia; los
   * albaranes anteriores a esa regla entran ahora. Repetirla no hace nada.
   */
  async processStockOnConfirmation(
    albaranId: string,
    tenantId: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockAlbaran(tx, albaranId);
      const found = await tx.albaran.findFirst({
        where: { id: albaranId, tenantId },
        include: { lines: true, supplier: true },
      });

      if (!found) {
        this.logger.warn(`Albarán ${albaranId} no encontrado`);
        return;
      }
      // Los recibidos con fecha ya tienen movimientos de la recepción; en los
      // anteriores y en los manuales, tenerlos significa que ya se asentó todo.
      const settled =
        found.costsAppliedAt ||
        (!found.receivedAt &&
          (await tx.stockMovement.findFirst({
            where: { reason: { contains: albaranId } },
          })));
      if (settled) {
        this.logger.log(`Albarán ${albaranId}: ya asentado, omitiendo`);
        return;
      }
      const albaran = await this.withWarehouse(tx, found, tenantId);

      const confirmedLines = albaran.lines.filter(
        (l) => l.lineStatus === LineStatus.CONFIRMADO,
      );

      if (confirmedLines.length === 0) {
        this.logger.log(`Albarán ${albaranId}: sin líneas confirmadas`);
        return;
      }

      // Las líneas negativas (devoluciones, envases) van al final: una
      // devolución resta del lote de su línea original, que ha de existir ya.
      const placed = await this.fixLineWarehouses(
        tx,
        albaran,
        confirmedLines,
        tenantId,
      );
      const ordered = [...placed].sort(
        (a, b) =>
          Number(Number(a.quantity) < 0) - Number(Number(b.quantity) < 0),
      );
      for (const line of ordered) {
        await this.processConfirmedLine(tx, albaran, line, tenantId);
      }
      await tx.albaran.update({
        where: { id: albaranId },
        data: { costsAppliedAt: new Date() },
      });

      this.logger.log(
        `Albarán ${albaranId}: procesadas ${confirmedLines.length} líneas`,
      );

      // Generate supplier OCR layout hints from confirmed lines
      if (albaran.supplierId) {
        await this.generateSupplierHints(tx, albaran, confirmedLines, tenantId);
      }
    });
  }

  /**
   * Pone el stock al día con un albarán recibido y aún sin confirmar: entra lo
   * que tiene artículo y, tras cada cambio, se mueve solo la diferencia. No toca
   * precios. No hace nada en los demás estados ni en los albaranes que se
   * recibieron antes de que la cantidad entrara al recibir.
   */
  async syncReceivedStock(albaranId: string, tenantId: string): Promise<void> {
    await this.prisma.$transaction(
      async (tx: any) => {
        await lockAlbaran(tx, albaranId);
        const found = await tx.albaran.findFirst({
          where: { id: albaranId, tenantId },
          include: { lines: true },
        });
        if (found?.status !== AlbaranStatus.REVISADO || !found.receivedAt) {
          return;
        }
        const albaran = await this.withWarehouse(tx, found, tenantId);
        const lines = await this.fixLineWarehouses(
          tx,
          albaran,
          albaran.lines,
          tenantId,
          false,
        );
        for (const line of lines) {
          const receipt = await this.receiptOf(tx, albaran, line, tenantId);
          if (receipt !== undefined) {
            await syncLineStock(
              tx,
              tenantId,
              albaran,
              line,
              receipt?.target ?? null,
              { reason: receipt?.reason },
            );
          }
        }
      },
      { timeout: 30000 },
    );
  }

  /** Saca del stock lo que metió un albarán sin confirmar que se va a borrar. */
  async releaseReceivedStock(
    albaranId: string,
    tenantId: string,
  ): Promise<void> {
    await this.prisma.$transaction(
      async (tx: any) => {
        await lockAlbaran(tx, albaranId);
        const albaran = await tx.albaran.findFirst({
          where: { id: albaranId, tenantId },
          include: { lines: true },
        });
        for (const line of albaran?.lines ?? []) {
          await syncLineStock(tx, tenantId, albaran, line, null, {
            reason: `Eliminado el albarán ${albaran.internalNumber} (${albaran.id})`,
          });
        }
      },
      { timeout: 30000 },
    );
  }

  /**
   * Lo que una línea recibida mete en stock. null = nada (rechazada, sin
   * artículo, cargo sin inventario, abono de una devolución o «ud» sin aclarar);
   * undefined = el artículo ya no existe y no se toca.
   */
  private async receiptOf(
    tx: any,
    albaran: any,
    line: any,
    tenantId: string,
  ): Promise<{ target: LineStockTarget; reason?: string } | null | undefined> {
    if (line.lineStatus === LineStatus.RECHAZADO || !line.matchedProductId) {
      return null;
    }
    const albaranReturn = await tx.albaranReturn.findFirst({
      where: {
        OR: [{ appliedLineId: line.id }, { creditNoteLineId: line.id }],
      },
    });
    if (albaranReturn?.creditNoteLineId === line.id) {
      return null;
    }
    const product = await tx.product.findFirst({
      where: { id: line.matchedProductId, tenantId },
      select: {
        id: true,
        tracksInventory: true,
        discountPercentage: true,
        ...STOCK_UNIT_PRODUCT_FIELDS,
      },
    });
    if (!product) {
      return undefined;
    }
    const quantity = Number(line.quantity);
    if (!product.tracksInventory || quantity === 0) {
      return null;
    }
    const stockProduct = await withSupplierFormat(
      tx,
      product,
      albaran.supplierId,
      tenantId,
    );
    const cost = albaranReturn
      ? Number(line.unitPrice)
      : resolveAlbaranLineCost({
          applyDiscountToCost: !!albaran.applyDiscountToCost,
          quantity,
          unitPrice: Number(line.unitPrice),
          totalPrice:
            line.totalPrice === null || line.totalPrice === undefined
              ? null
              : Number(line.totalPrice),
          discountPercentage: product.discountPercentage,
        });
    if (
      quantity > 0 &&
      cost > 0 &&
      !line.unitBasis &&
      toReferenceQuantity(stockProduct, quantity, line.unit, cost).needsBasis
    ) {
      return null;
    }
    const entry = stockEntry(
      stockProduct,
      quantity,
      line.unit || "kilo",
      cost,
      line.unitBasis,
    );
    return {
      target: {
        productId: product.id,
        warehouseId: albaranReturn
          ? await this.returnWarehouseId(tx, albaran, line, albaranReturn)
          : (line.warehouseId ?? albaran.warehouseId),
        ...entry,
      },
      reason: albaranReturn ? returnReason(albaran) : undefined,
    };
  }

  /** El género devuelto sale de donde entró: el almacén de la línea original. */
  private async returnWarehouseId(
    tx: any,
    albaran: { warehouseId: string | null },
    line: { warehouseId?: string | null },
    albaranReturn: { lineId: string | null },
  ): Promise<string | null> {
    const original = albaranReturn.lineId
      ? await tx.albaranLine.findUnique({
          where: { id: albaranReturn.lineId },
          select: {
            warehouseId: true,
            albaran: { select: { warehouseId: true } },
          },
        })
      : null;
    return (
      original?.warehouseId ??
      original?.albaran?.warehouseId ??
      line.warehouseId ??
      albaran.warehouseId
    );
  }

  /**
   * Vista previa, por línea, del precio que dejaría la confirmación en la ficha
   * (€ por formato del proveedor) frente al de ahora, con el formato para
   * pintar «= 34,50 €/caja · 2,30 €/l» y si hay que preguntar qué es 1 ud.
   * Misma cuenta que la confirmación; no escribe nada.
   */
  async linePricePreviews(
    albaran: {
      createdAt: Date;
      supplierId: string | null;
      applyDiscountToCost: boolean | null;
      lines: any[];
    },
    tenantId: string,
  ): Promise<Record<string, LinePricePreview>> {
    const lines = albaran.lines.filter(
      (l) => l.matchedProduct && l.lineStatus !== LineStatus.RECHAZADO,
    );
    if (lines.length === 0) {
      return {};
    }
    const offers = albaran.supplierId
      ? await this.prisma.productSupplierOffer.findMany({
          where: {
            tenantId,
            supplierId: albaran.supplierId,
            deletedAt: null,
            productId: { in: lines.map((l) => l.matchedProductId) },
          },
          select: { productId: true, ...SUPPLIER_FORMAT_OFFER_FIELDS },
        })
      : [];
    const offerByProduct = new Map(offers.map((o) => [o.productId, o]));

    const previews: Record<string, LinePricePreview> = {};
    for (const line of lines) {
      const product = line.matchedProduct;
      const stockProduct = applySupplierOffer(
        product,
        offerByProduct.get(product.id) ?? null,
      );
      const quantity = Number(line.quantity);
      const unitCost = resolveAlbaranLineCost({
        applyDiscountToCost: !!albaran.applyDiscountToCost,
        quantity,
        unitPrice: Number(line.unitPrice),
        totalPrice:
          line.totalPrice === null || line.totalPrice === undefined
            ? null
            : Number(line.totalPrice),
        discountPercentage: product.discountPercentage,
      });
      const unitsPerFormat = Math.max(
        Number(stockProduct.unitsPerFormat) || 1,
        1,
      );
      const referenceUnitSize = Number(stockProduct.referenceUnitSize) || 1;
      previews[line.id] = {
        formatPrice:
          unitCost > 0
            ? lineFormatPrice(
                product,
                stockProduct,
                albaran.createdAt,
                line,
                unitCost,
              )
            : null,
        currentPrice: Number(stockProduct.purchasePrice) || null,
        needsBasis:
          quantity > 0 &&
          unitCost > 0 &&
          !!toReferenceQuantity(stockProduct, quantity, line.unit, unitCost)
            .needsBasis,
        purchaseFormat: stockProduct.purchaseFormat || null,
        unitsPerFormat,
        referenceUnitSize,
        unitSize:
          Number(stockProduct.unitSize) || unitsPerFormat * referenceUnitSize,
        referenceUnit: stockProduct.referenceUnit || null,
      };
    }
    return previews;
  }

  /**
   * Coste de una línea llevado al precio de compra de la ficha (€ por formato
   * del proveedor que entrega). Lo usan las correcciones de precio y cantidad
   * de un albarán ya confirmado, para guardar en la misma base que la
   * confirmación.
   */
  async formatPriceForLine(
    tx: any,
    productId: string,
    supplierId: string | null,
    tenantId: string,
    line: {
      quantity: number;
      unit: string | null;
      unitPrice: number;
      totalPrice?: number | null;
      unitBasis?: LineUnitBasisChoice | null;
    },
    unitCost: number,
  ): Promise<number> {
    const product = await tx.product.findFirst({
      where: { id: productId, tenantId },
      select: { id: true, ...STOCK_UNIT_PRODUCT_FIELDS },
    });
    if (!product) {
      return unitCost;
    }
    return toFormatPrice(
      await withSupplierFormat(tx, product, supplierId, tenantId),
      line.quantity,
      line.unit || "kilo",
      line.unitPrice,
      unitCost,
      line.unitBasis,
      line.totalPrice ?? null,
    ).price;
  }

  /**
   * Líneas cuya «ud» no se sabe si es el formato entero o una unidad suelta
   * (caja 3 × 5 L facturada «ud» a un precio que no se parece ni al de la caja
   * ni al de la garrafa) y que el usuario aún no ha resuelto. Sin resolver, la
   * confirmación guardaría un precio y un stock equivocados.
   */
  async findLinesNeedingUnitBasis(
    albaranId: string,
    tenantId: string,
  ): Promise<{ id: string; description: string }[]> {
    const albaran = await this.prisma.albaran.findFirst({
      where: { id: albaranId, tenantId },
      include: { lines: { include: { matchedProduct: true } } },
    });
    if (!albaran) {
      return [];
    }
    const pending = albaran.lines.filter(
      (l) => l.lineStatus === LineStatus.CONFIRMADO && !l.unitBasis,
    );
    if (pending.length === 0) {
      return [];
    }
    const previews = await this.linePricePreviews(
      { ...albaran, lines: pending },
      tenantId,
    );
    return pending
      .filter((l) => previews[l.id]?.needsBasis)
      .map((l) => ({ id: l.id, description: l.description }));
  }

  /**
   * Asienta una línea añadida a mano a un albarán YA confirmado (p. ej. una
   * tasa que el OCR no leyó): mismos efectos que tuvo cada línea al confirmar
   * (oferta/preferencia, histórico, pactos, lote, movimiento y stock — lo que
   * aplique según el artículo), pero sin el chequeo de idempotencia por
   * albarán, que aquí siempre encontraría los movimientos de la confirmación
   * y no haría nada. Lo llama AlbaranesService.addLine dentro de su misma
   * transacción (creación de la línea + totales + asiento van a una).
   */
  async processAddedLine(
    tx: any,
    albaran: any,
    line: any,
    tenantId: string,
  ): Promise<void> {
    const target = await this.withWarehouse(tx, albaran, tenantId);
    const [placed] = await this.fixLineWarehouses(tx, target, [line], tenantId);
    await this.processConfirmedLine(tx, target, placed, tenantId);
  }

  /**
   * Decide el almacén de cada línea (el elegido en ella, el de su artículo o
   * categoría, o el de la cabecera) y lo deja guardado si no es el de la
   * cabecera: correcciones y devoluciones posteriores van al mismo sitio aunque
   * después se cambie dónde se guarda esa categoría. Al recibir no se guarda
   * (`save` false): oficina aún puede cambiarlo, y la pantalla lo mostraría como
   * elegido a mano.
   */
  private async fixLineWarehouses(
    tx: any,
    albaran: { warehouseId: string | null },
    lines: any[],
    tenantId: string,
    save = true,
  ): Promise<any[]> {
    const destinations = await this.storageWarehouses.resolveForLines(
      tenantId,
      lines,
      tx,
    );
    const placed: any[] = [];
    for (const line of lines) {
      const warehouseId =
        destinations.get(line.id)?.warehouseId ?? albaran.warehouseId;
      if (save && warehouseId !== (line.warehouseId ?? albaran.warehouseId)) {
        await tx.albaranLine.update({
          where: { id: line.id },
          data: { warehouseId },
        });
      }
      placed.push({ ...line, warehouseId });
    }
    return placed;
  }

  /**
   * Albarán sin almacén (anterior a los almacenes o creado sin elegirlo): se
   * le asigna el predeterminado del tenant y se guarda, para que confirmación,
   * líneas añadidas, correcciones y devoluciones vayan siempre al mismo almacén.
   */
  private async withWarehouse<
    T extends { id: string; warehouseId: string | null },
  >(tx: any, albaran: T, tenantId: string): Promise<T> {
    if (albaran.warehouseId) {
      return albaran;
    }
    // Se relee de BD: si el llamador no cargó el campo, no hay que pisarlo.
    const stored = await tx.albaran.findFirst({
      where: { id: albaran.id, tenantId },
      select: { warehouseId: true },
    });
    if (stored?.warehouseId) {
      return { ...albaran, warehouseId: stored.warehouseId };
    }
    const warehouseId = await resolveDefaultWarehouseId(tx, tenantId);
    await tx.albaran.update({
      where: { id: albaran.id },
      data: { warehouseId },
    });
    return { ...albaran, warehouseId };
  }

  /**
   * Corrección de cantidad en una línea de un albarán YA confirmado (peso o
   * unidades mal leídos): la confirmación dio entrada a la cantidad vieja, así
   * que se apunta solo la diferencia — movimiento ADJUSTMENT con signo, stock
   * del almacén y cantidad del lote de esa línea. Artículos sin inventario
   * (portes, tasas) no tienen nada que ajustar.
   */
  async applyQuantityCorrection(
    tx: any,
    albaran: {
      id: string;
      internalNumber: string;
      warehouseId: string | null;
      supplierId: string | null;
      receivedAt?: Date | null;
      createdAt?: Date;
    },
    line: {
      id: string;
      stockedProductId?: string | null;
      matchedProductId: string | null;
      unit: string | null;
      unitPrice?: number | null;
      unitBasis?: LineUnitBasisChoice | null;
      warehouseId?: string | null;
    },
    oldQuantity: number,
    newQuantity: number,
    tenantId: string,
  ): Promise<void> {
    const delta = newQuantity - oldQuantity;
    if (delta === 0 || !line.matchedProductId) {
      return;
    }
    albaran = await this.withWarehouse(tx, albaran, tenantId);
    const warehouseId = line.warehouseId ?? albaran.warehouseId;
    const product = await tx.product.findFirst({
      where: { id: line.matchedProductId, tenantId },
      select: { id: true, tracksInventory: true, ...STOCK_UNIT_PRODUCT_FIELDS },
    });
    if (!product?.tracksInventory) {
      return;
    }
    const entry = stockEntry(
      await withSupplierFormat(tx, product, albaran.supplierId, tenantId),
      delta,
      line.unit,
      line.unitPrice,
      line.unitBasis,
    );

    const lot = await tx.lot.findUnique({ where: { albaranLineId: line.id } });
    if (lot) {
      await tx.lot.update({
        where: { id: lot.id },
        data: { quantity: newQuantity },
      });
    }

    await moveReceivedStock(
      tx,
      tenantId,
      albaran,
      { productId: product.id, warehouseId, ...entry },
      "ADJUSTMENT",
      `Corrección de cantidad en albarán ${albaran.internalNumber} (${albaran.id}): ${oldQuantity} → ${newQuantity}`,
      lot?.id,
    );
    if (line.stockedProductId) {
      await tx.albaranLine.update({
        where: { id: line.id },
        data: { stockedQuantity: { increment: entry.quantity } },
      });
    }
  }

  /**
   * Línea de devolución al proveedor: el género sale del stock y del lote de
   * la línea original (no se crea lote nuevo ni se toca el precio). Si se
   * descontó en el propio albarán, la incidencia SICTED se cierra aquí. La
   * línea de un abono aparte que cubre una devolución no mueve stock (ya salió
   * con la devolución): marca la devolución como abonada y cierra la incidencia.
   */
  private async processReturnLine(
    tx: any,
    albaran: any,
    line: any,
    albaranReturn: any,
    tenantId: string,
  ): Promise<void> {
    const label = albaran.albaranNumber || albaran.internalNumber;

    if (albaranReturn.creditNoteLineId === line.id) {
      await tx.albaranReturn.update({
        where: { id: albaranReturn.id },
        data: { creditNoteSettledAt: new Date() },
      });
      await resolveReturnIncident(
        tx,
        albaranReturn.sictedIncidentId,
        `Abonado en albarán ${label}`,
      );
      return;
    }

    const warehouseId = await this.returnWarehouseId(
      tx,
      albaran,
      line,
      albaranReturn,
    );

    const quantity = Number(line.quantity); // negativa
    const product = line.matchedProductId
      ? await tx.product.findFirst({
          where: { id: line.matchedProductId, tenantId },
          select: {
            id: true,
            name: true,
            tracksInventory: true,
            ...STOCK_UNIT_PRODUCT_FIELDS,
          },
        })
      : null;

    if (product?.tracksInventory && quantity !== 0) {
      const entry = stockEntry(
        await withSupplierFormat(tx, product, albaran.supplierId, tenantId),
        quantity,
        line.unit,
        line.unitPrice,
        line.unitBasis,
      );
      const lot = albaranReturn.lineId
        ? await tx.lot.findUnique({
            where: { albaranLineId: albaranReturn.lineId },
          })
        : null;
      if (lot) {
        await tx.lot.update({
          where: { id: lot.id },
          data: { quantity: { increment: quantity } },
        });
      }

      await syncLineStock(
        tx,
        tenantId,
        albaran,
        line,
        { productId: product.id, warehouseId, ...entry },
        { reason: returnReason(albaran), lotId: lot?.id },
      );
      this.logger.log(`Devolución: ${product.name} ${quantity} ${line.unit}`);
    }

    if (albaranReturn.settlement === "IN_ALBARAN") {
      await resolveReturnIncident(
        tx,
        albaranReturn.sictedIncidentId,
        `Descontado en albarán ${label}`,
      );
    }
  }

  /**
   * Efectos de una línea confirmada sobre artículo, precios y stock. Es el
   * cuerpo de cada iteración de processStockOnConfirmation, extraído para
   * reutilizarlo al añadir líneas a un albarán ya confirmado.
   */
  private async processConfirmedLine(
    tx: any,
    albaran: any,
    line: any,
    tenantId: string,
  ): Promise<void> {
    // Devolución al proveedor o línea de abono que la cubre: solo stock (o
    // nada) y cierre de la incidencia; nunca precio, oferta ni lote nuevo.
    const albaranReturn = await tx.albaranReturn?.findFirst({
      where: {
        OR: [{ appliedLineId: line.id }, { creditNoteLineId: line.id }],
      },
    });
    if (albaranReturn) {
      await this.processReturnLine(tx, albaran, line, albaranReturn, tenantId);
      return;
    }

    const warehouseId = line.warehouseId ?? albaran.warehouseId;
    const lineQuantity = Number(line.quantity);
    const lineCost = (discountPercentage?: number | null) =>
      resolveAlbaranLineCost({
        applyDiscountToCost: !!albaran.applyDiscountToCost,
        quantity: lineQuantity,
        unitPrice: Number(line.unitPrice),
        totalPrice:
          line.totalPrice === null || line.totalPrice === undefined
            ? null
            : Number(line.totalPrice),
        discountPercentage,
      });
    const lineUnit = line.unit || "kilo";

    if (line.matchedProductId) {
      // Existing product - update price and stock
      const product = await tx.product.findFirst({
        where: { id: line.matchedProductId, tenantId },
      });

      if (!product) {
        this.logger.warn(
          `Producto ${line.matchedProductId} no encontrado, omitiendo línea`,
        );
        return;
      }

      // Producto sin proveedor: hereda el del albarán. Solo se rellena
      // cuando está vacío — nunca se pisa un proveedor ya asignado.
      if (!product.supplierId && albaran.supplierId) {
        await tx.product.update({
          where: { id: product.id },
          data: { supplierId: albaran.supplierId },
        });
        this.logger.log(
          `Proveedor ${albaran.supplierId} asignado a producto sin proveedor: ${product.name}`,
        );
      }

      // Se lee antes de actualizar la oferta: su precio anterior dice si
      // «unidad» era un formato entero o una unidad suelta.
      const stockProduct = await withSupplierFormat(
        tx,
        product,
        albaran.supplierId,
        tenantId,
      );

      const currentPrice = Number(product.purchasePrice);
      const lineUnitPrice = lineCost(product.discountPercentage);

      const offerLinePrice = lineFormatPrice(
        product,
        stockProduct,
        albaran.createdAt,
        line,
        lineUnitPrice,
      );

      // Regalo (dto. 100 %), abono o envase devuelto: importe ≤ 0. No es un
      // precio de compra: el stock entra igual, pero oferta, coste del
      // artículo, histórico y pactos conservan el último precio real (mismo
      // criterio que la corrección con lápiz en confirmado).
      const isPurchasePrice = offerLinePrice > 0;
      const alertPercentage =
        await this.costingConfigService.getPriceChangeAlertPercentage(
          tenantId,
          tx,
        );

      if (!isPurchasePrice) {
        this.logger.log(
          `${product.name}: línea a ${offerLinePrice} € (regalo/abono), no toca precio ni oferta`,
        );
      } else if (albaran.supplierId) {
        // Upsert de la oferta de ESTE proveedor: toda compra confirmada
        // lo marca preferente (regla de negocio — el último proveedor al
        // que se le compró rige el coste/escandallos), pisando cualquier
        // estrella manual anterior. Se llama siempre, no solo cuando
        // cambia el precio plano, para que un proveedor distinto al
        // preferente actual tome la estrella aunque el precio coincida.
        const offer = await this.productSupplierOffersService.upsertOffer(
          product.id,
          albaran.supplierId,
          tenantId,
          { purchasePrice: offerLinePrice, netPrice: offerLinePrice },
          tx,
          albaran.id,
          true,
        );

        if (product.tracksInventory === false) {
          const change = detectChargeChange(
            offerLinePrice,
            await previousChargeAmounts(tx, {
              tenantId,
              productId: product.id,
              supplierId: albaran.supplierId,
              albaranId: albaran.id,
            }),
            alertPercentage,
          );
          if (change) {
            await this.notificationsService.notifyPriceChange(
              tenantId,
              product.name,
              change.previousAmount,
              offerLinePrice,
              change.percentageChange,
              product.id,
              albaran.supplier?.name,
            );
          }
        } else if (offerLinePrice !== currentPrice) {
          const percentageChange =
            currentPrice > 0
              ? Math.abs(((offerLinePrice - currentPrice) / currentPrice) * 100)
              : 100;
          if (percentageChange > alertPercentage) {
            await this.notifyPriceChange(
              tenantId,
              product.name,
              currentPrice,
              offerLinePrice,
              percentageChange,
              product.id,
            );
          }
        }
      } else if (offerLinePrice !== currentPrice) {
        // Fallback legacy: albarán sin proveedor asignado, no se puede
        // crear una oferta (supplierId es obligatorio en el modelo).
        const percentageChange =
          currentPrice > 0
            ? Math.abs(((offerLinePrice - currentPrice) / currentPrice) * 100)
            : 100;

        await tx.product.update({
          where: { id: product.id },
          data: {
            previousPurchasePrice: currentPrice,
            purchasePrice: offerLinePrice,
            netPrice: offerLinePrice,
          },
        });

        await tx.productPriceHistory.create({
          data: {
            tenantId,
            productId: product.id,
            supplierId: null,
            albaranId: albaran.id,
            previousPrice: currentPrice,
            newPrice: offerLinePrice,
            // Esta rama no toca unitSize (solo purchasePrice/netPrice), así
            // que antes/después es el mismo — se snapshotea igual para que
            // el frontend pueda calcular €/kg normalizado con datos completos.
            previousUnitSize: product.unitSize,
            newUnitSize: product.unitSize,
          },
        });

        if (percentageChange > alertPercentage) {
          await this.notifyPriceChange(
            tenantId,
            product.name,
            currentPrice,
            offerLinePrice,
            percentageChange,
            product.id,
          );
        }
      }

      // Control de precios pactados (módulo Compras): se evalúa en TODA
      // entrega con proveedor, no solo cuando cambia el precio plano del
      // producto — un pacto se compara contra cada recepción, incluso si
      // el precio coincide con el vigente (que puede venir de la oferta
      // preferente de OTRO proveedor). No-op si no hay oferta o pacto.
      // Los cargos sin stock quedan fuera: su pactado es solo la copia del
      // primer importe y el aviso de arriba ya los compara por proveedor.
      if (
        albaran.supplierId &&
        isPurchasePrice &&
        product.tracksInventory !== false
      ) {
        const offerForDeviation = await tx.productSupplierOffer.findFirst({
          where: { productId: product.id, supplierId: albaran.supplierId },
        });
        if (offerForDeviation) {
          await this.priceAgreementService.evaluateAndRecord(
            tenantId,
            offerForDeviation.id,
            offerLinePrice,
            {
              albaranId: albaran.id,
              productName: product.name,
              supplierName: albaran.supplier?.name ?? "Proveedor",
              albaranLabel: albaran.internalNumber,
            },
            tx,
          );
        }
      }

      // Producto sin stock (cargo de servicio: portes, logística...): la
      // línea sí cuenta en el total del albarán y en precio/oferta
      // (arriba), pero no genera lote ni movimiento/registro de stock —
      // no es inventario físico.
      if (!product.tracksInventory) {
        this.logger.log(
          `${product.name}: sin stock (tracksInventory=false), omitiendo Lot/StockMovement/Stock`,
        );
      } else {
        // Lote (si la línea trae número de lote)
        const lot = line.lot
          ? await this.lotService.createLotFromReception(tx, {
              tenantId,
              productId: product.id,
              albaranLineId: line.id,
              lotNumber: line.lot,
              quantity: lineQuantity,
              warehouseId,
              supplierId: albaran.supplierId,
            })
          : null;

        if (lot) {
          await tx.product.update({
            where: { id: product.id },
            data: { lot: line.lot },
          });
        }

        // Movimiento y stock en la unidad de referencia del artículo, con el
        // formato del proveedor que entrega.
        // El coste (neto si se aplica el descuento) dice si una «ud» es la
        // caja o la unidad suelta, igual que para el precio.
        const entry = stockEntry(
          stockProduct,
          lineQuantity,
          lineUnit,
          lineUnitPrice,
          line.unitBasis,
        );
        await syncLineStock(
          tx,
          tenantId,
          albaran,
          line,
          { productId: product.id, warehouseId, ...entry },
          { lotId: lot?.id },
        );

        this.logger.log(
          `Stock actualizado: ${product.name} ${entry.quantity} ${entry.movement.unit} (${lineQuantity} ${lineUnit})`,
        );
      }
    } else {
      // NUEVO product - create product, update line, and add stock.
      // Con neto 0 o negativo no hay precio pagado: nace con el unitario.
      const netCost = lineCost();
      const lineUnitPrice = netCost > 0 ? netCost : Number(line.unitPrice);
      const newProduct = await tx.product.create({
        data: {
          tenantId,
          name: normalizeProductNameCase(line.description),
          description: `Creado desde albarán ${albaran.internalNumber}`,
          purchaseFormat: lineUnit,
          referenceUnit: normalizeUnit(lineUnit),
          unitsPerFormat: 1,
          referenceUnitSize: 1,
          unitSize: 1,
          purchasePrice: lineUnitPrice,
          netPrice: lineUnitPrice,
          // El IVA de la línea del albarán (sin él, el default 10 %).
          iva: Number(line.vatPercent ?? 10),
          supplierId: albaran.supplierId,
          wastePercentage: 0,
          yieldFactor: 1.0,
          allergens: [],
          lot: line.lot || null,
        },
      });

      // Update line with new product
      await tx.albaranLine.update({
        where: { id: line.id },
        data: {
          matchedProductId: newProduct.id,
          matchStatus: LineMatchStatus.MATCH_ALTO,
        },
      });

      // Lote (si la línea trae número de lote)
      const newProductLot = line.lot
        ? await this.lotService.createLotFromReception(tx, {
            tenantId,
            productId: newProduct.id,
            albaranLineId: line.id,
            lotNumber: line.lot,
            quantity: lineQuantity,
            warehouseId,
            supplierId: albaran.supplierId,
          })
        : null;

      // Create stock movement
      await tx.stockMovement.create({
        data: {
          productId: newProduct.id,
          warehouseId,
          lotId: newProductLot?.id,
          type: "ENTRANCE",
          quantity: lineQuantity,
          unit: normalizeUnit(lineUnit),
          reason: `Entrada desde albarán ${albaran.internalNumber} (${albaran.id})`,
        },
      });

      // Create stock record
      await tx.stock.create({
        data: {
          tenantId,
          productId: newProduct.id,
          warehouseId,
          quantity: lineQuantity,
        },
      });

      // Oferta preferente inicial del producto recién creado. Sin este
      // bloque, el artículo nacía con Product.supplierId plano pero SIN
      // ninguna fila en ProductSupplierOffer; la pestaña "Proveedor y
      // Stock" del modal de edición (y el módulo Compras) leen offers, no
      // el campo plano, así que aparecía "sin proveedor" al editarlo
      // pese a que el listado sí lo mostraba. Patrón idéntico al del
      // producto existente (bloque if line.matchedProductId más arriba).
      if (albaran.supplierId) {
        await this.productSupplierOffersService.upsertOffer(
          newProduct.id,
          albaran.supplierId,
          tenantId,
          { purchasePrice: lineUnitPrice, netPrice: lineUnitPrice },
          tx,
          albaran.id,
          true,
        );
      }

      this.logger.log(
        `Producto creado: ${newProduct.name} con stock ${lineQuantity} ${lineUnit}`,
      );
    }
  }

  /**
   * Generate and save OCR layout hints for a supplier based on confirmed albaran lines.
   * Merges with existing hints (increments observationCount, updates exampleLines).
   */
  private async generateSupplierHints(
    tx: any,
    albaran: any,
    confirmedLines: any[],
    tenantId: string,
  ): Promise<void> {
    try {
      const supplier = await tx.supplier.findFirst({
        where: { id: albaran.supplierId, tenantId },
      });
      if (!supplier) {
        return;
      }

      // Build column order from confirmed lines
      const hasArticleNumber = confirmedLines.some((l: any) => l.articleNumber);
      const columnOrder: string[] = [];
      if (hasArticleNumber) {
        columnOrder.push("codigo");
      }
      columnOrder.push("descripcion", "cantidad", "unidad", "precio", "total");

      // Collect typical units
      const units = [
        ...new Set(confirmedLines.map((l: any) => l.unit || "und")),
      ];

      // Most frequent VAT
      const vatCounts: Record<number, number> = {};
      confirmedLines.forEach((l: any) => {
        const vat = Number(l.vatPercent) || 10;
        vatCounts[vat] = (vatCounts[vat] || 0) + 1;
      });
      const typicalVat = Object.entries(vatCounts).sort(
        (a, b) => b[1] - a[1],
      )[0];

      // Build example lines from confirmed data
      const exampleLines = confirmedLines.slice(0, 3).map((l: any) => ({
        raw: l.description, // Best available raw text
        parsed: {
          name: l.description,
          qty: Number(l.quantity),
          unit: l.unit || "und",
          price: Number(l.unitPrice),
        },
      }));

      // Merge with existing hints
      const existingHints = (supplier.ocrLayoutHints as any) || {};
      const newHints = {
        supplierName: supplier.name,
        columnOrder,
        typicalUnits: units,
        vatPercent: Number(typicalVat?.[0] || 10),
        exampleLines,
        observationCount: (existingHints.observationCount || 0) + 1,
        lastUpdated: new Date().toISOString(),
        // Preserve existing fields if not overwritten
        ...(existingHints.tableMarker
          ? { tableMarker: existingHints.tableMarker }
          : {}),
        ...(existingHints.priceDecimalSeparator
          ? { priceDecimalSeparator: existingHints.priceDecimalSeparator }
          : {}),
      };

      await tx.supplier.update({
        where: { id: supplier.id },
        data: { ocrLayoutHints: newHints },
      });

      this.logger.log(
        `Hints actualizados para proveedor ${supplier.name} (obs: ${newHints.observationCount})`,
      );
    } catch (err) {
      // Non-critical — don't fail the stock processing
      this.logger.warn(`Error generando hints de proveedor: ${err.message}`);
    }
  }

  private async notifyPriceChange(
    tenantId: string,
    productName: string,
    oldPrice: number,
    newPrice: number,
    percentageChange: number,
    productId?: string,
  ): Promise<void> {
    await this.notificationsService.notifyPriceChange(
      tenantId,
      productName,
      oldPrice,
      newPrice,
      percentageChange,
      productId,
    );
  }
}
