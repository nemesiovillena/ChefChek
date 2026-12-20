import { Injectable, Logger } from "@nestjs/common";
import { LineStatus, PurchaseOrderStatus } from "@prisma/client";
import { PrismaService } from "../../../common/services/prisma.service";
import { getUnitMeta } from "../../../common/utils/product-costing.util";
import {
  convertReceivedToOrderUnit,
  isBilledPerFormat,
  ReceptionConversionResult,
} from "../../../common/utils/reception-unit-conversion.util";
import {
  arrivedProductIds,
  isOrderLineCovered,
  LINE_HAS_PRODUCT,
} from "../utils/order-shortfall.util";
import { PurchaseOrderStatusService } from "./purchase-order-status.service";

const SUGGESTION_WINDOW_DAYS = 7;

/**
 * Concilia un albarán con el pedido de compra que recibe (si está vinculado):
 * vuelca cantidad/precio recibido a las líneas del pedido y transiciona su
 * estado a RECIBIDO/RECIBIDO_PARCIAL. Se invoca tras asentar el stock del
 * albarán (albaran-status.service.ts), nunca antes — y es un no-op total si
 * el albarán no tiene purchaseOrderId (flujo de albarán sin pedido intacto).
 */
/** Evento que marca un albarán ya sumado a su pedido. */
const RECONCILED_EVENT = "ALBARAN_RECONCILED";

@Injectable()
export class OrderReconciliationService {
  private readonly logger = new Logger(OrderReconciliationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly statusService: PurchaseOrderStatusService,
  ) {}

  /** Pedidos ENVIADOS/RECIBIDO_PARCIAL del proveedor, recientes, para sugerir vínculo. */
  async suggestOrders(
    tenantId: string,
    supplierId: string,
    referenceDate?: Date,
  ) {
    const ref = referenceDate ?? new Date();
    const from = new Date(ref);
    from.setDate(from.getDate() - SUGGESTION_WINDOW_DAYS);
    const to = new Date(ref);
    to.setDate(to.getDate() + SUGGESTION_WINDOW_DAYS);

    return this.prisma.purchaseOrder.findMany({
      where: {
        tenantId,
        supplierId,
        status: {
          in: [
            PurchaseOrderStatus.ENVIADO,
            PurchaseOrderStatus.RECIBIDO_PARCIAL,
          ],
        },
        sentAt: { gte: from, lte: to },
      },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        sentAt: true,
        expectedTotal: true,
      },
      orderBy: { sentAt: "desc" },
    });
  }

  /**
   * «Mercancía recibida» en el albarán: el pedido vinculado pasa a RECIBIDO
   * en ese momento, sin esperar a que oficina confirme. No toca cantidades ni
   * precios: eso lo hace `reconcileFromAlbaran` al confirmar (suma cantidades,
   * así que no puede ejecutarse dos veces). Avisa en el acto de los artículos
   * del pedido que no vienen en el albarán; las cantidades cortas se avisan
   * al confirmar. No-op si el pedido ya no admite recepción.
   */
  async markReceivedOnArrival(
    tenantId: string,
    orderId: string,
    albaranLabel: string,
    albaranId?: string,
  ) {
    const order = await this.prisma.purchaseOrder.findFirst({
      where: { id: orderId, tenantId },
      select: { id: true, status: true },
    });
    if (
      !order ||
      (order.status !== PurchaseOrderStatus.ENVIADO &&
        order.status !== PurchaseOrderStatus.RECIBIDO_PARCIAL)
    ) {
      return;
    }
    await this.statusService.transition(
      tenantId,
      order.id,
      PurchaseOrderStatus.RECIBIDO,
      undefined, // transición del sistema, no de un usuario
      `Mercancía recibida (albarán ${albaranLabel})`,
    );
    if (albaranId) {
      await this.notifyMissingOnArrival(tenantId, order.id, albaranId);
    }
  }

  /**
   * Artículos del pedido que no vienen en el albarán recibido (ni llegaron
   * antes): se comparan por artículo vinculado, ignorando líneas rechazadas.
   */
  private async notifyMissingOnArrival(
    tenantId: string,
    orderId: string,
    albaranId: string,
  ) {
    const [albaranLines, orderLines] = await Promise.all([
      this.prisma.albaranLine.findMany({
        where: {
          albaranId,
          ...LINE_HAS_PRODUCT,
          lineStatus: { not: LineStatus.RECHAZADO },
        },
        select: { matchedProductId: true, suggestedProductId: true },
      }),
      this.prisma.purchaseOrderLine.findMany({
        where: { orderId },
        orderBy: { sortOrder: "asc" },
        select: {
          productId: true,
          quantity: true,
          unit: true,
          receivedQuantity: true,
          receivedSourceUnit: true,
          product: { select: { name: true, referenceUnit: true } },
        },
      }),
    ]);
    const arrived = arrivedProductIds(albaranLines);
    const missing = orderLines
      .filter((l) => !arrived.has(l.productId) && !isOrderLineCovered(l))
      .map((l) => ({
        name: l.product.name,
        quantity: l.quantity,
        unit: l.unit,
        received: l.receivedQuantity,
      }));
    if (missing.length === 0) {
      return;
    }
    await this.statusService.notifyPartialReception(
      tenantId,
      orderId,
      missing,
      "No ha llegado todo el pedido",
    );
  }

  /**
   * Deshace `markReceivedOnArrival` cuando el albarán que marcó el pedido se
   * borra o se desvincula antes de confirmarse: sin esto el pedido quedaba
   * RECIBIDO sin albarán y ya no se podía subir el bueno desde el pedido.
   * Solo si no hubo recepción real (ninguna cantidad recibida) ni queda otro
   * albarán vinculado.
   */
  async reopenIfReceivedOnlyOnArrival(tenantId: string, orderId: string) {
    const order = await this.prisma.purchaseOrder.findFirst({
      where: { id: orderId, tenantId, status: PurchaseOrderStatus.RECIBIDO },
      select: { id: true },
    });
    if (!order) {
      return;
    }
    const [linkedAlbaranes, receivedLine] = await Promise.all([
      this.prisma.albaran.count({ where: { purchaseOrderId: orderId } }),
      this.prisma.purchaseOrderLine.findFirst({
        where: { orderId, receivedQuantity: { not: null } },
        select: { id: true },
      }),
    ]);
    if (linkedAlbaranes > 0 || receivedLine) {
      return;
    }
    await this.statusService.reopenAsSent(
      tenantId,
      orderId,
      "Albarán de la recepción borrado o desvinculado",
    );
  }

  /**
   * ¿Pasó el pedido a RECIBIDO por el sistema («Mercancía recibida» en el
   * albarán) y no por un usuario cerrándolo a mano?
   */
  private async wasReceivedBySystem(orderId: string): Promise<boolean> {
    const lastChange = await this.prisma.purchaseOrderEvent.findFirst({
      where: { orderId, type: "STATUS_CHANGED" },
      orderBy: { createdAt: "desc" },
      select: { userId: true, payload: true },
    });
    const to = (lastChange?.payload as { to?: string } | null)?.to;
    return to === PurchaseOrderStatus.RECIBIDO && !lastChange?.userId;
  }

  /**
   * Vuelca lo recibido en este albarán a las líneas del pedido vinculado y
   * recalcula el estado del pedido. No-op si el albarán no tiene
   * purchaseOrderId o si ninguna línea confirmada tiene contrapartida en el
   * pedido (producto no pedido originalmente).
   */
  async reconcileFromAlbaran(albaranId: string, tenantId: string) {
    const albaran = await this.prisma.albaran.findFirst({
      where: { id: albaranId, tenantId },
      include: { lines: true },
    });
    if (!albaran?.purchaseOrderId) {
      return;
    }

    const order = await this.prisma.purchaseOrder.findFirst({
      where: { id: albaran.purchaseOrderId, tenantId },
      include: { lines: true },
    });
    if (!order) {
      this.logger.warn(
        `Albarán ${albaranId}: pedido vinculado ${albaran.purchaseOrderId} no encontrado`,
      );
      return;
    }

    // Cada albarán suma lo recibido una sola vez. Si algo falla después de
    // sumar, la confirmación se deshace y el albarán vuelve a REVISADO; al
    // confirmarlo otra vez se volvía a sumar (PED-0066 quedó con el séxtuple
    // de lo servido). El evento se escribe en la misma transacción que la
    // suma, así que su existencia prueba que ya se sumó.
    const alreadyReconciled = await this.prisma.purchaseOrderEvent.count({
      where: {
        orderId: order.id,
        type: RECONCILED_EVENT,
        payload: { path: ["albaranId"], equals: albaranId },
      },
    });
    if (alreadyReconciled > 0) {
      this.logger.log(
        `Albarán ${albaranId}: ya conciliado con ${order.orderNumber}, no se vuelve a sumar`,
      );
      return;
    }

    const matchedProductIds = [
      ...new Set(
        albaran.lines
          .filter(
            (l) => l.lineStatus === LineStatus.CONFIRMADO && l.matchedProductId,
          )
          .map((l) => l.matchedProductId!),
      ),
    ];
    const products = await this.prisma.product.findMany({
      where: { id: { in: matchedProductIds }, tenantId },
      select: {
        id: true,
        unitsPerFormat: true,
        referenceUnit: true,
        avgUnitWeight: true,
        unitSize: true,
      },
    });
    const productById = new Map(products.map((p) => [p.id, p]));

    // Acumular por producto (varias líneas del albarán pueden matchear el
    // mismo producto pedido) antes de tocar la BD, en la magnitud real del
    // albarán (kg/L/ud según facture el proveedor). El pedido pide en su
    // propia unidad ("20 ud" vs "7,4 kg servidos"): sin convertir, un cruce
    // de magnitudes se lee como incidencia grave cuando en realidad cuadra.
    // Una línea con unidad irreconocible arrastra el producto entero al
    // comportamiento histórico (uds ÷ unitsPerFormat).
    const receivedByProduct = new Map<
      string,
      {
        baseQty: number; // total en kg / l / ud de la categoría del albarán
        lastUnit: string | null; // última unidad cruda vista (re-expresa baseQty)
        lastToBase: number; // factor a base de esa unidad
        unitPrice: number; // € neto por unidad cruda; última entrega manda
        legacyQty: number | null; // suma cruda cuando hay unidades desconocidas
      }
    >();
    for (const line of albaran.lines) {
      if (line.lineStatus !== LineStatus.CONFIRMADO || !line.matchedProductId) {
        continue;
      }
      // Lo pagado de verdad: el neto del papel (con el descuento del
      // proveedor) cuando existe. Con el bruto, una línea con 33% de dto
      // aparece como subida de precio frente al esperado del pedido.
      const netUnitPrice =
        typeof line.totalPrice === "number" && line.quantity > 0
          ? line.totalPrice / line.quantity
          : line.unitPrice;
      const acc = receivedByProduct.get(line.matchedProductId) ?? {
        baseQty: 0,
        lastUnit: null,
        lastToBase: 1,
        unitPrice: netUnitPrice,
        legacyQty: null,
      };
      const meta = getUnitMeta(line.unit);
      if (!meta) {
        acc.legacyQty = (acc.legacyQty ?? 0) + line.quantity;
      } else {
        acc.baseQty += line.quantity * meta.toBase;
        acc.lastUnit = line.unit;
        acc.lastToBase = meta.toBase;
      }
      acc.unitPrice = netUnitPrice;
      receivedByProduct.set(line.matchedProductId, acc);
    }
    if (receivedByProduct.size === 0) {
      return;
    }

    // Conversión a la unidad de cada línea de pedido + aprendizaje del peso
    // medio por unidad la primera vez que se cruza ud↔kg/L (ratio de precios).
    const learnedByProduct = new Map<string, number>();
    const updates = order.lines
      .filter((l) => receivedByProduct.has(l.productId))
      .map((l) => {
        // Producto fuera del catálogo visible (borrado lógico, otro tenant…):
        // sin formato conocido, comportamiento histórico plano.
        const product = productById.get(l.productId) ?? {
          unitsPerFormat: 1,
          referenceUnit: null as string | null,
          avgUnitWeight: null as number | null,
          unitSize: 1,
        };
        const acc = receivedByProduct.get(l.productId)!;
        // Formato sin unidad fiable en el albarán: decide si el número son
        // cajas (1:1) o uds sueltas (÷ unitsPerFormat).
        const pending = l.quantity - (l.receivedQuantity ?? 0);
        const upf = isBilledPerFormat({
          receivedQuantity: acc.legacyQty ?? acc.baseQty / acc.lastToBase,
          pendingQuantity: pending > 0 ? pending : l.quantity,
          receivedUnitPrice: acc.unitPrice,
          expectedPrice: l.expectedPrice,
          unitsPerFormat: product.unitsPerFormat,
        })
          ? 1
          : Math.max(product.unitsPerFormat, 1);
        const legacy: ReceptionConversionResult = {
          quantity: (acc.legacyQty ?? acc.baseQty / acc.lastToBase) / upf,
          price: acc.unitPrice * upf,
          sourceQuantity: null,
          sourceUnit: null,
          crossCategory: false,
          learnedWeightPerUnit: null,
        };
        const conv =
          acc.legacyQty === null && acc.lastUnit !== null
            ? (convertReceivedToOrderUnit({
                orderUnit: l.unit ?? product.referenceUnit,
                receivedQuantity: acc.baseQty / acc.lastToBase,
                receivedUnit: acc.lastUnit,
                receivedUnitPrice: acc.unitPrice,
                expectedPrice: l.expectedPrice,
                unitsPerFormat: product.unitsPerFormat,
                avgUnitWeight: product.avgUnitWeight,
                unitSize: product.unitSize,
              }) ?? legacy)
            : legacy;
        if (
          conv.learnedWeightPerUnit !== null &&
          !learnedByProduct.has(l.productId)
        ) {
          learnedByProduct.set(l.productId, conv.learnedWeightPerUnit);
        }
        return {
          id: l.id,
          receivedQuantity: (l.receivedQuantity ?? 0) + conv.quantity,
          receivedPrice: conv.price,
          receivedSourceQuantity: conv.sourceQuantity,
          receivedSourceUnit: conv.sourceUnit,
        };
      });
    if (updates.length === 0) {
      this.logger.log(
        `Albarán ${albaranId}: ninguna línea coincide con artículos del pedido ${order.orderNumber}`,
      );
      return;
    }

    await this.prisma.$transaction([
      ...updates.map((u) =>
        this.prisma.purchaseOrderLine.update({
          where: { id: u.id },
          data: {
            receivedQuantity: u.receivedQuantity,
            receivedPrice: u.receivedPrice,
            receivedSourceQuantity: u.receivedSourceQuantity,
            receivedSourceUnit: u.receivedSourceUnit,
          },
        }),
      ),
      this.prisma.purchaseOrderEvent.create({
        data: {
          orderId: order.id,
          type: RECONCILED_EVENT,
          payload: {
            albaranId,
            description: `Recepción del albarán ${albaran.internalNumber}`,
          },
        },
      }),
      // Primera vez que se cruza ud↔kg/L: fija el puente para este artículo.
      // Nunca sobrescribe — el util solo deriva cuando avgUnitWeight es null.
      ...[...learnedByProduct].map(([productId, weight]) =>
        this.prisma.product.update({
          where: { id: productId },
          data: { avgUnitWeight: weight },
        }),
      ),
    ]);
    for (const [productId, weight] of learnedByProduct) {
      this.logger.log(
        `Albarán ${albaranId}: peso medio por unidad aprendido para ${productId} → ${weight}`,
      );
    }

    const refreshedLines = await this.prisma.purchaseOrderLine.findMany({
      where: { orderId: order.id },
      include: { product: { select: { referenceUnit: true } } },
    });
    const receivedTotal = refreshedLines.reduce(
      (sum, l) => sum + (l.receivedQuantity ?? 0) * (l.receivedPrice ?? 0),
      0,
    );
    const allCovered = refreshedLines.every(isOrderLineCovered);
    const anyReceived = refreshedLines.some(
      (l) => (l.receivedQuantity ?? 0) > 0,
    );
    const newStatus = allCovered
      ? PurchaseOrderStatus.RECIBIDO
      : anyReceived
        ? PurchaseOrderStatus.RECIBIDO_PARCIAL
        : order.status;

    await this.prisma.purchaseOrder.update({
      where: { id: order.id },
      // Nueva recepción = ya no está "abandonado": resetea el dedup de la
      // alerta de estancados (ver StalePartialOrderAlertService) para que
      // pueda volver a alertar si vuelve a quedarse sin novedad.
      data: { receivedTotal, staleAlertSentAt: null },
    });

    // Pedido en estado terminal: se acumulan cantidades/importes (el stock ya
    // está asentado y son datos reales), pero el estado no se toca. Un cierre
    // anticipado (RECIBIDO_PARCIAL → RECIBIDO aceptando lo entregado) deja
    // líneas incompletas, así que un albarán tardío recalcularía
    // RECIBIDO_PARCIAL — transición que no existe (RECIBIDO no tiene salida)
    // y cuyo 400 tumbaba la confirmación del albarán entera. El cierre/cancel
    // fue decisión del usuario y no se revierte desde aquí.
    const isTerminal =
      order.status === PurchaseOrderStatus.RECIBIDO ||
      order.status === PurchaseOrderStatus.CANCELADO;

    if (newStatus !== order.status && !isTerminal) {
      await this.statusService.transition(
        tenantId,
        order.id,
        newStatus,
        undefined, // transición del sistema, no de un usuario
      );
    } else if (newStatus !== order.status) {
      // El pedido quedó RECIBIDO al llegar la mercancía: si lo confirmado no
      // cubre lo pedido, avisar de las faltas como haría la recepción parcial
      // (el estado no se toca). Un cierre anticipado a mano (el usuario ya
      // aceptó lo entregado) no avisa.
      if (
        order.status === PurchaseOrderStatus.RECIBIDO &&
        newStatus === PurchaseOrderStatus.RECIBIDO_PARCIAL &&
        (await this.wasReceivedBySystem(order.id))
      ) {
        await this.statusService.notifyPartialReception(tenantId, order.id);
      }
      this.logger.log(
        `Albarán ${albaranId}: pedido ${order.orderNumber} en estado terminal ${order.status}, ` +
          `se acumula la recepción sin cambiar el estado`,
      );
    }

    this.logger.log(
      `Albarán ${albaranId}: conciliado con pedido ${order.orderNumber} → ` +
        `${isTerminal ? order.status : newStatus}`,
    );
  }
}
