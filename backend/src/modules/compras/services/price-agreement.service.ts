import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, ProductSupplierOffer } from "@prisma/client";
import { PrismaService } from "../../../common/services/prisma.service";
import { NotificationsService } from "../../core/notifications.service";
import {
  PriceDeviationsQueryDto,
  UpdatePriceDeviationDto,
} from "../dto/price-deviation.dto";

type PrismaClientOrTx = PrismaService | Prisma.TransactionClient;

const TOLERANCE_CONFIG_KEY = "compras.price_tolerance_percent";
const DEFAULT_TOLERANCE_PERCENT = 0;

/**
 * Repartir el neto de una línea entre sus unidades deja fracciones de céntimo
 * (459,22 / 8 = 57,4025) que no son una subida. El límite relativo mantiene el
 * aviso en artículos de pocos céntimos, donde esa diferencia sí importa.
 */
const ROUNDING_MAX_DIFFERENCE = 0.01;
const ROUNDING_MAX_RATIO = 0.01;
// Un céntimo justo (2,65 − 2,64) puede quedar por debajo de 0,01 al restar.
const FLOAT_EPSILON = 1e-9;

export interface PriceDeviationResult {
  deviationPercent: number;
}

const DEVIATION_INCLUDE = {
  offer: {
    select: {
      id: true,
      agreedPrice: true,
      referenceUnit: true,
      product: { select: { id: true, name: true } },
      supplier: { select: { id: true, name: true } },
    },
  },
  albaran: {
    select: { id: true, internalNumber: true, albaranNumber: true },
  },
  purchaseOrder: { select: { id: true, orderNumber: true } },
};

/**
 * Precio pactado por oferta y desviaciones frente a lo realmente recibido
 * (albarán o, en el futuro, catálogo importado). Es aditivo: una oferta sin
 * `agreedPrice` no genera nunca una desviación (comportamiento actual
 * intacto, incluido el aviso genérico de albaran-stock.service.ts).
 */
/** «l», «kg», «ud» para escribir un precio por unidad de referencia. */
function referenceUnitShort(unit: string | null | undefined): string {
  const u = (unit ?? "").trim().toLowerCase();
  if (["l", "litro", "litros"].includes(u)) {
    return "l";
  }
  if (["kg", "kilo", "kilos", "kilogramo", "kilogramos"].includes(u)) {
    return "kg";
  }
  if (["ud", "und", "unidad", "unidades"].includes(u) || u === "") {
    return "ud";
  }
  return u;
}

@Injectable()
export class PriceAgreementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async getTolerance(
    tenantId: string,
    client: PrismaClientOrTx = this.prisma,
  ): Promise<number> {
    const row = await client.configuration.findUnique({
      where: { tenantId_key: { tenantId, key: TOLERANCE_CONFIG_KEY } },
    });
    return row ? Number(row.value) : DEFAULT_TOLERANCE_PERCENT;
  }

  async setTolerance(tenantId: string, percent: number, userId: string) {
    await this.prisma.configuration.upsert({
      where: { tenantId_key: { tenantId, key: TOLERANCE_CONFIG_KEY } },
      create: {
        tenantId,
        key: TOLERANCE_CONFIG_KEY,
        value: String(percent),
        category: "COMPRAS",
        updatedBy: userId,
      },
      update: { value: String(percent), updatedBy: userId },
    });
    return { tolerancePercent: percent };
  }

  /**
   * Pura y testeable: decide si `receivedPrice` constituye una desviación
   * frente a `offer.agreedPrice` dada una tolerancia %, evaluada en `now`.
   * null → sin pacto, pacto caducado, dentro de tolerancia o diferencia de
   * redondeo (no hay nada que registrar).
   */
  static detectDeviation(
    offer: Pick<ProductSupplierOffer, "agreedPrice" | "agreedUntil">,
    receivedPrice: number,
    tolerancePercent: number,
    now: Date = new Date(),
  ): PriceDeviationResult | null {
    // Un pactado de 0 no es un pacto: lo deja así una oferta creada sin
    // precio (el pactado hereda el de compra). Evaluarlo dividiría por 0 y
    // el Infinity resultante tumba la confirmación del albarán entero.
    if (
      offer.agreedPrice === null ||
      offer.agreedPrice === undefined ||
      offer.agreedPrice <= 0
    ) {
      return null;
    }
    if (offer.agreedUntil && offer.agreedUntil < now) {
      return null;
    }

    const threshold = offer.agreedPrice * (1 + tolerancePercent / 100);
    if (receivedPrice <= threshold) {
      return null;
    }

    const difference = receivedPrice - offer.agreedPrice;
    if (
      difference < ROUNDING_MAX_DIFFERENCE - FLOAT_EPSILON &&
      difference / offer.agreedPrice < ROUNDING_MAX_RATIO
    ) {
      return null;
    }

    return { deviationPercent: (difference / offer.agreedPrice) * 100 };
  }

  /**
   * Evalúa la oferta tras recibir un precio real y, si hay desviación,
   * registra `PriceDeviation` + notificación instantánea. No-op silencioso
   * si no hay pacto — nunca lanza ni interrumpe el flujo de confirmación.
   * Acepta `tx` opcional para participar en la transacción de quien llama
   * (ej. confirmación de albarán): sin ella, una oferta recién creada/
   * actualizada en la misma transacción podría no ser visible todavía.
   */
  async evaluateAndRecord(
    tenantId: string,
    offerId: string,
    receivedFormatPrice: number,
    context: {
      albaranId?: string;
      purchaseOrderId?: string;
      productName: string;
      supplierName: string;
      albaranLabel?: string;
    },
    tx?: PrismaClientOrTx,
  ): Promise<void> {
    const client = tx ?? this.prisma;

    const offer = await client.productSupplierOffer.findFirst({
      where: { id: offerId, tenantId },
      select: {
        agreedPrice: true,
        agreedUntil: true,
        productId: true,
        unitSize: true,
        referenceUnit: true,
      },
    });
    if (!offer) {
      return;
    }
    // Lo recibido llega por formato (precio de la caja); el pacto va por
    // unidad de referencia (€/l, €/kg, €/ud).
    const receivedPrice =
      Math.round(
        (receivedFormatPrice / (Number(offer.unitSize) || 1)) * 10000,
      ) / 10000;

    const tolerance = await this.getTolerance(tenantId, client);
    const deviation = PriceAgreementService.detectDeviation(
      offer,
      receivedPrice,
      tolerance,
    );
    if (!deviation) {
      return;
    }

    await client.priceDeviation.create({
      data: {
        tenantId,
        offerId,
        albaranId: context.albaranId,
        purchaseOrderId: context.purchaseOrderId,
        agreedPrice: offer.agreedPrice!,
        receivedPrice,
        deviationPercent: deviation.deviationPercent,
      },
    });

    const perUnit = `€/${referenceUnitShort(offer.referenceUnit)}`;
    const origin = context.albaranLabel
      ? ` · Albarán ${context.albaranLabel}`
      : "";
    await this.notificationsService.createNotification(tenantId, {
      type: "PRICE_AGREEMENT_DEVIATION",
      severity: "WARNING",
      title: `Desviación de precio pactado: ${context.productName}`,
      message:
        `${context.supplierName}: pactado ${offer.agreedPrice!.toFixed(2)}${perUnit} / ` +
        `recibido ${receivedPrice.toFixed(2)}${perUnit} (+${deviation.deviationPercent.toFixed(1)}%)${origin}`,
      entityType: "PRODUCT",
      entityId: offer.productId,
    });
  }

  async findAll(tenantId: string, query: PriceDeviationsQueryDto) {
    return this.prisma.priceDeviation.findMany({
      where: {
        tenantId,
        ...(query.status ? { status: query.status } : {}),
        ...(query.supplierId
          ? { offer: { supplierId: query.supplierId } }
          : {}),
        ...(query.dateFrom || query.dateTo
          ? {
              createdAt: {
                ...(query.dateFrom ? { gte: new Date(query.dateFrom) } : {}),
                ...(query.dateTo ? { lte: new Date(query.dateTo) } : {}),
              },
            }
          : {}),
      },
      include: DEVIATION_INCLUDE,
      orderBy: { createdAt: "desc" },
    });
  }

  async updateStatus(
    tenantId: string,
    id: string,
    dto: UpdatePriceDeviationDto,
  ) {
    // Verifica pertenencia al tenant antes de escribir (soft-delete filtra
    // deletedAt automáticamente en findFirst)
    const existing = await this.prisma.priceDeviation.findFirst({
      where: { id, tenantId },
    });
    if (!existing) {
      throw new NotFoundException("Desviación no encontrada");
    }

    return this.prisma.priceDeviation.update({
      where: { id },
      data: { status: dto.status, note: dto.note },
      include: DEVIATION_INCLUDE,
    });
  }
}
