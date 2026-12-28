import { StorageWarehouseService } from "../almacenes/storage-warehouse.service";
import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import { AlbaranStatusService } from "./services/albaran-status.service";
import { AlbaranStockService } from "./services/albaran-stock.service";
import { AlbaranNumberService } from "./services/albaran-number.service";
import { SupplierMatchingService } from "./services/supplier-matching.service";
import { LineMatchingService } from "./services/line-matching.service";
import { PythonOcrService } from "../ocr/python-ocr.service";
import { OcrConfigService } from "../ocr-config/ocr-config.service";
import { ProductSupplierOffersService } from "../products/product-supplier-offers.service";
import { resolveAlbaranLineCost } from "../../common/utils/albaran-line-cost.util";
import {
  TOTAL_TOLERANCE,
  headerFromLines,
  multiPhotoTotalsFromLines,
  paperTotalFollowsLines,
} from "./albaran-paper-total-follows-lines";
import { CreateAlbaranDto } from "./dto/create-albaran.dto";
import {
  UpdateAlbaranDateDto,
  UpdateAlbaranDto,
  UpdateAlbaranLineDto,
  CorrectAlbaranLinePriceDto,
  CorrectAlbaranLineVatDto,
  CorrectAlbaranLineQuantityDto,
} from "./dto/update-albaran.dto";
import { AlbaranQueryDto } from "./dto/albaran-query.dto";
import { albaranListOrder } from "./albaran-list-order";
import {
  listActiveWarehouseOptions,
  resolveDefaultWarehouseId,
} from "../almacenes/default-warehouse";
import {
  AlbaranStatus,
  CuinerExportStatus,
  LineStatus,
  LineUnitBasis,
  PurchaseOrderStatus,
} from "@prisma/client";

/** Albaranes por confirmar: su stock y precios todavía no se han aplicado. */
const PENDING_STATUSES = [AlbaranStatus.PENDIENTE, AlbaranStatus.REVISADO];

/** Cambiar o quitar el artículo de una línea que ya movió stock y precio. */
const LINK_LOCKED_MESSAGE =
  "El albarán ya está confirmado: su entrada de stock y su precio ya se aplicaron al artículo";

/**
 * El albarán trae total leído del papel (OCR). Ese total es el del documento
 * del proveedor: corregir o añadir líneas en confirmado no debe moverlo. Los
 * albaranes manuales no tienen papel y su total sigue a las líneas.
 */
export function hasPaperTotal(albaran: { ocrRawData?: unknown }): boolean {
  const raw = albaran.ocrRawData as { total_amount?: unknown } | null;
  return Number(raw?.total_amount) > 0;
}

/**
 * Neto de una línea tras cambiar su cantidad × precio. Si el neto coincidía
 * con cantidad × precio (sin descuento), sigue al nuevo bruto: la edición
 * suele corregir un peso o cantidad mal leído. Si el papel traía un neto con
 * descuento, ese neto se respeta. «Coincidía» admite el redondeo del papel:
 * la IA deduce la cantidad del importe (723,30 / 550 = 1,315 kg → 723,25).
 * Un neto mayor que el bruto no es un descuento sino un importe mal leído o
 * que no siguió a una corrección anterior: también sigue al nuevo bruto.
 */
export function netAfterGrossChange(
  oldNet: number | null,
  oldGross: number,
  newGross: number,
): number | null {
  if (oldNet === null) {
    return null;
  }
  const isDiscount = Math.abs(oldNet) < Math.abs(oldGross) - TOTAL_TOLERANCE;
  if (!isDiscount) {
    return Math.round(newGross * 100) / 100;
  }
  return oldNet;
}

/**
 * Lo que una línea aporta al albarán: bruto, base (el neto del papel si trae
 * descuento, si no cantidad × precio) e IVA. Misma cuenta que el total que se
 * muestra (frontend albaran-total-check.ts) y que el envío a Cuiner.
 */
function lineTotals(line: {
  quantity: unknown;
  unitPrice: unknown;
  vatPercent: unknown;
  totalPrice?: unknown;
}): { gross: number; base: number; vat: number } {
  const gross = Number(line.quantity) * Number(line.unitPrice);
  const net =
    line.totalPrice !== null && line.totalPrice !== undefined
      ? Number(line.totalPrice)
      : null;
  // Neto con descuento: más cerca de 0 que el bruto (también en negativas).
  const base = net !== null && Math.abs(net) < Math.abs(gross) ? net : gross;
  return { gross, base, vat: (base * Number(line.vatPercent)) / 100 };
}

const roundCents = (n: number) => Math.round(n * 100) / 100;

/**
 * Base y bruto del albarán sumados desde sus líneas (sin IVA), redondeados a
 * céntimos. Se usan cuando el OCR no lee la base imponible del papel: si no,
 * el albarán nacía con base 0 y cada corrección de línea sumaba su diferencia
 * a ese 0. El IVA no se deduce: un 0 guardado significa «el papel no trae
 * IVA» (Frutas Candela) para el aviso de descuadre y el envío a Cuiner.
 */
export function baseAndGrossFromLines(
  lines: {
    quantity: unknown;
    unitPrice: unknown;
    vatPercent: unknown;
    totalPrice?: unknown;
  }[],
): { base: number; gross: number } {
  let base = 0;
  let gross = 0;
  for (const line of lines) {
    const t = lineTotals(line);
    base += roundCents(t.base);
    gross += roundCents(t.gross);
  }
  return { base: roundCents(base), gross: roundCents(gross) };
}

@Injectable()
export class AlbaranesService {
  private readonly logger = new Logger(AlbaranesService.name);

  // Prefijos autogenerados cuando no hay número real (usuario no lo rellenó
  // en el alta manual, o el OCR no lo detectó). No son números de proveedor:
  // compararlos daría un "duplicado" en cada nuevo albarán sin número.
  private static readonly SYNTHETIC_NUMBER_PREFIXES = [
    "MANUAL-",
    "OCR-",
    "FALLBACK-",
  ];

  constructor(
    private readonly prisma: PrismaService,
    private readonly statusService: AlbaranStatusService,
    private readonly stockService: AlbaranStockService,
    private readonly numberService: AlbaranNumberService,
    private readonly supplierMatching: SupplierMatchingService,
    private readonly lineMatching: LineMatchingService,
    private readonly pythonOcrService: PythonOcrService,
    private readonly ocrConfigService: OcrConfigService,
    private readonly productSupplierOffersService: ProductSupplierOffersService,
    private readonly storageWarehouses: StorageWarehouseService,
  ) {}

  /**
   * Almacenes activos que se pueden elegir en un albarán (el predeterminado
   * primero). Endpoint propio de albaranes: quien no tiene la sección Almacén
   * también tiene que poder elegirlo al recibir mercancía.
   */
  async listWarehouseOptions(tenantId: string) {
    return listActiveWarehouseOptions(this.prisma, tenantId);
  }

  /**
   * Almacén de un albarán: el indicado (si es del tenant y está activo) o, si
   * no se indica, el predeterminado.
   */
  private async resolveAlbaranWarehouse(
    tenantId: string,
    warehouseId?: string | null,
  ): Promise<string> {
    if (!warehouseId) {
      return resolveDefaultWarehouseId(this.prisma, tenantId);
    }
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, tenantId, isActive: true },
      select: { id: true },
    });
    if (!warehouse) {
      throw new BadRequestException("El almacén no existe o no está activo");
    }
    return warehouse.id;
  }

  /** Create albaran with lines from manual entry */
  async create(dto: CreateAlbaranDto, tenantId: string) {
    const internalNumber =
      await this.numberService.generateInternalNumber(tenantId);
    const warehouseId = await this.resolveAlbaranWarehouse(
      tenantId,
      dto.warehouseId,
    );

    return this.prisma.albaran.create({
      data: {
        tenantId,
        internalNumber,
        supplierId: dto.supplierId,
        albaranNumber: dto.albaranNumber,
        date: dto.date ? new Date(dto.date) : new Date(),
        grossAmount: dto.grossAmount ?? 0,
        base: dto.base ?? 0,
        vatTotal: dto.vatTotal ?? 0,
        vatBreakdown: dto.vatBreakdown ?? undefined,
        total: dto.total ?? 0,
        warehouseId,
        purchaseOrderId: dto.purchaseOrderId,
        notes: dto.notes,
        applyDiscountToCost: dto.applyDiscountToCost ?? true,
        lines: {
          create: dto.lines.map((line) => ({
            articleNumber: line.articleNumber,
            lot: line.lot,
            description: line.description,
            quantity: line.quantity,
            unit: line.unit ?? "ud",
            unitPrice: line.unitPrice,
            vatPercent: line.vatPercent ?? 10,
            priceWithVat: line.priceWithVat,
            // Importe neto del papel (con descuento si lo hay). Se persiste para
            // mostrarlo y, salvo que se desmarque applyDiscountToCost, usarlo de base
            // de coste al confirmar. lineAmount sigue siendo el bruto qty × precio.
            totalPrice: line.totalPrice ?? null,
            lineAmount: line.lineAmount ?? line.quantity * line.unitPrice,
          })),
        },
      },
      include: { lines: true, supplier: true },
    });
  }

  /**
   * Advisory-only: busca un albarán ya existente (no borrado) del mismo
   * proveedor con el mismo número. No bloquea la creación, solo informa —
   * el mismo número puede repetirse legítimamente entre proveedores
   * distintos, o el usuario puede querer corregir un alta anterior mal
   * hecha. `excludeId` evita el falso positivo del propio albarán al editar.
   */
  async checkDuplicate(
    tenantId: string,
    supplierId: string | undefined,
    albaranNumber: string | undefined,
    excludeId?: string,
  ) {
    const trimmed = (albaranNumber ?? "").trim();
    if (!supplierId || !trimmed) {
      return null;
    }
    if (
      AlbaranesService.SYNTHETIC_NUMBER_PREFIXES.some((prefix) =>
        trimmed.startsWith(prefix),
      )
    ) {
      return null;
    }

    return this.prisma.albaran.findFirst({
      where: {
        tenantId,
        supplierId,
        albaranNumber: { equals: trimmed, mode: "insensitive" },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: {
        id: true,
        albaranNumber: true,
        date: true,
        status: true,
        total: true,
      },
      orderBy: { createdAt: "desc" },
    });
  }

  /** List albaranes with filters and pagination */
  /**
   * Recuentos para los botones de estado del listado. Cada número coincide con
   * lo que muestra su botón: "pending" no tiene límite de fecha (un albarán por
   * confirmar sigue siendo trabajo pendiente aunque sea antiguo); "all" y
   * "confirmed" cuentan desde `since`, el inicio de la ventana de Activos.
   */
  async countByStatus(tenantId: string, since?: string) {
    const date = since ? { gte: new Date(since) } : undefined;
    const [all, pending, confirmed] = await Promise.all([
      this.prisma.albaran.count({
        where: { tenantId, status: { not: AlbaranStatus.ARCHIVADO }, date },
      }),
      this.prisma.albaran.count({
        where: { tenantId, status: { in: PENDING_STATUSES } },
      }),
      this.prisma.albaran.count({
        where: { tenantId, status: AlbaranStatus.CONFIRMADO, date },
      }),
    ]);
    return { all, pending, confirmed };
  }

  async findAll(query: AlbaranQueryDto, tenantId: string) {
    const where: any = { tenantId };

    if (query.supplierId) {
      where.supplierId = query.supplierId;
    }
    if (query.unlinked) {
      where.purchaseOrderId = null;
    }
    if (query.olderThan) {
      // Vista Archivados: archivados por estado + todos los anteriores a la
      // ventana de dos meses que marca el cliente. Se expresa como AND para
      // no chocar con el OR que añade la búsqueda.
      where.AND = [
        {
          OR: [
            { status: AlbaranStatus.ARCHIVADO },
            { date: { lt: new Date(query.olderThan) } },
          ],
        },
      ];
    } else if (query.pending) {
      where.status = { in: PENDING_STATUSES };
    } else if (query.status) {
      where.status = query.status;
    } else {
      // Los archivados solo se muestran pidiéndolos explícitamente (pestaña Archivados)
      where.status = { not: AlbaranStatus.ARCHIVADO };
    }
    if (query.dateFrom || query.dateTo) {
      where.date = {};
      if (query.dateFrom) {
        where.date.gte = new Date(query.dateFrom);
      }
      if (query.dateTo) {
        where.date.lte = new Date(query.dateTo);
      }
    }
    if (query.search) {
      where.OR = [
        { albaranNumber: { contains: query.search, mode: "insensitive" } },
        { internalNumber: { contains: query.search, mode: "insensitive" } },
        { notes: { contains: query.search, mode: "insensitive" } },
        {
          supplier: {
            name: { contains: query.search, mode: "insensitive" },
          },
        },
      ];
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.prisma.albaran.findMany({
        where,
        include: { supplier: true, _count: { select: { lines: true } } },
        orderBy: albaranListOrder(query),
        skip,
        take: limit,
      }),
      this.prisma.albaran.count({ where }),
    ]);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /** Get single albaran with lines and matched products */
  async findOne(id: string, tenantId: string) {
    const albaran = await this.prisma.albaran.findFirst({
      where: { id, tenantId },
      include: {
        supplier: true,
        warehouse: true,
        purchaseOrder: {
          select: { id: true, orderNumber: true, status: true },
        },
        lines: {
          include: {
            matchedProduct: true,
            suggestedProduct: true,
            warehouse: { select: { id: true, name: true } },
            // Devolución al proveedor que aplica esta línea negativa, o que
            // cubre esta línea de un abono aparte (para pintar y cuadrar totales).
            returnAppliedHere: { select: { id: true } },
            returnCoveredHere: { select: { id: true } },
          },
          orderBy: [{ lineOrder: "asc" }, { createdAt: "asc" }],
        },
      },
    });

    if (!albaran) {
      throw new NotFoundException("Albarán no encontrado");
    }
    return albaran;
  }

  /**
   * Detalle para la pantalla: cada línea lleva `pricePreview`, el precio que
   * dejaría en la ficha al confirmar (convertido al formato) y si hay que
   * preguntar qué es 1 ud. También `destination`: el almacén al que irá (o fue).
   */
  async findOneWithPricePreview(id: string, tenantId: string) {
    const albaran = await this.findOne(id, tenantId);
    const previews = await this.stockService.linePricePreviews(
      albaran,
      tenantId,
    );
    // Confirmado: el almacén quedó fijado en la línea; ya no manda la categoría.
    const settled =
      albaran.status === AlbaranStatus.CONFIRMADO ||
      albaran.status === AlbaranStatus.ARCHIVADO;
    const destinations = settled
      ? null
      : await this.storageWarehouses.resolveForLines(tenantId, albaran.lines);
    const destinationOf = (line: (typeof albaran.lines)[number]) => {
      const found = destinations?.get(line.id);
      if (found) {
        return found;
      }
      const warehouse = (settled && line.warehouse) || albaran.warehouse;
      return warehouse
        ? {
            warehouseId: warehouse.id,
            warehouseName: warehouse.name,
            source: "ALBARAN" as const,
            categoryName: null,
          }
        : null;
    };
    return {
      ...albaran,
      lines: albaran.lines.map((line) => ({
        ...line,
        pricePreview: previews[line.id] ?? null,
        // Portes y tasas no entran en ningún almacén.
        destination:
          line.matchedProduct?.tracksInventory === false
            ? null
            : destinationOf(line),
      })),
    };
  }

  /** Update albaran header (only in PENDIENTE/REVISADO) */
  async update(id: string, dto: UpdateAlbaranDto, tenantId: string) {
    const albaran = await this.findOne(id, tenantId);

    if (
      albaran.status === AlbaranStatus.CONFIRMADO ||
      albaran.status === AlbaranStatus.ARCHIVADO
    ) {
      throw new BadRequestException(
        "No se puede editar un albarán confirmado o archivado",
      );
    }

    // Elegir proveedor en un albarán sin pedido lo vincula solo si ese
    // proveedor tiene un único pedido pendiente de recibir.
    let purchaseOrderId = dto.purchaseOrderId;
    if (
      purchaseOrderId === undefined &&
      dto.supplierId &&
      !albaran.purchaseOrderId
    ) {
      purchaseOrderId =
        (await this.statusService.findSingleOpenOrder(
          tenantId,
          dto.supplierId,
          albaran.date,
        )) ?? undefined;
    }

    // El almacén solo se cambia antes de confirmar (arriba se rechaza editar
    // uno confirmado): después, correcciones y devoluciones usan el de origen.
    const warehouseId =
      dto.warehouseId === undefined
        ? undefined
        : await this.resolveAlbaranWarehouse(tenantId, dto.warehouseId);

    const updated = await this.prisma.albaran.update({
      where: { id },
      data: {
        supplierId: dto.supplierId,
        albaranNumber: dto.albaranNumber,
        notes: dto.notes,
        warehouseId,
        // undefined (no viene en el body) no toca el campo; null desvincula
        purchaseOrderId,
        applyDiscountToCost: dto.applyDiscountToCost,
      },
      include: { lines: true, supplier: true, purchaseOrder: true },
    });
    await this.stockService.syncReceivedStock(id, tenantId);

    if (purchaseOrderId !== undefined) {
      await this.statusService.syncOrderLink(
        tenantId,
        albaran,
        albaran.purchaseOrderId,
        updated.purchaseOrderId,
      );
      // El estado del pedido puede haber cambiado: devolverlo fresco.
      const fresh = await this.prisma.albaran.findFirst({
        where: { id, tenantId },
        include: { lines: true, supplier: true, purchaseOrder: true },
      });
      return fresh ?? updated;
    }
    return updated;
  }

  /**
   * Corrige solo la fecha del albarán, en cualquier estado. El stock y el
   * histórico de precios llevan su propia fecha de registro, y la
   * trazabilidad, etiquetas y «último precio» leen esta fecha al consultar,
   * así que corregirla no deja nada incoherente. Lo ya enviado a Cuiner no se
   * toca: allí se corrige a mano.
   */
  async updateDate(id: string, dto: UpdateAlbaranDateDto, tenantId: string) {
    await this.findOne(id, tenantId);
    const date = new Date(`${dto.date}T00:00:00.000Z`);
    if (
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== dto.date
    ) {
      throw new BadRequestException("Fecha no válida");
    }
    return this.prisma.albaran.update({
      where: { id },
      data: { date },
      include: { lines: true, supplier: true, purchaseOrder: true },
    });
  }

  /** Update a single line */
  async updateLine(
    albaranId: string,
    lineId: string,
    dto: UpdateAlbaranLineDto,
    tenantId: string,
  ) {
    const albaran = await this.findOne(albaranId, tenantId);

    // Edición genérica solo antes de confirmar: en un albarán confirmado el
    // precio ya se propagó a oferta/coste/histórico/pedido y este endpoint
    // no re-sincroniza nada (dejaría costes desincronizados en silencio).
    // La corrección post-confirmación pasa por correctConfirmedLinePrice.
    if (
      albaran.status === AlbaranStatus.CONFIRMADO ||
      albaran.status === AlbaranStatus.ARCHIVADO
    ) {
      throw new BadRequestException(
        "No se puede editar una línea de un albarán confirmado o archivado. " +
          "Usa la corrección de precio.",
      );
    }

    const line = await this.prisma.albaranLine.findFirst({
      where: { id: lineId, albaranId },
    });
    if (!line) {
      throw new NotFoundException("Línea no encontrada");
    }

    const updateData: any = {};
    if (dto.articleNumber !== undefined) {
      updateData.articleNumber = dto.articleNumber;
    }
    if (dto.lot !== undefined) {
      updateData.lot = dto.lot;
    }
    if (dto.description !== undefined) {
      updateData.description = dto.description;
    }
    if (dto.quantity !== undefined) {
      updateData.quantity = parseFloat(dto.quantity);
      // Recalculate lineAmount when quantity changes
      const price =
        dto.unitPrice !== undefined
          ? parseFloat(dto.unitPrice)
          : line.unitPrice;
      updateData.lineAmount = updateData.quantity * price;
    }
    if (dto.unit !== undefined) {
      updateData.unit = dto.unit;
    }
    if (dto.unitPrice !== undefined) {
      const price = parseFloat(dto.unitPrice);
      updateData.unitPrice = price;
      // Recalculate lineAmount when price changes (unless quantity already updated it)
      if (dto.quantity === undefined) {
        updateData.lineAmount = line.quantity * price;
      }
    }
    if (dto.vatPercent !== undefined) {
      updateData.vatPercent = parseFloat(dto.vatPercent);
      // Recalculate priceWithVat if not explicitly provided
      const unitPrice =
        dto.unitPrice !== undefined
          ? parseFloat(dto.unitPrice)
          : line.unitPrice;
      updateData.priceWithVat = unitPrice * (1 + updateData.vatPercent / 100);
    }
    if (dto.priceWithVat !== undefined) {
      updateData.priceWithVat = parseFloat(dto.priceWithVat);
    }
    if (dto.matchedProductId !== undefined) {
      updateData.matchedProductId = dto.matchedProductId;
    }
    // Lo que era 1 ud vale para ese artículo y esa unidad: si cambia uno de
    // los dos, se vuelve a deducir (o a preguntar).
    if (dto.unitBasis !== undefined) {
      updateData.unitBasis = dto.unitBasis;
    } else if (
      (dto.matchedProductId !== undefined &&
        dto.matchedProductId !== line.matchedProductId) ||
      (dto.unit !== undefined && dto.unit !== line.unit)
    ) {
      updateData.unitBasis = null;
    }
    if (dto.warehouseId !== undefined) {
      updateData.warehouseId = dto.warehouseId
        ? await this.resolveAlbaranWarehouse(tenantId, dto.warehouseId)
        : null;
    } else if (
      dto.matchedProductId !== undefined &&
      dto.matchedProductId !== line.matchedProductId
    ) {
      updateData.warehouseId = null;
    }
    if (
      updateData.lineAmount !== undefined &&
      line.totalPrice !== null &&
      line.totalPrice !== undefined
    ) {
      updateData.totalPrice = netAfterGrossChange(
        Number(line.totalPrice),
        Number(line.lineAmount),
        updateData.lineAmount,
      );
    }

    const updated = await this.prisma.albaranLine.update({
      where: { id: lineId },
      data: updateData,
    });

    // Total del papel que salió de las líneas (cuadraba con ellas): se
    // recalcula con la línea corregida. Ver albaran-paper-total-follows-lines.
    const follows = hasPaperTotal(albaran)
      ? paperTotalFollowsLines(albaran)
      : null;
    if (follows) {
      const lines = albaran.lines.map((l) =>
        l.id === lineId ? { ...l, ...updateData } : l,
      );
      await this.prisma.albaran.update({
        where: { id: albaranId },
        data: headerFromLines(lines, follows),
      });
    }

    // Sin total del papel (manual, o un papel que no lo trae), el total del
    // albarán sigue a sus líneas: se ajusta por lo que cambia esta línea.
    if (!hasPaperTotal(albaran) && line.lineStatus !== LineStatus.RECHAZADO) {
      const before = lineTotals(line);
      const after = lineTotals({ ...line, ...updateData });
      const round2 = (n: number) => Math.round(n * 100) / 100;
      const grossDelta = round2(after.gross - before.gross);
      const baseDelta = round2(after.base - before.base);
      const vatDelta = round2(after.vat - before.vat);
      if (grossDelta !== 0 || baseDelta !== 0 || vatDelta !== 0) {
        await this.prisma.albaran.update({
          where: { id: albaranId },
          data: {
            grossAmount: { increment: grossDelta },
            base: { increment: baseDelta },
            vatTotal: { increment: vatDelta },
            total: { increment: round2(baseDelta + vatDelta) },
          },
        });
      }
    }

    await this.stockService.syncReceivedStock(albaranId, tenantId);
    return updated;
  }

  /**
   * Corrige el precio de una línea de un albarán YA confirmado y re-sincroniza
   * lo que la confirmación asentó con el precio erróneo: la oferta del
   * proveedor (vuelve a quedar preferente), el coste plano del artículo, el
   * histórico de precios y el precio recibido del pedido vinculado. No toca
   * stock ni lotes — la corrección es de precio; la cantidad no cambia.
   */
  async correctConfirmedLinePrice(
    albaranId: string,
    lineId: string,
    dto: CorrectAlbaranLinePriceDto,
    tenantId: string,
  ) {
    const albaran = await this.findOne(albaranId, tenantId);

    if (albaran.status !== AlbaranStatus.CONFIRMADO) {
      throw new BadRequestException(
        "Solo se pueden corregir precios de albaranes confirmados",
      );
    }

    const line = albaran.lines.find((l) => l.id === lineId);
    if (!line) {
      throw new NotFoundException("Línea no encontrada");
    }
    if (line.lineStatus !== LineStatus.CONFIRMADO) {
      throw new BadRequestException(
        "Solo se pueden corregir líneas confirmadas",
      );
    }
    if (!line.matchedProductId) {
      throw new BadRequestException(
        "La línea no tiene artículo vinculado: no hay coste que corregir",
      );
    }

    // Se admite 0 o negativo: envases devueltos y abonos van en el albarán
    // como línea con importe ≤ 0.
    const unitPrice = parseFloat(dto.unitPrice);
    if (!Number.isFinite(unitPrice)) {
      throw new BadRequestException("Precio corregido no válido");
    }
    // Neto del papel: null explícito lo limpia; ausente conserva el actual.
    const totalPrice =
      dto.totalPrice === undefined
        ? line.totalPrice
        : dto.totalPrice === null
          ? null
          : parseFloat(dto.totalPrice);
    if (totalPrice !== null && !Number.isFinite(totalPrice)) {
      throw new BadRequestException("Importe neto no válido");
    }

    const quantity = Number(line.quantity);
    // Mismo coste efectivo que asentó la confirmación (albaran-stock.service):
    // el neto del papel si la línea trae descuento; si no, el unitario.
    const effectivePrice = resolveAlbaranLineCost({
      applyDiscountToCost: albaran.applyDiscountToCost,
      quantity,
      unitPrice,
      totalPrice,
      discountPercentage: line.matchedProduct?.discountPercentage,
    });

    const productId = line.matchedProductId;
    const supplierId = albaran.supplierId;

    return this.prisma.$transaction(async (tx) => {
      const updatedLine = await tx.albaranLine.update({
        where: { id: lineId },
        data: {
          unitPrice,
          lineAmount: quantity * unitPrice,
          totalPrice,
        },
      });

      // Totales del albarán: si vienen del papel (OCR) mandan y no se tocan;
      // corregir la línea es lo que la hace cuadrar con ellos. En los
      // manuales no hay papel: se ajustan por la diferencia de esta línea.
      // La línea aporta su neto del papel si lo tiene; si no, qty × precio.
      const oldLineAmount = Number(
        line.lineAmount ?? quantity * Number(line.unitPrice),
      );
      const newLineAmount = quantity * unitPrice;
      const oldBase =
        line.totalPrice !== null ? Number(line.totalPrice) : oldLineAmount;
      const newBase = totalPrice !== null ? totalPrice : newLineAmount;
      const round2 = (n: number) => Math.round(n * 100) / 100;
      const grossDelta = round2(newLineAmount - oldLineAmount);
      const baseDelta = round2(newBase - oldBase);
      const vatDelta = round2(baseDelta * (Number(line.vatPercent) / 100));
      if (!hasPaperTotal(albaran) && (baseDelta !== 0 || grossDelta !== 0)) {
        await tx.albaran.update({
          where: { id: albaranId },
          data: {
            grossAmount: { increment: grossDelta },
            base: { increment: baseDelta },
            vatTotal: { increment: vatDelta },
            total: { increment: round2(baseDelta + vatDelta) },
          },
        });
      }

      await this.resyncCorrectedLineCost(tx, {
        albaranId,
        supplierId,
        purchaseOrderId: albaran.purchaseOrderId,
        productId,
        effectivePrice,
        unitPrice,
        line: {
          quantity,
          unit: line.unit,
          totalPrice,
          unitBasis: line.unitBasis,
        },
        tenantId,
      });

      return updatedLine;
    });
  }

  /**
   * Corrige la cantidad de una línea de un albarán YA confirmado (peso o
   * unidades mal leídos, típico en manuscritos). La confirmación dio entrada a
   * la cantidad vieja: se ajusta la diferencia en stock y lote, y el importe de
   * la línea. El coste solo cambia si se aplica el descuento al coste (neto del
   * papel / cantidad). La cantidad recibida del pedido vinculado no se toca:
   * la conciliación la convirtió a la unidad del pedido al confirmar.
   */
  async correctConfirmedLineQuantity(
    albaranId: string,
    lineId: string,
    dto: CorrectAlbaranLineQuantityDto,
    tenantId: string,
  ) {
    const albaran = await this.findOne(albaranId, tenantId);

    if (albaran.status !== AlbaranStatus.CONFIRMADO) {
      throw new BadRequestException(
        "Solo se pueden corregir cantidades de albaranes confirmados",
      );
    }

    const line = albaran.lines.find((l) => l.id === lineId);
    if (!line) {
      throw new NotFoundException("Línea no encontrada");
    }
    if (line.lineStatus !== LineStatus.CONFIRMADO) {
      throw new BadRequestException(
        "Solo se pueden corregir líneas confirmadas",
      );
    }

    // Negativa se admite (envases devueltos); 0 no: eso es rechazar la línea.
    const quantity = parseFloat(dto.quantity);
    if (!Number.isFinite(quantity) || quantity === 0) {
      throw new BadRequestException("Cantidad no válida");
    }

    const cuinerExport = await this.prisma.cuinerAlbaranExport.findUnique({
      where: { albaranId },
      select: { status: true },
    });
    if (cuinerExport?.status === CuinerExportStatus.ENVIADO) {
      throw new BadRequestException(
        "Este albarán ya está en Cuiner: corrige la cantidad allí",
      );
    }
    if (cuinerExport?.status === CuinerExportStatus.PENDIENTE) {
      throw new BadRequestException(
        "Este albarán está en cola de envío a Cuiner: espera a que termine antes de corregir la cantidad",
      );
    }

    const oldQuantity = Number(line.quantity);
    if (quantity === oldQuantity) {
      return line;
    }
    const unitPrice = Number(line.unitPrice);
    const oldNet = line.totalPrice !== null ? Number(line.totalPrice) : null;
    const newLineAmount = quantity * unitPrice;
    const totalPrice = netAfterGrossChange(
      oldNet,
      Number(line.lineAmount),
      newLineAmount,
    );

    return this.prisma.$transaction(async (tx) => {
      const updatedLine = await tx.albaranLine.update({
        where: { id: lineId },
        data: { quantity, lineAmount: newLineAmount, totalPrice },
      });

      // Totales: con total del papel mandan los del papel, salvo que saliera
      // de las líneas (cuadraba con ellas): entonces se recalcula con la
      // cantidad corregida. Un neto con descuento del papel no cambia con la
      // cantidad; sin descuento, el neto sigue a cantidad × precio.
      const follows = hasPaperTotal(albaran)
        ? paperTotalFollowsLines(albaran)
        : null;
      if (follows) {
        const lines = albaran.lines.map((l) =>
          l.id === lineId
            ? { ...l, quantity, lineAmount: newLineAmount, totalPrice }
            : l,
        );
        await tx.albaran.update({
          where: { id: albaranId },
          data: headerFromLines(lines, follows),
        });
      }
      if (!hasPaperTotal(albaran)) {
        const round2 = (n: number) => Math.round(n * 100) / 100;
        const grossDelta = round2((quantity - oldQuantity) * unitPrice);
        const baseDelta =
          totalPrice !== null ? round2(totalPrice - (oldNet ?? 0)) : grossDelta;
        const vatDelta = round2(baseDelta * (Number(line.vatPercent) / 100));
        if (grossDelta !== 0 || baseDelta !== 0) {
          await tx.albaran.update({
            where: { id: albaranId },
            data: {
              grossAmount: { increment: grossDelta },
              base: { increment: baseDelta },
              vatTotal: { increment: vatDelta },
              total: { increment: round2(baseDelta + vatDelta) },
            },
          });
        }
      }

      await this.stockService.applyQuantityCorrection(
        tx,
        albaran,
        line,
        oldQuantity,
        quantity,
        tenantId,
      );

      // Coste por neto del papel: el neto es fijo, así que el €/unidad cambia.
      const costFor = (qty: number, net: number | null) =>
        resolveAlbaranLineCost({
          applyDiscountToCost: albaran.applyDiscountToCost,
          quantity: qty,
          unitPrice,
          totalPrice: net,
          discountPercentage: line.matchedProduct?.discountPercentage,
        });
      const effectivePrice = costFor(quantity, totalPrice);
      if (
        line.matchedProductId &&
        quantity > 0 &&
        effectivePrice !== costFor(oldQuantity, oldNet)
      ) {
        await this.resyncCorrectedLineCost(tx, {
          albaranId,
          supplierId: albaran.supplierId,
          purchaseOrderId: albaran.purchaseOrderId,
          productId: line.matchedProductId,
          effectivePrice,
          unitPrice,
          line: {
            quantity,
            unit: line.unit,
            totalPrice,
            unitBasis: line.unitBasis,
          },
          tenantId,
        });
      }

      return updatedLine;
    });
  }

  /**
   * Re-sincroniza lo que la confirmación asentó con un coste ya corregido:
   * oferta del proveedor (preferente), coste del artículo, histórico y precio
   * recibido del pedido vinculado. Compartido por las correcciones de precio
   * y de cantidad.
   */
  private async resyncCorrectedLineCost(
    tx: any,
    params: {
      albaranId: string;
      supplierId: string | null;
      purchaseOrderId: string | null;
      productId: string;
      effectivePrice: number;
      unitPrice: number;
      line: {
        quantity: number;
        unit: string | null;
        totalPrice: number | null;
        unitBasis?: LineUnitBasis | null;
      };
      tenantId: string;
    },
  ): Promise<void> {
    const {
      albaranId,
      supplierId,
      purchaseOrderId,
      productId,
      unitPrice,
      line,
      tenantId,
    } = params;

    // Devolución/abono (coste ≤ 0): no es un precio de compra. Solo se
    // corrige el importe de la línea; oferta, coste del artículo,
    // escandallos, histórico y pedido conservan el último precio real.
    if (params.effectivePrice <= 0) {
      return;
    }

    // Misma base que la confirmación: precio del formato, aunque el
    // proveedor facture por litro o por unidad suelta.
    const effectivePrice = await this.stockService.formatPriceForLine(
      tx,
      productId,
      supplierId,
      tenantId,
      { ...line, unitPrice },
      params.effectivePrice,
    );

    if (supplierId) {
      // Reusa el pipeline de la confirmación: upsert de oferta + preferencia
      // + sync del artículo + fila de histórico con traza al albarán.
      await this.productSupplierOffersService.upsertOffer(
        productId,
        supplierId,
        tenantId,
        { purchasePrice: effectivePrice, netPrice: effectivePrice },
        tx,
        albaranId,
        true,
      );
    } else {
      // Albarán sin proveedor (raro): fallback plano, igual que en la
      // confirmación — no existe oferta donde escribir.
      const product = await tx.product.findFirst({
        where: { id: productId, tenantId },
      });
      if (!product) {
        throw new NotFoundException("Artículo no encontrado");
      }
      const currentPrice = Number(product.purchasePrice);
      await tx.product.update({
        where: { id: product.id },
        data: {
          previousPurchasePrice: currentPrice,
          purchasePrice: effectivePrice,
          netPrice: effectivePrice,
        },
      });
      await tx.productPriceHistory.create({
        data: {
          tenantId,
          productId: product.id,
          supplierId: null,
          albaranId,
          previousPrice: currentPrice,
          newPrice: effectivePrice,
          previousUnitSize: product.unitSize,
          newUnitSize: product.unitSize,
        },
      });
    }

    // Pedido vinculado: re-vuelca el precio recibido en su formato de
    // compra (misma conversión que la conciliación: unitPrice × uds/formato).
    if (purchaseOrderId) {
      const product = await tx.product.findFirst({
        where: { id: productId, tenantId },
        select: { unitsPerFormat: true },
      });
      const unitsPerFormat = Math.max(product?.unitsPerFormat ?? 1, 1);
      await tx.purchaseOrderLine.updateMany({
        where: { orderId: purchaseOrderId, productId },
        data: { receivedPrice: unitPrice * unitsPerFormat },
      });
    }
  }

  /**
   * Corrige el tipo de IVA de una línea de un albarán YA confirmado (p. ej. el
   * OCR leyó 10 % donde el papel dice 21 %). El IVA de la línea no interviene
   * en stock, costes, histórico de precios ni conciliación del pedido, así que
   * no hay nada que re-sincronizar. Lo ya enviado (o en cola) a Cuiner no se
   * toca: allí se corrige a mano.
   */
  async correctConfirmedLineVat(
    albaranId: string,
    lineId: string,
    dto: CorrectAlbaranLineVatDto,
    tenantId: string,
  ) {
    const albaran = await this.findOne(albaranId, tenantId);

    if (albaran.status !== AlbaranStatus.CONFIRMADO) {
      throw new BadRequestException(
        "Solo se puede corregir el IVA de albaranes confirmados",
      );
    }

    const line = albaran.lines.find((l) => l.id === lineId);
    if (!line) {
      throw new NotFoundException("Línea no encontrada");
    }

    const vatPercent = parseFloat(dto.vatPercent);
    if (!Number.isFinite(vatPercent) || vatPercent < 0 || vatPercent > 100) {
      throw new BadRequestException("IVA no válido");
    }

    const cuinerExport = await this.prisma.cuinerAlbaranExport.findUnique({
      where: { albaranId },
      select: { status: true },
    });
    if (cuinerExport?.status === CuinerExportStatus.ENVIADO) {
      throw new BadRequestException(
        "Este albarán ya está en Cuiner: corrige el IVA allí",
      );
    }
    if (cuinerExport?.status === CuinerExportStatus.PENDIENTE) {
      throw new BadRequestException(
        "Este albarán está en cola de envío a Cuiner: espera a que termine antes de corregir el IVA",
      );
    }

    return this.prisma.albaranLine.update({
      where: { id: lineId },
      data: {
        vatPercent,
        priceWithVat: Number(line.unitPrice) * (1 + vatPercent / 100),
      },
    });
  }

  /** Assign a product match to a line (user override) */
  async matchLine(
    albaranId: string,
    lineId: string,
    productId: string,
    tenantId: string,
    userId?: string,
  ) {
    const albaran = await this.findOne(albaranId, tenantId);

    const line = albaran.lines.find((l) => l.id === lineId);
    if (!line) {
      throw new NotFoundException("Línea no encontrada");
    }
    this.assertLineLinkEditable(albaran.status, line.lineStatus);

    // Verify product exists and belongs to tenant
    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId },
    });
    if (!product) {
      throw new NotFoundException("Producto no encontrado");
    }

    const updatedLine = await this.prisma.albaranLine.update({
      where: { id: lineId },
      data: {
        matchedProductId: productId,
        matchStatus: "MATCH_ALTO",
        confidence: 1.0,
        // Otro artículo, otro formato y otro sitio: se vuelven a deducir.
        ...(productId !== line.matchedProductId
          ? { unitBasis: null, warehouseId: null }
          : {}),
      },
    });

    // Recuerda esta corrección para el mismo proveedor: la próxima vez que
    // escriba el mismo texto no hará falta repetir el match a mano.
    if (albaran.supplierId) {
      await this.lineMatching.rememberAlias({
        tenantId,
        supplierId: albaran.supplierId,
        description: line.description,
        productId,
        confirmedBy: userId,
      });
    }

    await this.stockService.syncReceivedStock(albaranId, tenantId);
    return updatedLine;
  }

  /**
   * Quita el artículo enlazado a una línea (enlace manual equivocado o
   * auto-match erróneo): la línea vuelve a NUEVO para elegir otro artículo o
   * crearlo, y se olvida el alias aprendido para ese proveedor. Una línea ya
   * marcada ✓ vuelve a pendiente: hay que revisarla de nuevo. La sugerencia
   * se descarta para que no reaparezca el mismo artículo equivocado.
   */
  async unmatchLine(albaranId: string, lineId: string, tenantId: string) {
    const albaran = await this.findOne(albaranId, tenantId);

    const line = albaran.lines.find((l) => l.id === lineId);
    if (!line) {
      throw new NotFoundException("Línea no encontrada");
    }
    if (
      albaran.status === AlbaranStatus.CONFIRMADO ||
      albaran.status === AlbaranStatus.ARCHIVADO
    ) {
      throw new BadRequestException(LINK_LOCKED_MESSAGE);
    }
    if (!line.matchedProductId) {
      return line;
    }

    if (albaran.supplierId) {
      await this.lineMatching.forgetAlias({
        tenantId,
        supplierId: albaran.supplierId,
        description: line.description,
        productId: line.matchedProductId,
      });
    }

    const updated = await this.prisma.albaranLine.update({
      where: { id: lineId },
      data: {
        matchedProductId: null,
        matchStatus: "NUEVO",
        confidence: 0,
        unitBasis: null,
        warehouseId: null,
        suggestedProductId: null,
        suggestionDismissed: true,
        ...(line.lineStatus === LineStatus.CONFIRMADO
          ? { lineStatus: LineStatus.PENDIENTE }
          : {}),
      },
    });
    await this.stockService.syncReceivedStock(albaranId, tenantId);
    return updated;
  }

  /**
   * Una línea ✓ de un albarán confirmado ya dio entrada a stock y precio en
   * su artículo: cambiarle el artículo dejaría esos movimientos en el
   * equivocado. Las rechazadas sí se pueden enlazar (para recuperarlas).
   */
  private assertLineLinkEditable(
    albaranStatus: AlbaranStatus,
    lineStatus: LineStatus,
  ) {
    if (
      (albaranStatus === AlbaranStatus.CONFIRMADO ||
        albaranStatus === AlbaranStatus.ARCHIVADO) &&
      lineStatus === LineStatus.CONFIRMADO
    ) {
      throw new BadRequestException(LINK_LOCKED_MESSAGE);
    }
  }

  /**
   * Discard the auto-suggested product for a line (user says "not this
   * one"). Persiste el descarte: matchAllLines no debe volver a rellenar
   * suggestedProductId para esta línea en un re-match futuro.
   */
  async dismissSuggestion(albaranId: string, lineId: string, tenantId: string) {
    await this.findOne(albaranId, tenantId);

    const line = await this.prisma.albaranLine.findFirst({
      where: { id: lineId, albaranId },
    });
    if (!line) {
      throw new NotFoundException("Línea no encontrada");
    }

    return this.prisma.albaranLine.update({
      where: { id: lineId },
      data: { suggestedProductId: null, suggestionDismissed: true },
    });
  }

  /** Confirm or reject a line */
  async setLineStatus(
    albaranId: string,
    lineId: string,
    status: "CONFIRMADO" | "RECHAZADO",
    tenantId: string,
  ) {
    const albaran = await this.findOne(albaranId, tenantId);

    const line = await this.prisma.albaranLine.findFirst({
      where: { id: lineId, albaranId },
    });
    if (!line) {
      throw new NotFoundException("Línea no encontrada");
    }

    if (status === "CONFIRMADO" && !line.matchedProductId) {
      throw new BadRequestException(
        "No se puede confirmar una línea sin producto asignado",
      );
    }

    const updated = await this.prisma.albaranLine.update({
      where: { id: lineId },
      data: { lineStatus: status },
    });

    // Si el total salió de las líneas (papel sin total, varias fotos, manual),
    // rechazar una línea la quita del total y recuperarla la vuelve a sumar.
    // Un total de pie de verdad no se toca: el aviso «No cuadra» lo explica.
    const follows = paperTotalFollowsLines(albaran);
    if (follows && line.lineStatus !== status) {
      const lines = albaran.lines.map((l) =>
        l.id === lineId ? { ...l, lineStatus: status } : l,
      );
      await this.prisma.albaran.update({
        where: { id: albaranId },
        data: headerFromLines(lines, follows),
      });
    }

    await this.stockService.syncReceivedStock(albaranId, tenantId);
    return updated;
  }

  /** Transition albaran status */
  async updateStatus(id: string, newStatus: AlbaranStatus, tenantId: string) {
    await this.statusService.transitionStatus(id, tenantId, newStatus);
    return this.findOne(id, tenantId);
  }

  /** Delete albaran (only PENDIENTE or REVISADO) */
  async remove(id: string, tenantId: string) {
    let albaran;
    try {
      albaran = await this.findOne(id, tenantId);
    } catch (err) {
      // findOne() usa findFirst, que el middleware de soft-delete filtra por
      // deletedAt = null, así que NO distingue "no existe" de "ya borrado".
      // Hacemos el borrado idempotente: si el albarán ya está en la papelera,
      // respondemos éxito en vez de 404, para que un reintento (timeout de red,
      // doble-clic o pestaña con caché de React Query) no se traduzca en error.
      if (err instanceof NotFoundException) {
        const [existing] = await this.prisma.$queryRaw<
          { deletedAt: Date | null }[]
        >`SELECT "deletedAt" FROM albaranes WHERE id = ${id} AND "tenantId" = ${tenantId} LIMIT 1`;
        if (existing) {
          return { id, alreadyDeleted: true, deletedAt: existing.deletedAt };
        }
      }
      throw err;
    }

    if (
      albaran.status === AlbaranStatus.CONFIRMADO ||
      albaran.status === AlbaranStatus.ARCHIVADO
    ) {
      throw new BadRequestException(
        "No se puede eliminar un albarán confirmado o archivado",
      );
    }

    await this.stockService.releaseReceivedStock(id, tenantId);
    const deleted = await this.prisma.albaran.delete({ where: { id } });
    if (albaran.purchaseOrderId) {
      await this.statusService.syncOrderLink(
        tenantId,
        albaran,
        albaran.purchaseOrderId,
        null,
      );
    }
    return deleted;
  }

  /** Create albaran from OCR upload */
  async createFromUpload(
    files: Express.Multer.File[],
    tenantId: string,
    aiModel?: string,
    aiApiKey?: string,
    purchaseOrderId?: string,
  ) {
    this.logger.log(
      `Creating albaran from upload for tenant ${tenantId} (${files.length} files, AI: ${aiModel || "regex"})`,
    );

    if (!files || files.length === 0) {
      throw new BadRequestException("No file provided");
    }

    // Subida desde el detalle de un pedido: valida que el pedido admita
    // recepción y usa su proveedor como respaldo si el OCR no matchea uno.
    let purchaseOrder: { id: string; supplierId: string } | null = null;
    if (purchaseOrderId) {
      purchaseOrder = await this.prisma.purchaseOrder.findFirst({
        where: {
          id: purchaseOrderId,
          tenantId,
          status: {
            in: [
              PurchaseOrderStatus.ENVIADO,
              PurchaseOrderStatus.RECIBIDO_PARCIAL,
            ],
          },
        },
        select: { id: true, supplierId: true },
      });
      if (!purchaseOrder) {
        throw new BadRequestException(
          "El pedido de compra no existe o no está en un estado que admita recepción",
        );
      }
    }

    try {
      // 1. Resolver motor IA + API key: prioriza lo que envíe el cliente
      //    (backward compat con localStorage) y, si no trae nada, usa la config
      //    guardada del tenant (multi-device: un móvil sin key usa la IA igual).
      const { aiModel: effModel, aiApiKey: effKey } =
        await this.ocrConfigService.resolveForUpload(tenantId, {
          aiModel,
          aiApiKey,
        });

      // 2. Process every file via Python OCR microservice (secuencial: el
      //    microservicio es un proceso único con timeouts de 120s/request,
      //    paralelizar no aporta nada para el caso típico de 2-3 hojas).
      //    Un fallo de un archivo se captura localmente y no debe tirar todo
      //    el upload al fallback vacío si al menos uno tuvo éxito — es
      //    justo el bug que se corrige aquí (antes solo se usaba files[0]
      //    y el resto se descartaba en silencio).
      const successfulDocuments: Array<{ filename: string; document: any }> =
        [];
      const failedFiles: Array<{ filename: string; reason: string }> = [];

      for (const uploadedFile of files) {
        try {
          const ocrResult = await this.pythonOcrService.processImage(
            uploadedFile.buffer,
            uploadedFile.originalname,
            uploadedFile.mimetype,
            effModel,
            effKey,
          );
          if (ocrResult.success && ocrResult.document) {
            successfulDocuments.push({
              filename: uploadedFile.originalname,
              document: ocrResult.document,
            });
          } else {
            failedFiles.push({
              filename: uploadedFile.originalname,
              reason: ocrResult.error || "OCR sin éxito",
            });
          }
        } catch (err: any) {
          failedFiles.push({
            filename: uploadedFile.originalname,
            reason: err.message,
          });
        }
      }

      if (successfulDocuments.length === 0) {
        throw new Error(
          `OCR falló en los ${files.length} archivo(s): ` +
            failedFiles.map((f) => `${f.filename} (${f.reason})`).join(", "),
        );
      }

      const document = this.mergeOcrDocuments(successfulDocuments);
      const extractedProducts = document.products || [];

      this.logger.log(
        `OCR result: supplier="${document.supplier_name || "N/A"}", ` +
          `products=${extractedProducts.length}, confidence=${((document.confidence || 0) * 100).toFixed(1)}%, ` +
          `files=${successfulDocuments.length}/${files.length} OK` +
          (failedFiles.length > 0
            ? `, fallos=${failedFiles.map((f) => f.filename).join(", ")}`
            : ""),
      );

      // 2. Match supplier from OCR-detected data
      const supplierMatch = await this.supplierMatching.matchSupplier({
        cifNif: document.supplier_cif || document.cif_code,
        name: document.supplier_name,
        tenantId,
      });

      // 2a. Auto-fill supplier data from OCR (address, phone, email, sanitary registry)
      if (supplierMatch.supplierId) {
        await this.supplierMatching.enrichSupplierFromOcr(
          supplierMatch.supplierId,
          {
            legalName: document.supplier_name,
            address: document.supplier_address,
            phone: document.supplier_phone,
            email: document.supplier_email,
            sanitaryRegistry: document.supplier_sanitary_registry,
          },
        );
      }

      // Registrar el modelo que hizo la extracción (se muestra en la UI)
      if ((document as any).extraction_method === "ai" && aiModel) {
        (document as any).extraction_model = aiModel;
      }

      // Si el OCR no matchea proveedor, el del pedido de origen es mejor
      // dato que dejarlo vacío: ya sabemos a quién se le compró.
      const supplierId =
        supplierMatch.supplierId ?? purchaseOrder?.supplierId ?? null;
      const albaranDate = document.document_date
        ? new Date(document.document_date)
        : new Date();
      // Subido fuera del pedido: se vincula solo si el proveedor tiene un
      // único pedido pendiente de recibir; con varios, se elige a mano.
      const linkedOrderId =
        purchaseOrder?.id ??
        (supplierId
          ? await this.statusService.findSingleOpenOrder(
              tenantId,
              supplierId,
              albaranDate,
            )
          : null);

      // 3. Create albaran with lines
      const internalNumber =
        await this.numberService.generateInternalNumber(tenantId);
      // Sin base del papel, la de las líneas leídas (misma cuenta que al mostrarla).
      const fromLines = baseAndGrossFromLines(
        extractedProducts.map((product: any) => ({
          quantity: product.quantity || 0,
          unitPrice: product.unit_price || 0,
          vatPercent: product.vat_percent ?? 10,
          totalPrice: product.total_price ?? null,
        })),
      );
      const albaran = await this.prisma.albaran.create({
        data: {
          tenantId,
          internalNumber,
          warehouseId: await resolveDefaultWarehouseId(this.prisma, tenantId),
          supplierId,
          purchaseOrderId: linkedOrderId,
          albaranNumber: document.document_number || `OCR-${Date.now()}`,
          date: albaranDate,
          grossAmount: document.gross_amount || fromLines.gross,
          base: document.tax_base || fromLines.base,
          vatTotal: document.vat_total ?? 0,
          vatBreakdown: document.vat_breakdown ?? undefined,
          total: document.total_amount || 0,
          ocrRawData: document as any,
          notes:
            // La confianza solo es una medida real cuando leyó EasyOCR; la IA
            // no devuelve ninguna, así que no se muestra un porcentaje inventado
            ((document as any).extraction_method === "ai"
              ? "Leído de la foto"
              : `Leído de la foto con la lectura básica: revisa las líneas (seguridad ${((document.confidence || 0) * 100).toFixed(0)} %)`) +
            (failedFiles.length > 0
              ? ` Aviso: ${failedFiles.length} de ${files.length} archivo(s) no se pudieron procesar (${failedFiles.map((f) => `${f.filename}: ${f.reason}`).join("; ")}). Revisa si faltan líneas.`
              : ""),
          lines: {
            // lineOrder preserva el orden del documento: createdAt no sirve de
            // desempate (create anidado = misma transacción = mismo now() para
            // todas las líneas), y el matching en segundo plano reordena
            // físicamente las filas al hacer UPDATE por línea.
            create: extractedProducts.map((product: any, index: number) => ({
              articleNumber: product.article_number || null,
              lot: product.lot || null,
              description: product.name || product.description || "",
              quantity: product.quantity || 0,
              unit: product.unit || "ud",
              unitPrice: product.unit_price || 0,
              vatPercent: product.vat_percent ?? 10,
              priceWithVat: product.price_with_vat ?? null,
              // Importe neto leído del papel por el OCR (sin IVA, con descuento).
              // El OCR puede traer qty/unit_price que no cuadran con este total
              // cuando hay un descuento; el papel manda para mostrar el neto.
              totalPrice: product.total_price ?? null,
              lineAmount: (product.quantity || 0) * (product.unit_price || 0),
              lineOrder: index,
            })),
          },
        },
        include: { lines: true, supplier: true },
      });

      // 4. Run line matching antes de responder: el resumen que se muestra
      // justo tras subir el archivo (subir/page.tsx) lee matchStatus/confidence
      // de esta respuesta, así que si corriera en background (como antes)
      // esos campos saldrían vacíos y el badge mostraría siempre "Nuevo".
      await this.lineMatching
        .matchAllLines(albaran.id, tenantId)
        .catch((err) => {
          this.logger.error(
            `Line matching failed for albaran ${albaran.id}: ${err.message}`,
          );
        });

      // Pudo marcarse como recibida mientras se reconocían las líneas.
      await this.stockService.syncReceivedStock(albaran.id, tenantId);

      const matchedAlbaran = await this.prisma.albaran.findFirst({
        where: { id: albaran.id, tenantId },
        include: { lines: true, supplier: true },
      });

      this.logger.log(
        `Albaran created from upload: ${albaran.id} with ${albaran.lines.length} lines`,
      );

      return matchedAlbaran ?? albaran;
    } catch (error) {
      this.logger.error(
        `Failed to create albaran from upload: ${error.message}`,
      );

      // Create a pending albaran with minimal data as fallback
      const internalNumber =
        await this.numberService.generateInternalNumber(tenantId);
      const albaran = await this.prisma.albaran.create({
        data: {
          tenantId,
          internalNumber,
          warehouseId: await resolveDefaultWarehouseId(this.prisma, tenantId),
          supplierId: purchaseOrder?.supplierId,
          purchaseOrderId: purchaseOrder?.id,
          albaranNumber: `FALLBACK-${Date.now()}`,
          date: new Date(),
          base: 0,
          vatTotal: 0,
          total: 0,
          notes: `Error en OCR: ${error.message}. Requiere revisión manual.`,
          status: AlbaranStatus.PENDIENTE,
        },
        include: { lines: true },
      });

      this.logger.warn(
        `Created fallback albaran ${albaran.id} due to OCR failure`,
      );
      return albaran;
    }
  }

  /**
   * Fusiona los documentos OCR de varios archivos (p.ej. las hojas 1 y 2 de
   * un mismo albarán de papel) en un único documento: productos concatenados
   * en orden de subida, campos de cabecera con "primer valor no vacío gana"
   * (no se asume que la cabecera esté siempre en la primera hoja), confianza
   * media, y raw_text concatenado (solo lo trae el fallback EasyOCR+regex;
   * con IA va vacío). Con un solo documento de entrada, el resultado es
   * observacionalmente idéntico al documento original (no-regresión).
   */
  private mergeOcrDocuments(
    successfulDocuments: Array<{ filename: string; document: any }>,
  ): any {
    const merged: any = { ...successfulDocuments[0].document };

    merged.products = successfulDocuments.flatMap(
      (d) => d.document.products || [],
    );

    const headerFields = [
      "supplier_name",
      "supplier_cif",
      "cif_code",
      "supplier_address",
      "supplier_phone",
      "supplier_email",
      "supplier_sanitary_registry",
      "document_number",
      "document_date",
    ];
    for (const field of headerFields) {
      if (!merged[field]) {
        const withValue = successfulDocuments.find((d) => d.document[field]);
        if (withValue) {
          merged[field] = withValue.document[field];
        }
      }
    }

    // El pie (totales e IVA) va en la ÚLTIMA hoja: la primera solo trae un
    // «suma y sigue» o nada, y en ese caso el OCR rellena total_amount con la
    // suma de sus propias líneas (Makro 9-255655153: 61,88 en vez de 426,10).
    const footerFields = [
      "gross_amount",
      "tax_base",
      "vat_total",
      "vat_breakdown",
      "total_amount",
    ];
    for (const field of footerFields) {
      const withValue = [...successfulDocuments]
        .reverse()
        .find((d) => d.document[field]);
      merged[field] = withValue ? withValue.document[field] : merged[field];
    }

    // Si ninguna foto trae un pie propio no son hojas de un mismo documento
    // sino papeles distintos (impreso y nota a mano): el total es la suma de
    // todas las líneas, no el de la última foto.
    const totalsFromAllLines = multiPhotoTotalsFromLines(
      successfulDocuments.map((d) => d.document),
    );
    if (totalsFromAllLines) {
      Object.assign(merged, totalsFromAllLines);
      merged.vat_breakdown = null;
    }

    const confidences = successfulDocuments.map(
      (d) => d.document.confidence || 0,
    );
    merged.confidence =
      confidences.reduce((sum, c) => sum + c, 0) / confidences.length;

    merged.raw_text = successfulDocuments
      .map((d) => d.document.raw_text || "")
      .filter(Boolean)
      .join("\n\n--- página siguiente ---\n\n");

    return merged;
  }

  /**
   * Add a manual line to an existing albarán.
   * Only allowed when albarán is PENDIENTE or REVISADO.
   */
  async addLine(albaranId: string, dto: any, tenantId: string) {
    const albaran = await this.prisma.albaran.findFirst({
      where: { id: albaranId, tenantId },
      include: { lines: true, supplier: true },
    });

    if (!albaran) {
      throw new NotFoundException("Albarán no encontrado");
    }

    if (albaran.status === "CONFIRMADO") {
      return this.addLineToConfirmed(albaran, dto, tenantId);
    }

    if (albaran.status !== "PENDIENTE" && albaran.status !== "REVISADO") {
      throw new BadRequestException(
        "No se pueden añadir líneas a un albarán archivado",
      );
    }

    const quantity = Number(dto.quantity) || 0;
    const unitPrice = Number(dto.unitPrice) || 0;
    const vatPercent = Number(dto.vatPercent) || 10;
    const lineAmount = quantity * unitPrice;

    // Artículo elegido al añadir la línea (p. ej. desde el aviso «ya existe»):
    // nace vinculada, como si se hubiera emparejado a mano. Sigue PENDIENTE
    // de revisión igual que el resto de líneas del albarán sin confirmar.
    let matchedProductId: string | null = null;
    if (dto.matchedProductId) {
      const product = await this.prisma.product.findFirst({
        where: { id: dto.matchedProductId, tenantId },
        select: { id: true },
      });
      if (!product) {
        throw new NotFoundException("Artículo no encontrado");
      }
      matchedProductId = product.id;
    }

    const line = await this.prisma.albaranLine.create({
      data: {
        albaranId,
        description: dto.description,
        quantity,
        unit: dto.unit || "kilo",
        unitPrice,
        vatPercent,
        lineAmount,
        articleNumber: dto.articleNumber || null,
        lot: dto.lot || null,
        ...(matchedProductId
          ? { matchedProductId, matchStatus: "MATCH_ALTO", confidence: 1.0 }
          : {}),
        // Añadida al final del documento, detrás de las líneas existentes
        lineOrder: albaran.lines.length,
      },
    });

    await this.addLineToTotals(this.prisma, albaran, lineAmount, vatPercent);
    await this.stockService.syncReceivedStock(albaranId, tenantId);

    return { success: true, data: line };
  }

  /**
   * Añade una línea a un albarán YA confirmado (típico: una tasa o cargo que
   * el OCR no leyó por venir cortado en la foto). La línea nace confirmada y
   * con artículo vinculado —no hay revisión pendiente sobre un documento
   * asentado— y en la misma transacción se asientan sus efectos (oferta,
   * histórico, lote, movimiento y stock, lo que aplique según el artículo).
   * Si el albarán trae total del papel, ese total no se toca: ya incluía la
   * línea que faltaba y añadirla es lo que hace cuadrar las líneas con él.
   * En los manuales no hay papel y los totales suman la línea nueva.
   * La conciliación del pedido vinculado no se re-ejecuta: una línea que no
   * estaba en el papel al confirmar no pertenece a ninguna línea del pedido.
   */
  private async addLineToConfirmed(albaran: any, dto: any, tenantId: string) {
    if (!dto.matchedProductId) {
      throw new BadRequestException(
        "Para añadir una línea a un albarán confirmado debes elegir el artículo: la línea se asienta al crearla",
      );
    }

    const product = await this.prisma.product.findFirst({
      where: { id: dto.matchedProductId, tenantId },
    });
    if (!product) {
      throw new NotFoundException("Artículo no encontrado");
    }

    // Si el albarán ya salió (o está saliendo) hacia Cuiner, la línea hay que
    // apuntarla allí: añadirla aquí descuadraría el documento enviado.
    const cuinerExport = await this.prisma.cuinerAlbaranExport.findUnique({
      where: { albaranId: albaran.id },
      select: { status: true },
    });
    if (cuinerExport?.status === CuinerExportStatus.ENVIADO) {
      throw new BadRequestException(
        "Este albarán ya está en Cuiner: añade la línea allí",
      );
    }
    if (cuinerExport?.status === CuinerExportStatus.PENDIENTE) {
      throw new BadRequestException(
        "Este albarán está en cola de envío a Cuiner: espera a que termine antes de añadir la línea",
      );
    }

    const quantity = Number(dto.quantity) || 0;
    const unitPrice = Number(dto.unitPrice) || 0;
    const vatPercent = Number(dto.vatPercent) || 10;
    const lineAmount = quantity * unitPrice;

    return this.prisma.$transaction(async (tx) => {
      const line = await tx.albaranLine.create({
        data: {
          albaranId: albaran.id,
          description: dto.description,
          quantity,
          unit: dto.unit || "kilo",
          unitPrice,
          vatPercent,
          lineAmount,
          articleNumber: dto.articleNumber || null,
          lot: dto.lot || null,
          lineOrder: albaran.lines.length,
          // Nace asentada: mismo resultado que si el OCR la hubiera leído y
          // se hubiera confirmado con el resto.
          lineStatus: LineStatus.CONFIRMADO,
          matchedProductId: product.id,
          matchStatus: "MATCH_ALTO",
          confidence: 1.0,
        },
      });

      await this.addLineToTotals(tx, albaran, lineAmount, vatPercent);

      await this.stockService.processAddedLine(tx, albaran, line, tenantId);

      return { success: true, data: line };
    });
  }

  /**
   * Totales del albarán al añadir una línea a mano. Si el albarán trae total
   * del papel, no se tocan: ese total ya incluía la línea que faltaba (un
   * punto verde o una tasa que el OCR no leyó) y añadirla es lo que hace
   * cuadrar las líneas con él. Recalcularlos desde las líneas con cantidad ×
   * precio pisaba el total del papel e ignoraba los netos con descuento.
   * En los manuales no hay papel y los totales suman la línea nueva.
   */
  private async addLineToTotals(
    client: any,
    albaran: { id: string; ocrRawData?: unknown },
    lineAmount: number,
    vatPercent: number,
  ): Promise<void> {
    if (hasPaperTotal(albaran)) {
      return;
    }
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const vatDelta = round2(lineAmount * (vatPercent / 100));
    await client.albaran.update({
      where: { id: albaran.id },
      data: {
        grossAmount: { increment: round2(lineAmount) },
        base: { increment: round2(lineAmount) },
        vatTotal: { increment: vatDelta },
        total: { increment: round2(lineAmount + vatDelta) },
      },
    });
  }
}
