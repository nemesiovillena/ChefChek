import { Injectable, Logger } from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { PrismaService } from "../../../common/services/prisma.service";
import {
  DOUBTFUL_OFFER_FORMAT_ALERT_TYPE,
  NotificationsService,
} from "../../core/notifications.service";
import {
  MAX_CREDIBLE_DISCOUNT,
  offerReferencePrice,
} from "../utils/offer-reference-price";

const euro = (value: number) =>
  `${value.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

interface Doubt {
  tenantId: string;
  productId: string;
  productName: string;
  prices: string;
}

/**
 * Avisa a gerencia de los artículos cuyos proveedores difieren tanto en el
 * precio por unidad de referencia que alguno tendrá el formato mal puesto.
 *
 * Un aviso por artículo: leerlo sin cambiar nada significa que la diferencia
 * es real y no se repite. Al corregir el formato el aviso se da por resuelto,
 * y solo entonces puede volver a salir uno para ese artículo.
 */
@Injectable()
export class DoubtfulOfferFormatAlertService {
  private readonly logger = new Logger(DoubtfulOfferFormatAlertService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  @Cron("0 9 * * *", { timeZone: "Europe/Madrid" })
  async checkOfferFormats(): Promise<void> {
    const doubts = await this.findDoubts();
    const open = await this.prisma.alert.findMany({
      where: { type: DOUBTFUL_OFFER_FORMAT_ALERT_TYPE, isResolved: false },
      select: { id: true, entityId: true, isRead: true },
    });

    const doubtful = new Set(doubts.map((d) => d.productId));
    const fixed = open.filter((a) => !doubtful.has(a.entityId ?? ""));
    const now = new Date();
    if (fixed.length > 0) {
      await this.prisma.alert.updateMany({
        where: { id: { in: fixed.map((a) => a.id) } },
        data: { isResolved: true, resolvedAt: now, resolvedBy: "system" },
      });
      await this.prisma.alert.updateMany({
        where: {
          id: { in: fixed.filter((a) => !a.isRead).map((a) => a.id) },
        },
        data: { isRead: true, readAt: now },
      });
    }

    const alreadyAlerted = new Set(open.map((a) => a.entityId));
    for (const doubt of doubts) {
      if (alreadyAlerted.has(doubt.productId)) {
        continue;
      }
      try {
        await this.notificationsService.createNotification(doubt.tenantId, {
          type: DOUBTFUL_OFFER_FORMAT_ALERT_TYPE,
          severity: "WARNING",
          // «Pide tu atención» agrupa por este título y enseña lo que va
          // tras los dos puntos.
          title: `Formato dudoso: ${doubt.productName}`,
          message: `${doubt.prices}. Ábrelo para revisar el formato de cada proveedor; si la diferencia es real, no hace falta hacer nada.`,
          entityType: "PRODUCT_OFFERS",
          entityId: doubt.productId,
        });
      } catch (error) {
        // Un artículo que falla no debe frenar los avisos del resto.
        this.logger.error(
          `Fallo avisando del formato dudoso de ${doubt.productId}: ${error instanceof Error ? error.message : error}`,
        );
      }
    }
  }

  private async findDoubts(): Promise<Doubt[]> {
    const offers = await this.prisma.productSupplierOffer.findMany({
      where: {
        deletedAt: null,
        purchasePrice: { gt: 0 },
        product: { deletedAt: null, isActive: true, tracksInventory: true },
        supplier: { deletedAt: null, isActive: true },
      },
      select: {
        tenantId: true,
        productId: true,
        purchasePrice: true,
        unitSize: true,
        product: { select: { name: true, referenceUnit: true } },
        supplier: { select: { name: true } },
      },
    });

    const byProduct = new Map<string, typeof offers>();
    for (const offer of offers) {
      const group = byProduct.get(offer.productId);
      if (group) {
        group.push(offer);
      } else {
        byProduct.set(offer.productId, [offer]);
      }
    }

    const doubts: Doubt[] = [];
    for (const [productId, group] of byProduct) {
      const sorted = group
        .map((offer) => ({ offer, price: offerReferencePrice(offer) }))
        .sort((a, b) => a.price - b.price);
      const cheapest = sorted[0].price;
      const dearest = sorted[sorted.length - 1].price;
      if (cheapest >= dearest * (1 - MAX_CREDIBLE_DISCOUNT)) {
        continue;
      }
      const { tenantId, product } = group[0];
      doubts.push({
        tenantId,
        productId,
        productName: product.name,
        prices: sorted
          .map(
            ({ offer, price }) =>
              `${offer.supplier.name} ${euro(price)}/${product.referenceUnit}`,
          )
          .join(", "),
      });
    }
    return doubts;
  }
}
