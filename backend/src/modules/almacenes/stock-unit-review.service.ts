import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import {
  STOCK_UNIT_PRODUCT_FIELDS,
  StockUnitProduct,
  toReferenceQuantity,
} from "../../common/utils/stock-units.util";
import { ConfirmStockUnitsDto } from "./dto/almacenes.dto";
import { STOCK_RAW } from "../../common/utils/stock-state.util";

/** «Caja 24», «pack 6», «C/12», «3x5 l»: formatos que llevan varias unidades. */
const MULTI_UNIT_FORMAT =
  /(caja|pack|bandeja|garrafa|saco|c\/)\s*\d+|\b([2-9]|\d{2,})\s*x\s*\d/i;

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

    // Los movimientos de antes de la conversión no guardaban el precio, pero
    // su línea de albarán sí: dice si «unidad» era una caja o una suelta.
    const albaranIds = [
      ...new Set(
        movements
          .filter((m) => m.originalUnit === null)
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
          },
        })
      : [];
    const linesOf = new Map<string, typeof lines>();
    for (const l of lines) {
      const key = `${l.albaranId}:${l.matchedProductId}`;
      linesOf.set(key, [...(linesOf.get(key) ?? []), l]);
    }
    const priceOf = (m: Movement): number | null => {
      const albaranId = ALBARAN_ID_IN_REASON.exec(m.reason ?? "")?.[1];
      const candidates = albaranId
        ? (linesOf.get(`${albaranId}:${m.productId}`) ?? [])
        : [];
      const line =
        candidates.find((l) => Math.abs(l.quantity) === Math.abs(m.quantity)) ??
        candidates[0];
      return line ? line.unitPrice : null;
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
      for (const stock of p.stocks) {
        const key = `${p.id}@${stock.warehouseId}`;
        const reset = [resetAt.get(key), stock.unitsReviewedAt]
          .filter((d): d is Date => !!d)
          .reduce<Date | null>((a, b) => (!a || b > a ? b : a), null);
        const window = (byRow.get(key) ?? []).filter(
          (m) => !reset || m.createdAt > reset,
        );
        const row = this.reviewRow(p, stock, window, reasons, priceOf);
        if (row) {
          rows.push(row);
        }
      }

      const fichaDoubt = this.fichaDoubt(p);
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
   * Ficha que no cuadra y que falsearía cualquier conversión: formato de
   * varias unidades contado como 1 («Caja 3x5 l» con 1 unidad), o artículo
   * por unidades con un tamaño de unidad distinto de 1.
   */
  private fichaDoubt(p: StockUnitProduct): string | null {
    if (
      (p.unitsPerFormat ?? 1) <= 1 &&
      MULTI_UNIT_FORMAT.test(p.purchaseFormat ?? "")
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
   * Una fila de stock (artículo en un almacén): si desde la última revisión o
   * inventario entró algo en una unidad que no era la de referencia, propone
   * la cantidad corrigiendo solo esos movimientos.
   */
  private reviewRow(
    product: StockUnitProduct,
    stock: {
      id: string;
      quantity: number;
      warehouse: { name: string } | null;
    },
    window: Movement[],
    reasons: Set<string>,
    priceOf: (m: Movement) => number | null,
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
      // Antes de la conversión el movimiento guardaba la cantidad tal cual
      // (sin original); después, ya convertida y con el original aparte.
      const legacy = m.originalUnit === null;
      const raw = legacy ? m.quantity : (m.originalQuantity ?? m.quantity);
      const unit = legacy ? m.unit : m.originalUnit!;
      const ref = toReferenceQuantity(
        product,
        raw,
        unit,
        legacy ? priceOf(m) : null,
      );
      const isAmbiguous =
        !ref.certain && ref.rule === "format" && unitsPerFormat > 1;
      const needsReview = legacy
        ? ref.quantity !== raw || !ref.certain
        : m.unitUncertain;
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
