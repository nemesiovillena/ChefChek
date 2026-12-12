import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../common/services/prisma.service";

/**
 * Por encima de esta diferencia no se recomienda: casi siempre es un formato
 * mal puesto (un bote de 2 kg guardado como 1 kg), no una oferta.
 */
const MAX_CREDIBLE_DISCOUNT = 0.4;
/** Diferencias de menos de un céntimo por unidad de referencia no se avisan. */
const MIN_SAVING = 0.01;

export interface CheaperSupplierRow {
  productId: string;
  supplierId: string;
  supplierName: string;
  referenceUnit: string;
  /** Precio de este proveedor y del otro, por unidad de referencia. */
  ownPrice: number;
  otherPrice: number;
  /** CHEAPER: recomendable. CHECK_FORMAT: diferencia demasiado grande. */
  kind: "CHEAPER" | "CHECK_FORMAT";
  /** Última compra confirmada al otro proveedor; null si solo hay tarifa. */
  lastPurchaseAt: Date | null;
}

const referencePrice = (o: { purchasePrice: number; unitSize: number }) =>
  o.purchasePrice / (o.unitSize > 0 ? o.unitSize : 1);

@Injectable()
export class CheaperSupplierService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Artículos que vende `supplierId` y que otro proveedor tiene más baratos,
   * comparados por unidad de referencia. `limitTo`: solo esos otros
   * proveedores (quien pide con sus listas no puede comprar a los demás).
   */
  async findCheaper(
    tenantId: string,
    supplierId: string,
    limitTo?: string[],
  ): Promise<CheaperSupplierRow[]> {
    const own = await this.prisma.productSupplierOffer.findMany({
      where: {
        tenantId,
        supplierId,
        deletedAt: null,
        purchasePrice: { gt: 0 },
        product: { deletedAt: null, isActive: true, tracksInventory: true },
      },
      select: {
        productId: true,
        purchasePrice: true,
        unitSize: true,
        product: { select: { referenceUnit: true } },
      },
    });
    if (own.length === 0) {
      return [];
    }

    const others = await this.prisma.productSupplierOffer.findMany({
      where: {
        tenantId,
        productId: { in: own.map((o) => o.productId) },
        supplierId: { not: supplierId, ...(limitTo ? { in: limitTo } : {}) },
        deletedAt: null,
        purchasePrice: { gt: 0 },
        supplier: { deletedAt: null, isActive: true },
      },
      select: {
        productId: true,
        supplierId: true,
        purchasePrice: true,
        unitSize: true,
        supplier: { select: { name: true } },
      },
    });

    const rows: CheaperSupplierRow[] = [];
    for (const mine of own) {
      const ownPrice = referencePrice(mine);
      const cheaper = others
        .filter((o) => o.productId === mine.productId)
        .map((o) => ({ offer: o, price: referencePrice(o) }))
        .filter(({ price }) => ownPrice - price >= MIN_SAVING)
        .sort((a, b) => a.price - b.price);
      // Un precio creíble gana a uno dudoso aunque el dudoso sea más bajo.
      const credible = cheaper.find(
        ({ price }) => price >= ownPrice * (1 - MAX_CREDIBLE_DISCOUNT),
      );
      const best = credible ?? cheaper[0];
      if (!best) {
        continue;
      }
      rows.push({
        productId: mine.productId,
        supplierId: best.offer.supplierId,
        supplierName: best.offer.supplier.name,
        referenceUnit: mine.product.referenceUnit,
        ownPrice,
        otherPrice: best.price,
        kind: credible ? "CHEAPER" : "CHECK_FORMAT",
        lastPurchaseAt: null,
      });
    }
    return this.withLastPurchase(tenantId, rows);
  }

  private async withLastPurchase(
    tenantId: string,
    rows: CheaperSupplierRow[],
  ): Promise<CheaperSupplierRow[]> {
    if (rows.length === 0) {
      return rows;
    }
    const lines = await this.prisma.albaranLine.findMany({
      where: {
        matchedProductId: { in: rows.map((r) => r.productId) },
        quantity: { gt: 0 },
        unitPrice: { gt: 0 },
        albaran: {
          tenantId,
          status: "CONFIRMADO",
          supplierId: { in: rows.map((r) => r.supplierId) },
        },
      },
      select: {
        matchedProductId: true,
        albaran: { select: { supplierId: true, date: true } },
      },
      orderBy: { albaran: { date: "desc" } },
    });
    return rows.map((row) => ({
      ...row,
      lastPurchaseAt:
        lines.find(
          (l) =>
            l.matchedProductId === row.productId &&
            l.albaran.supplierId === row.supplierId,
        )?.albaran.date ?? null,
    }));
  }
}
