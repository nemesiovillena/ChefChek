import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AlbaranStatus, LineStatus, PurchaseOrderStatus } from "@prisma/client";
import {
  arrivedProductIds,
  isOrderLineCovered,
  isQuantityComparable,
  LINE_HAS_PRODUCT,
} from "../utils/order-shortfall.util";
import {
  expectedPricePerOrderedUnit,
  orderedUnitKey,
  type OrderedDelivery,
} from "../utils/ordered-unit-cost.util";
import { PrismaService } from "../../../common/services/prisma.service";
import { PurchaseOrderNumberService } from "./purchase-order-number.service";
import {
  CreatePurchaseOrderDto,
  PurchaseOrdersQueryDto,
  PurchaseOrderLineInputDto,
  UpdatePurchaseOrderDto,
} from "../dto/purchase-order.dto";

// Pedidos "en curso" (aún requieren acción) vs "histórico" (cerrados, solo consulta).
const ACTIVE_STATUSES: PurchaseOrderStatus[] = [
  PurchaseOrderStatus.BORRADOR,
  PurchaseOrderStatus.PENDIENTE_ENVIO,
  PurchaseOrderStatus.ENVIADO,
  PurchaseOrderStatus.RECIBIDO_PARCIAL,
];
// Editables mientras el proveedor no ha recibido nada: tras ENVIADO el pedido
// es lo que se le comunicó y solo se corrige revirtiéndolo a BORRADOR.
const EDITABLE_STATUSES: PurchaseOrderStatus[] = [
  PurchaseOrderStatus.BORRADOR,
  PurchaseOrderStatus.PENDIENTE_ENVIO,
];
/** Pedidos anteriores del proveedor que se miran para saber qué cuesta cada unidad. */
const DELIVERED_ORDERS_LOOKBACK = 40;
const HISTORY_STATUSES: PurchaseOrderStatus[] = [
  PurchaseOrderStatus.RECIBIDO,
  PurchaseOrderStatus.CANCELADO,
];

const ORDER_INCLUDE = {
  supplier: { select: { id: true, name: true, orderMethods: true } },
  location: { select: { id: true, name: true } },
  lines: {
    orderBy: { sortOrder: "asc" as const },
    include: {
      product: {
        select: {
          id: true,
          name: true,
          referenceUnit: true,
          purchaseFormat: true,
        },
      },
    },
  },
};

@Injectable()
export class PurchaseOrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly numberService: PurchaseOrderNumberService,
  ) {}

  /** `onlySupplierIds`: limita a esos proveedores (quien solo pide con sus listas). */
  async findAll(
    tenantId: string,
    query: PurchaseOrdersQueryDto,
    onlySupplierIds?: string[],
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 25;

    const statusFilter = query.status
      ? { status: query.status }
      : query.view === "active"
        ? // Un pedido ya recibido con incidencias abiertas sigue «en curso»:
          // hay algo que reclamar o cerrar.
          {
            OR: [
              { status: { in: ACTIVE_STATUSES } },
              { incidents: { some: { status: "ABIERTA" } } },
            ],
          }
        : query.view === "history"
          ? { status: { in: HISTORY_STATUSES } }
          : {};

    const where = {
      tenantId,
      ...(onlySupplierIds
        ? { AND: [{ supplierId: { in: onlySupplierIds } }] }
        : {}),
      ...statusFilter,
      ...(query.supplierId ? { supplierId: query.supplierId } : {}),
      ...(query.locationId ? { locationId: query.locationId } : {}),
      ...(query.search
        ? {
            orderNumber: {
              contains: query.search,
              mode: "insensitive" as const,
            },
          }
        : {}),
      ...(query.dateFrom || query.dateTo
        ? {
            createdAt: {
              ...(query.dateFrom ? { gte: new Date(query.dateFrom) } : {}),
              ...(query.dateTo ? { lte: new Date(query.dateTo) } : {}),
            },
          }
        : {}),
    };

    const [orders, total] = await Promise.all([
      this.prisma.purchaseOrder.findMany({
        where,
        include: {
          supplier: { select: { id: true, name: true } },
          location: { select: { id: true, name: true } },
          // Incidencias abiertas: la lista enseña «N pendiente(s)».
          _count: {
            select: {
              lines: true,
              incidents: { where: { status: "ABIERTA" } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);

    return {
      success: true,
      data: orders,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  async findOne(tenantId: string, id: string) {
    const order = await this.prisma.purchaseOrder.findFirst({
      where: { id, tenantId },
      include: {
        ...ORDER_INCLUDE,
        events: { orderBy: { createdAt: "asc" } },
        incidents: {
          orderBy: { createdAt: "desc" },
          include: { product: { select: { id: true, name: true } } },
        },
        albaranes: {
          select: {
            id: true,
            internalNumber: true,
            albaranNumber: true,
            status: true,
            date: true,
          },
          orderBy: { date: "asc" },
        },
        invoices: { orderBy: { issuedAt: "desc" } },
      },
    });
    if (!order) {
      throw new NotFoundException("Pedido no encontrado");
    }
    // Artículos que vienen en albaranes vinculados aún sin confirmar: ya han
    // llegado aunque el pedido no tenga todavía la cantidad recibida.
    const unconfirmedAlbaranIds = order.albaranes
      .filter(
        (a) =>
          a.status !== AlbaranStatus.CONFIRMADO &&
          a.status !== AlbaranStatus.ARCHIVADO,
      )
      .map((a) => a.id);
    const arrivedLines =
      unconfirmedAlbaranIds.length > 0
        ? await this.prisma.albaranLine.findMany({
            where: {
              albaranId: { in: unconfirmedAlbaranIds },
              ...LINE_HAS_PRODUCT,
              lineStatus: { not: LineStatus.RECHAZADO },
            },
            select: { matchedProductId: true, suggestedProductId: true },
          })
        : [];
    const arrived = arrivedProductIds(arrivedLines);
    return {
      ...order,
      lines: order.lines.map((l) => ({
        ...l,
        covered: isOrderLineCovered(l),
        quantityComparable: isQuantityComparable(
          l.unit,
          l.product?.referenceUnit,
        ),
        inUnconfirmedAlbaran: arrived.has(l.productId),
      })),
    };
  }

  /**
   * Crea un pedido BORRADOR. `sourceListId` distingue en la auditoría los
   * pedidos generados desde una lista (y, en el Sprint 6, por el scheduler).
   */
  async create(
    tenantId: string,
    userId: string | undefined,
    dto: CreatePurchaseOrderDto,
    sourceListId?: string,
  ) {
    const supplier = await this.prisma.supplier.findFirst({
      where: { id: dto.supplierId, tenantId },
    });
    if (!supplier) {
      throw new NotFoundException("Proveedor no encontrado");
    }
    if (dto.locationId) {
      await this.assertLocationOwned(tenantId, dto.locationId);
    }

    const lines = await this.buildLines(tenantId, dto.supplierId, dto.lines);
    const expectedTotal = this.computeTotal(lines);
    const orderNumber = await this.numberService.generateOrderNumber(tenantId);

    const order = await this.prisma.purchaseOrder.create({
      data: {
        tenantId,
        orderNumber,
        supplierId: dto.supplierId,
        locationId: dto.locationId,
        notes: dto.notes,
        additionalItems: dto.additionalItems,
        expectedTotal,
        createdBy: userId,
        lines: { create: lines },
        events: {
          create: {
            type: "CREATED",
            userId,
            payload: sourceListId ? { sourceListId } : undefined,
          },
        },
      },
      include: ORDER_INCLUDE,
    });

    // Cualquier pedido a un proveedor/local con programación activa cubre ese
    // ciclo (aunque se haya creado a mano, antes de que saltara el cron): se
    // marca lastRunAt como si el cron ya hubiera corrido, para que el aviso
    // "Programado" del dashboard avance a la siguiente fecha y el propio cron
    // no genere un pedido duplicado. Idempotente si ya lo marcó tryGenerate.
    await this.prisma.purchaseSchedule.updateMany({
      where: {
        tenantId,
        supplierId: dto.supplierId,
        enabled: true,
        locationId: dto.locationId ?? null,
      },
      data: { lastRunAt: new Date() },
    });

    return order;
  }

  /** Editable (notas, local y líneas) solo antes del envío: BORRADOR y PENDIENTE_ENVIO. */
  async update(tenantId: string, id: string, dto: UpdatePurchaseOrderDto) {
    const order = await this.prisma.purchaseOrder.findFirst({
      where: { id, tenantId },
    });
    if (!order) {
      throw new NotFoundException("Pedido no encontrado");
    }
    if (!EDITABLE_STATUSES.includes(order.status)) {
      throw new BadRequestException(
        "Solo los pedidos en Borrador o Pendiente de envío pueden editarse.",
      );
    }
    if (dto.locationId) {
      await this.assertLocationOwned(tenantId, dto.locationId);
    }

    let linesData: Awaited<ReturnType<typeof this.buildLines>> | undefined;
    if (dto.lines) {
      linesData = await this.buildLines(tenantId, order.supplierId, dto.lines);
    }

    // deleteMany+create anidados en un único update → atómico en Prisma
    return this.prisma.purchaseOrder.update({
      where: { id },
      data: {
        notes: dto.notes,
        additionalItems: dto.additionalItems,
        locationId: dto.locationId,
        ...(linesData
          ? {
              expectedTotal: this.computeTotal(linesData),
              lines: { deleteMany: {}, create: linesData },
            }
          : {}),
      },
      include: ORDER_INCLUDE,
    });
  }

  /** Borrado (soft) solo de BORRADOR y CANCELADO: lo enviado es histórico auditable. */
  async remove(tenantId: string, id: string) {
    const order = await this.prisma.purchaseOrder.findFirst({
      where: { id, tenantId },
    });
    if (!order) {
      throw new NotFoundException("Pedido no encontrado");
    }
    const deletable: PurchaseOrderStatus[] = [
      PurchaseOrderStatus.BORRADOR,
      PurchaseOrderStatus.CANCELADO,
    ];
    if (!deletable.includes(order.status)) {
      throw new BadRequestException(
        "Solo pueden eliminarse pedidos en BORRADOR o CANCELADO.",
      );
    }
    return this.prisma.purchaseOrder.delete({ where: { id } });
  }

  /**
   * Resuelve el precio unitario esperado de cada línea: oferta del proveedor
   * para el producto (preferida primero) o, si el proveedor es el principal
   * del producto, su purchasePrice; lo corrigen las entregas anteriores cuando
   * ese precio no es el de la unidad pedida. Sin dato → null (se rellena al
   * conciliar).
   */
  private async buildLines(
    tenantId: string,
    supplierId: string,
    inputs: PurchaseOrderLineInputDto[],
  ) {
    const productIds = [...new Set(inputs.map((l) => l.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, tenantId },
      select: {
        id: true,
        supplierId: true,
        purchasePrice: true,
        purchaseFormat: true,
        referenceUnit: true,
        supplierOffers: {
          where: { supplierId },
          orderBy: { isPreferred: "desc" },
          take: 1,
          select: { purchasePrice: true },
        },
      },
    });
    const byId = new Map(products.map((p) => [p.id, p]));

    const missing = productIds.filter((pid) => !byId.has(pid));
    if (missing.length > 0) {
      throw new BadRequestException(
        `Artículos no encontrados: ${missing.join(", ")}`,
      );
    }

    const deliveries = await this.findDeliveries(
      tenantId,
      supplierId,
      inputs
        .filter((l) => (l.expectedPrice ?? null) === null)
        .map((l) => l.productId),
    );

    return inputs.map((line, index) => {
      const product = byId.get(line.productId)!;
      const offerPrice = product.supplierOffers[0]?.purchasePrice;
      const fallbackPrice =
        product.supplierId === supplierId ? product.purchasePrice : null;
      const unit =
        line.unit ?? (product.purchaseFormat || product.referenceUnit);
      return {
        productId: line.productId,
        quantity: line.quantity,
        unit,
        expectedPrice:
          line.expectedPrice ??
          expectedPricePerOrderedUnit(
            unit,
            offerPrice ?? fallbackPrice,
            deliveries.get(`${line.productId}|${orderedUnitKey(unit)}`) ?? [],
          ),
        lineNotes: line.lineNotes,
        sortOrder: index,
      };
    });
  }

  /**
   * Lo pedido y lo que costó en pedidos anteriores a este proveedor, por
   * artículo y unidad de pedido, del más reciente al más antiguo. Se suma lo
   * facturado en los albaranes del pedido, sin mirar su unidad: el papel dice
   * «ud» también para kilos.
   */
  private async findDeliveries(
    tenantId: string,
    supplierId: string,
    productIds: string[],
  ): Promise<Map<string, OrderedDelivery[]>> {
    const deliveries = new Map<string, OrderedDelivery[]>();
    if (productIds.length === 0) {
      return deliveries;
    }
    const albaranes = {
      deletedAt: null,
      status: { not: AlbaranStatus.PENDIENTE },
    };
    const orders = await this.prisma.purchaseOrder.findMany({
      where: {
        tenantId,
        supplierId,
        status: { not: PurchaseOrderStatus.CANCELADO },
        lines: { some: { productId: { in: productIds } } },
        albaranes: { some: albaranes },
      },
      orderBy: { createdAt: "desc" },
      take: DELIVERED_ORDERS_LOOKBACK,
      select: {
        lines: {
          where: { productId: { in: productIds } },
          select: { productId: true, quantity: true, unit: true },
        },
        albaranes: {
          where: albaranes,
          select: {
            lines: {
              where: {
                matchedProductId: { in: productIds },
                lineStatus: { not: LineStatus.RECHAZADO },
              },
              select: {
                matchedProductId: true,
                totalPrice: true,
                lineAmount: true,
              },
            },
          },
        },
      },
    });

    for (const order of orders) {
      const paid = new Map<string, number>();
      for (const line of order.albaranes.flatMap((a) => a.lines)) {
        const productId = line.matchedProductId!;
        paid.set(
          productId,
          (paid.get(productId) ?? 0) + (line.totalPrice ?? line.lineAmount),
        );
      }
      for (const [productId, amount] of paid) {
        const ordered = order.lines.filter((l) => l.productId === productId);
        const units = new Set(ordered.map((l) => orderedUnitKey(l.unit)));
        // Pedido en dos unidades a la vez: no se sabe qué importe es de cuál.
        if (units.size !== 1) {
          continue;
        }
        const key = `${productId}|${[...units][0]}`;
        const quantity = ordered.reduce((sum, l) => sum + l.quantity, 0);
        deliveries.set(key, [
          ...(deliveries.get(key) ?? []),
          { quantity, amount },
        ]);
      }
    }
    return deliveries;
  }

  private computeTotal(
    lines: { quantity: number; expectedPrice: number | null }[],
  ): number {
    return lines.reduce(
      (sum, l) => sum + l.quantity * (l.expectedPrice ?? 0),
      0,
    );
  }

  private async assertLocationOwned(tenantId: string, locationId: string) {
    const location = await this.prisma.location.findFirst({
      where: { id: locationId, tenantId },
    });
    if (!location) {
      throw new NotFoundException("Local no encontrado");
    }
  }
}
