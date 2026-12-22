import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import { resolveAlbaranLineCost } from "../../common/utils/albaran-line-cost.util";
import { getUnitMeta } from "../../common/utils/product-costing.util";
import {
  ALREADY_IN_STOCK_UNIT,
  LineUnitBasisChoice,
  ReferenceQuantity,
  STOCK_UNIT_PRODUCT_FIELDS,
  StockUnitProduct,
  toReferenceQuantity,
} from "../../common/utils/stock-units.util";
import { ConfirmStockUnitsDto } from "./dto/almacenes.dto";
import { STOCK_RAW } from "../../common/utils/stock-state.util";

/** «3x5 l», «5x30 und»: varias unidades; el grupo 2 es otro recuento si no es peso. */
const MULTIPLIED_FORMAT =
  /\b([2-9]|\d{2,})\s*x\s*(\d+(?:[.,]\d+)?)\s*([a-z]*)/i;
/** «Caja 24», «pack 6», «C/12»: el número cuenta unidades salvo que sea un peso. */
const COUNTED_FORMAT =
  /(?:caja|pack|bandeja|garrafa|saco|c\/)\s*(\d+(?:[.,]\d+)?)\s*([a-z]*)/i;

const isMeasureWord = (word: string) => {
  const meta = getUnitMeta(word);
  return !!meta && meta.category !== "unidad";
};

/**
 * Cuántas unidades anuncia el nombre del formato: 24 en «Caja 24 u», 150 en
 * «Caja 5x30 und», 5 en «Caja 5x1 kg»; null en «Saco 5KG», que es un peso.
 */
export function unitsInFormatName(format: string | null | undefined) {
  const text = format ?? "";
  const multiplied = MULTIPLIED_FORMAT.exec(text);
  if (multiplied) {
    const inner = Number(multiplied[2].replace(",", "."));
    const innerIsCount = getUnitMeta(multiplied[3])?.category === "unidad";
    return Number(multiplied[1]) * (innerIsCount ? inner : 1);
  }
  const counted = COUNTED_FORMAT.exec(text);
  if (!counted || isMeasureWord(counted[2])) {
    return null;
  }
  const units = Number(counted[1].replace(",", "."));
  return Number.isInteger(units) && units > 1 ? units : null;
}

/** Id del albarán en el motivo del movimiento: «… (id)» o «… [id]». */
const ALBARAN_ID_IN_REASON = /[([](c[a-z0-9]{20,})[)\]]/;

const round4 = (n: number) => Math.round(n * 10000) / 10000;

type Movement = {
  productId: string;
  reason: string | null;
  warehouseId: string | null;
  type: string;
  quantity: number;
  unit: string;
  originalQuantity: number | null;
  originalUnit: string | null;
  unitUncertain: boolean;
  createdAt: Date;
};

export interface StockUnitReviewRow {
  stockId: string;
  warehouseName: string;
  quantity: number;
  /** Cantidad propuesta en la unidad de referencia; null si no se puede calcular. */
  proposal: number | null;
  /** Si no se sabe si eran formatos o unidades sueltas: las dos cuentas. */
  options: { label: string; quantity: number }[];
}

export interface StockUnitReviewItem {
  productId: string;
  name: string;
  purchaseFormat: string;
  referenceUnit: string;
  unitsPerFormat: number;
  referenceUnitSize: number;
  unitSize: number;
  reasons: string[];
  rows: StockUnitReviewRow[];
}

type AlbaranLinePrice = {
  quantity: number;
  unitPrice: number;
  totalPrice: number | null;
  unitBasis: LineUnitBasisChoice | null;
};

type ReviewProduct = StockUnitProduct & { discountPercentage?: number | null };

/** Lo que decía el documento, antes de convertir. */
const documentEntry = (m: Movement) =>
  // Antes de la conversión el movimiento guardaba la cantidad tal cual (sin
  // original); después, ya convertida y con el original aparte.
  m.originalUnit === null
    ? { quantity: m.quantity, unit: m.unit }
    : { quantity: m.originalQuantity ?? m.quantity, unit: m.originalUnit };

/**
 * Convierte con el precio de la línea. La ficha puede guardar el precio con el
 * descuento o la tarifa, así que se prueban los dos; si se contradicen, no se
 * elige ninguno y la línea queda en duda.
 */
function convertWithLine(
  product: ReviewProduct,
  quantity: number,
  unit: string,
  line: AlbaranLinePrice | null,
): ReferenceQuantity {
  if (!line) {
    return toReferenceQuantity(product, quantity, unit);
  }
  const net = resolveAlbaranLineCost({
    applyDiscountToCost: true,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    totalPrice: line.totalPrice,
    discountPercentage: product.discountPercentage,
  });
  const [byNet, byGross] = [net, line.unitPrice].map((price) =>
    toReferenceQuantity(product, quantity, unit, price, line.unitBasis),
  );
  if (byNet.certain && byGross.certain && byNet.quantity !== byGross.quantity) {
    return toReferenceQuantity(product, quantity, unit);
  }
  return byNet.certain ? byNet : byGross;
}

/** Signo con que un movimiento cambia el stock. */
const signed = (m: { type: string }, quantity: number) =>
  m.type === "EXIT" ? -quantity : quantity;

/**
 * Revisión de unidades del stock. El stock se guarda en la unidad de
 * referencia del artículo (kg, L, ud), pero hasta la conversión los albaranes
 * sumaban la cantidad tal cual venía («4 unidad» de una bolsa de 0,5 kg sumaba
 * 4 a un artículo en kilos). Aquí se listan los artículos cuyo stock tiene
 * movimientos dudosos y se propone la cantidad corregida; el usuario la
 * confirma, pone otra o abre la ficha. Sigue sirviendo después: los
 * movimientos nuevos que no se pudieron convertir con seguridad
 * (`unitUncertain`) vuelven a sacar el artículo aquí.
 */
@Injectable()
export class StockUnitReviewService {
  constructor(private readonly prisma: PrismaService) {}

  async count(tenantId: string) {
    return { count: (await this.list(tenantId)).length };
  }

  async list(tenantId: string): Promise<StockUnitReviewItem[]> {
    const products = await this.prisma.product.findMany({
      where: { tenantId, tracksInventory: true },
      select: {
        id: true,
        name: true,
        ...STOCK_UNIT_PRODUCT_FIELDS,
        discountPercentage: true,
        stocks: {
          // El limpio nace ya en la unidad de referencia: solo se revisa el sucio.
          where: {
            quantity: { not: 0 },
            state: STOCK_RAW,
            OR: [{ warehouseId: null }, { warehouse: { deletedAt: null } }],
          },
          select: {
            id: true,
            warehouseId: true,
            quantity: true,
            unitsReviewedAt: true,
            warehouse: { select: { name: true } },
          },
        },
      },
      orderBy: { name: "asc" },
    });
    const withStock = products.filter((p) => p.stocks.length > 0);
    if (withStock.length === 0) {
      return [];
    }
    const ids = withStock.map((p) => p.id);

    const [movements, inventories] = await Promise.all([
      this.prisma.stockMovement.findMany({
        where: { productId: { in: ids }, state: STOCK_RAW },
        select: {
          productId: true,
          reason: true,
          warehouseId: true,
          type: true,
          quantity: true,
          unit: true,
          originalQuantity: true,
          originalUnit: true,
          unitUncertain: true,
          createdAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      // Un inventario cerrado fija la cantidad de lo que contó: lo anterior
      // ya no cuenta para la revisión.
      this.prisma.inventory.findMany({
        where: { tenantId, status: "COMPLETED", completedAt: { not: null } },
        select: {
          warehouseId: true,
          completedAt: true,
          items: { select: { productId: true } },
        },
      }),
    ]);

    // El movimiento no guarda el precio, pero su línea de albarán sí: dice si
    // «unidad» era una caja o una suelta.
    const albaranIds = [
      ...new Set(
        movements
          .filter((m) => m.originalUnit === null || m.unitUncertain)
          .map((m) => ALBARAN_ID_IN_REASON.exec(m.reason ?? "")?.[1])
          .filter((id): id is string => !!id),
      ),
    ];
    const lines = albaranIds.length
      ? await this.prisma.albaranLine.findMany({
          where: {
            albaranId: { in: albaranIds },
            matchedProductId: { in: ids },
          },
          select: {
            albaranId: true,
            matchedProductId: true,
            quantity: true,
            unitPrice: true,
            totalPrice: true,
            unitBasis: true,
          },
        })
      : [];
    const linesOf = new Map<string, typeof lines>();
    for (const l of lines) {
      const key = `${l.albaranId}:${l.matchedProductId}`;
      linesOf.set(key, [...(linesOf.get(key) ?? []), l]);
    }
    const lineOf = (m: Movement): AlbaranLinePrice | null => {
      const albaranId = ALBARAN_ID_IN_REASON.exec(m.reason ?? "")?.[1];
      const candidates = albaranId
        ? (linesOf.get(`${albaranId}:${m.productId}`) ?? [])
        : [];
      const quantity = Math.abs(documentEntry(m).quantity);
      return (
        candidates.find((l) => Math.abs(l.quantity) === quantity) ??
        candidates[0] ??
        null
      );
    };

    const resetAt = new Map<string, Date>();
    for (const inv of inventories) {
      for (const item of inv.items) {
        const key = `${item.productId}@${inv.warehouseId}`;
        const prev = resetAt.get(key);
        if (!prev || inv.completedAt! > prev) {
          resetAt.set(key, inv.completedAt!);
        }
      }
    }
    const byRow = new Map<string, Movement[]>();
    for (const m of movements) {
      const key = `${m.productId}@${m.warehouseId}`;
      const list = byRow.get(key) ?? [];
      list.push(m);
      byRow.set(key, list);
    }

    const items: StockUnitReviewItem[] = [];
    for (const p of withStock) {
      const reasons = new Set<string>();
      const rows: StockUnitReviewRow[] = [];
      const pending: Movement[] = [];
      for (const stock of p.stocks) {
        const key = `${p.id}@${stock.warehouseId}`;
        const reset = [resetAt.get(key), stock.unitsReviewedAt]
          .filter((d): d is Date => !!d)
          .reduce<Date | null>((a, b) => (!a || b > a ? b : a), null);
        const window = (byRow.get(key) ?? []).filter(
          (m) => !reset || m.createdAt > reset,
        );
        pending.push(...window);
        const row = this.reviewRow(p, stock, window, reasons, lineOf);
        if (row) {
          rows.push(row);
        }
      }

      const fichaDoubt = this.fichaDoubt(p, pending);
      if (fichaDoubt) {
        reasons.add(fichaDoubt);
        // Con la ficha mal, cualquier cuenta saldría mal: primero la ficha.
        for (const row of rows) {
          row.proposal = null;
          row.options = [];
        }
      }
      if (rows.length === 0 && !fichaDoubt) {
        continue;
      }
      items.push({
        productId: p.id,
        name: p.name,
        purchaseFormat: p.purchaseFormat ?? "",
        referenceUnit: p.referenceUnit ?? "",
        unitsPerFormat: p.unitsPerFormat ?? 1,
        referenceUnitSize: p.referenceUnitSize ?? 1,
        unitSize: p.unitSize ?? 1,
        reasons: [...reasons],
        rows:
          rows.length > 0
            ? rows
            : p.stocks.map((s) => ({
                stockId: s.id,
                warehouseName: s.warehouse?.name ?? "Sin almacén",
                quantity: s.quantity,
                proposal: null,
                options: [],
              })),
      });
    }
    return items;
  }

  /**
   * Ficha que no cuadra y que falsearía la conversión de lo que ha entrado:
   * formato de varias unidades contado como 1 («Caja 3x5 l» con 1 unidad), o
   * artículo por unidades con un tamaño de unidad distinto de 1. Lo que entró
   * pesado no depende de la ficha, y lo ya contado o revisado tampoco.
   */
  private fichaDoubt(p: StockUnitProduct, pending: Movement[]): string | null {
    const byFormat = pending
      .filter((m) => m.originalUnit !== ALREADY_IN_STOCK_UNIT)
      .map(documentEntry)
      .filter((e) => toReferenceQuantity(p, 1, e.unit).rule === "format");
    if (byFormat.length === 0) {
      return null;
    }
    const unitsInName =
      (p.unitsPerFormat ?? 1) <= 1 ? unitsInFormatName(p.purchaseFormat) : null;
    if (
      unitsInName !== null &&
      !this.countsLooseUnits(p, unitsInName, byFormat)
    ) {
      return `El formato «${p.purchaseFormat}» cuenta como 1 unidad: corrige en la ficha cuántas unidades lleva y vuelve aquí`;
    }
    const ref = (p.referenceUnit ?? "").trim().toLowerCase();
    const perUnit = p.referenceUnitSize ?? 1;
    if (["unidad", "ud", "und", "unidades"].includes(ref) && perUnit !== 1) {
      return `Va por unidades pero cada unidad figura como ${String(perUnit).replace(".", ",")}: corrige la unidad de referencia en la ficha (¿kilo?) y vuelve aquí`;
    }
    return null;
  }

  /**
   * «Caja 12 und» comprada siempre de 12 en 12: el albarán ya cuenta unidades
   * sueltas y la ficha está bien. En un artículo de kilo o litro solo vale si
   * la ficha dice cuánto pesa cada una: con el tamaño a 1 puede estar sin poner.
   */
  private countsLooseUnits(
    p: StockUnitProduct,
    unitsInName: number,
    entries: { quantity: number }[],
  ): boolean {
    const sizeIsKnown =
      getUnitMeta(p.referenceUnit)?.category === "unidad" ||
      (p.referenceUnitSize ?? 1) !== 1;
    return sizeIsKnown && entries.every((e) => e.quantity % unitsInName === 0);
  }

  /**
   * Una fila de stock (artículo en un almacén): si desde la última revisión o
   * inventario entró algo en una unidad que no era la de referencia, propone
   * la cantidad corrigiendo solo esos movimientos.
   */
  private reviewRow(
    product: ReviewProduct,
    stock: {
      id: string;
      quantity: number;
      warehouse: { name: string } | null;
    },
    window: Movement[],
    reasons: Set<string>,
    lineOf: (m: Movement) => AlbaranLinePrice | null,
  ): StockUnitReviewRow | null {
    const unitsPerFormat = Math.max(product.unitsPerFormat ?? 1, 1);
    const perUnit =
      product.referenceUnitSize && product.referenceUnitSize > 0
        ? product.referenceUnitSize
        : 1;
    let asFormats = stock.quantity;
    let asSingles = stock.quantity;
    let ambiguous = false;
    let unconvertible = false;
    let doubtful = false;
    const seen: string[] = [];

    for (const m of window) {
      const legacy = m.originalUnit === null;
      if (!legacy && !m.unitUncertain) {
        continue;
      }
      const { quantity: raw, unit } = documentEntry(m);
      const ref = convertWithLine(product, raw, unit, lineOf(m));
      const isAmbiguous =
        !ref.certain && ref.rule === "format" && unitsPerFormat > 1;
      const needsReview = !ref.certain || ref.quantity !== m.quantity;
      if (!needsReview) {
        continue;
      }
      doubtful = true;
      if (seen.length < 4) {
        seen.push(`«${raw} ${unit}»`);
      }
      const stored = m.quantity;
      if (ref.rule === "unconverted") {
        unconvertible = true;
        reasons.add(
          `«${unit}» no se puede pasar a ${product.referenceUnit}: pon la cantidad a mano`,
        );
        continue;
      }
      asFormats += signed(m, ref.quantity - stored);
      asSingles += signed(
        m,
        (isAmbiguous ? round4(raw * perUnit) : ref.quantity) - stored,
      );
      if (isAmbiguous) {
        ambiguous = true;
      }
    }
    if (!doubtful) {
      return null;
    }
    reasons.add(`Los albaranes o movimientos pusieron ${seen.join(", ")}`);
    const formatLabel = product.purchaseFormat
      ? `«${product.purchaseFormat}» de ${unitsPerFormat}`
      : `formatos de ${unitsPerFormat}`;
    if (ambiguous) {
      reasons.add(`No se sabe si eran ${formatLabel} o unidades sueltas`);
    }

    return {
      stockId: stock.id,
      warehouseName: stock.warehouse?.name ?? "Sin almacén",
      quantity: stock.quantity,
      proposal: unconvertible || ambiguous ? null : round4(asFormats),
      options:
        ambiguous && !unconvertible
          ? [
              { label: `Eran ${formatLabel}`, quantity: round4(asFormats) },
              { label: "Eran unidades sueltas", quantity: round4(asSingles) },
            ]
          : [],
    };
  }

  /**
   * Confirma la cantidad de cada almacén del artículo, ya en su unidad de
   * referencia. Cada cambio queda como ajuste en Movimientos con la cantidad
   * de antes, y la fila sale de la revisión hasta que entre algo dudoso.
   */
  async confirm(
    tenantId: string,
    productId: string,
    dto: ConfirmStockUnitsDto,
  ) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId },
      select: { id: true, referenceUnit: true },
    });
    if (!product) {
      throw new NotFoundException("Artículo no encontrado");
    }
    if (dto.rows.length === 0) {
      throw new BadRequestException("No hay cantidades que confirmar");
    }

    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      let changed = 0;
      for (const row of dto.rows) {
        const stock = await tx.stock.findFirst({
          where: { id: row.stockId, productId, tenantId, state: STOCK_RAW },
          select: { id: true, quantity: true, warehouseId: true },
        });
        if (!stock) {
          throw new NotFoundException("Stock no encontrado");
        }
        const quantity = round4(row.quantity);
        const delta = round4(quantity - stock.quantity);
        if (delta !== 0) {
          changed++;
          await tx.stockMovement.create({
            data: {
              productId,
              warehouseId: stock.warehouseId,
              type: "ADJUSTMENT",
              quantity: delta,
              unit: product.referenceUnit,
              originalQuantity: stock.quantity,
              originalUnit: "antes de revisar unidades",
              reason: `Revisión de unidades: ${stock.quantity} → ${quantity} ${product.referenceUnit}`,
              createdAt: now,
            },
          });
        }
        await tx.stock.update({
          where: { id: stock.id },
          data: { quantity, unitsReviewedAt: now, lastUpdated: now },
        });
      }
      return { success: true, data: { changed } };
    });
  }
}
