import { BadRequestException, Injectable } from "@nestjs/common";
import { PrismaService } from "../../../common/services/prisma.service";
import { roundAgreed } from "../../../common/utils/agreed-price.util";
import { AgreedPriceDecisionDto } from "../dto/agreed-price-review.dto";

/** Por debajo de medio punto es redondeo del reparto de la línea. */
const MIN_DIFFERENCE = 0.005;
/** A partir de aquí suele haber un formato mal puesto, no un cambio de precio. */
const LARGE_DIFFERENCE = 0.2;

export type AgreedPriceGroup = "DOWN" | "UP" | "LARGE";

const differs = (a: number, b: number) => Math.abs(a / b - 1) > MIN_DIFFERENCE;

/** Grupo en el que se repasa la oferta; null si no hay nada que decidir. */
export function agreedPriceGroup(
  agreedPrice: number | null,
  currentPrice: number,
  keptAtPrice: number | null,
): AgreedPriceGroup | null {
  if (!agreedPrice || agreedPrice <= 0 || !(currentPrice > 0)) {
    return null;
  }
  if (!differs(currentPrice, agreedPrice)) {
    return null;
  }
  if (keptAtPrice && !differs(currentPrice, keptAtPrice)) {
    return null;
  }
  const change = currentPrice / agreedPrice - 1;
  if (Math.abs(change) > LARGE_DIFFERENCE) {
    return "LARGE";
  }
  return change > 0 ? "UP" : "DOWN";
}

/** Repaso de los pactados que ya no coinciden con el último precio pagado. */
@Injectable()
export class AgreedPriceReviewService {
  constructor(private readonly prisma: PrismaService) {}

  async list(tenantId: string) {
    const offers = await this.prisma.productSupplierOffer.findMany({
      where: {
        tenantId,
        deletedAt: null,
        agreedPrice: { gt: 0 },
        purchasePrice: { gt: 0 },
        product: { deletedAt: null },
        OR: [{ agreedUntil: null }, { agreedUntil: { gte: new Date() } }],
      },
      select: {
        id: true,
        agreedPrice: true,
        agreedKeptAtPrice: true,
        purchasePrice: true,
        unitSize: true,
        product: { select: { id: true, name: true, referenceUnit: true } },
        supplier: { select: { id: true, name: true } },
      },
    });
    return offers
      .map((offer) => {
        const currentPrice = this.currentPrice(offer);
        return {
          offerId: offer.id,
          product: offer.product,
          supplier: offer.supplier,
          agreedPrice: offer.agreedPrice!,
          currentPrice,
          changePercent: (currentPrice / offer.agreedPrice! - 1) * 100,
          group: agreedPriceGroup(
            offer.agreedPrice,
            currentPrice,
            offer.agreedKeptAtPrice,
          ),
        };
      })
      .filter((row) => row.group !== null)
      .sort(
        (a, b) =>
          Math.abs(Math.log(b.currentPrice / b.agreedPrice)) -
          Math.abs(Math.log(a.currentPrice / a.agreedPrice)),
      );
  }

  /** Aplica las decisiones y devuelve lo que había, para poder deshacer. */
  async review(tenantId: string, decisions: AgreedPriceDecisionDto[]) {
    const ids = [...new Set(decisions.map((d) => d.offerId))];
    if (ids.length !== decisions.length) {
      throw new BadRequestException("Hay artículos repetidos");
    }
    return this.prisma.$transaction(async (tx) => {
      const offers = await tx.productSupplierOffer.findMany({
        where: { tenantId, id: { in: ids }, deletedAt: null },
      });
      if (offers.length !== ids.length) {
        throw new BadRequestException(
          "Algún precio ya no existe. Recarga la lista y vuelve a intentarlo.",
        );
      }
      const byId = new Map(offers.map((o) => [o.id, o]));
      const previous: {
        offerId: string;
        agreedPrice: number | null;
        agreedKeptAtPrice: number | null;
      }[] = [];
      for (const decision of decisions) {
        const offer = byId.get(decision.offerId)!;
        previous.push({
          offerId: offer.id,
          agreedPrice: offer.agreedPrice,
          agreedKeptAtPrice: offer.agreedKeptAtPrice,
        });
        await tx.productSupplierOffer.update({
          where: { id: offer.id },
          data: this.fieldsFor(decision, this.currentPrice(offer)),
        });
      }
      return { updated: previous.length, previous };
    });
  }

  private fieldsFor(decision: AgreedPriceDecisionDto, currentPrice: number) {
    switch (decision.action) {
      case "KEEP":
        return { agreedKeptAtPrice: currentPrice };
      case "SET":
        return {
          agreedPrice: decision.agreedPrice,
          agreedKeptAtPrice: currentPrice,
          agreedAt: new Date(),
        };
      case "RESTORE":
        return {
          agreedPrice: decision.agreedPrice,
          agreedKeptAtPrice: decision.agreedKeptAtPrice ?? null,
          agreedAt: new Date(),
        };
      default:
        return {
          agreedPrice: currentPrice,
          agreedKeptAtPrice: null,
          agreedAt: new Date(),
        };
    }
  }

  private currentPrice(offer: { purchasePrice: number; unitSize: number }) {
    return roundAgreed(offer.purchasePrice / (offer.unitSize || 1));
  }
}
