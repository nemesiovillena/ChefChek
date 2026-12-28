import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { CuinerSaleLine, CuinerSaleStatus, Prisma } from "@prisma/client";
import { PrismaService } from "../../common/services/prisma.service";
import {
  ConsumptionProduct,
  ConsumptionRecipe,
  directProductFormats,
  measureToReferenceQuantity,
  explodeRecipe,
} from "./cuiner-recipe-consumption";
import { resolveDefaultWarehouseId } from "../almacenes/default-warehouse";
import { StorageWarehouseService } from "../almacenes/storage-warehouse.service";
import { isIngredientAlreadyOut, MadePortions } from "./made-portions";
import { MenuShares } from "./menu-shares";
import { splitSaleByWarehouse } from "./sales-warehouse-split";
import { isSoldAfterCount, ProductCounts } from "./sales-count-cutoff";
import { STOCK_RAW } from "../../common/utils/stock-state.util";
import { getUnitMeta } from "../../common/utils/product-costing.util";

/** Líneas pendientes procesadas por cada pulsación de «Aplicar ventas». */
const BATCH_SIZE = 5000;
/** Por debajo de esto el consumo es ruido de coma flotante. */
const EPSILON = 1e-9;
/**
 * Formato de compra que anuncia varias unidades ("Caja 24 u", "Saco 25 kg",
 * "C/6"...). Si el artículo cuenta ese formato como 1, el descuento por
 * formato saldría multiplicado: se avisa antes de aplicar.
 */
const MULTI_UNIT_FORMAT = /(caja|pack|bandeja|garrafa|saco|c\/)\s*\d+/i;

export interface SalesConsumptionPlan {
  pendingLines: number;
  appliedLineIds: string[];
  unmappedLineIds: string[];
  /** Líneas de platos marcados «No descontar»: se cierran sin tocar stock. */
  ignoredLineIds: string[];
  /** Formatos de compra a descontar por artículo (negativo = devolución). */
  consumption: {
    productId: string;
    name: string;
    unit: string;
    formats: number;
  }[];
  unmappedDishes: {
    tipo: string;
    producto: string;
    nombre: string;
    unidades: number;
  }[];
  warnings: string[];
  /** Artículos con ventas anteriores a su último recuento, que no se restan. */
  countedProducts: number;
  /** Raciones que salen de platos contados ya hechos, por receta. */
  madeDishes: { recipeId: string; name: string; portions: number }[];
  /** Lo mismo por recuento, para apuntarlo al aplicar. */
  madeUsage: { entryId: string; recipeId: string; portions: number }[];
  /** Almacén del que sale cada artículo. */
  warehouseOf: Map<string, string>;
  sellFirstIds: string[];
  dateFrom: Date | null;
  dateTo: Date | null;
}

/**
 * Aplica al stock de ChefChek las ventas del TPV de Cuiner: cada línea
 * enlazada a una receta (o artículo de venta directa) descuenta sus artículos
 * en la unidad de referencia (kg, L, ud), la misma en que suma el albarán. Se hace
 * con «Aplicar ventas» o solo (CuinerSalesSchedulerService): un movimiento por
 * artículo, almacén y tanda, y cada línea solo se aplica una vez. Lo vendido
 * antes del último recuento de un artículo no se le resta: ya estaba contado.
 * Los platos que se contaron ya hechos se gastan antes que sus ingredientes.
 */
@Injectable()
export class CuinerStockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storageWarehouses: StorageWarehouseService,
  ) {}

  async preview(tenantId: string) {
    const config = await this.prisma.cuinerConfig.findUnique({
      where: { tenantId },
    });
    const [plan, openCount] = await Promise.all([
      this.buildPlan(tenantId, config?.warehouseId ?? null),
      this.openCountName(tenantId),
    ]);
    const {
      appliedLineIds,
      unmappedLineIds,
      ignoredLineIds,
      madeUsage,
      warehouseOf,
      sellFirstIds,
      ...rest
    } = plan;
    return {
      ...rest,
      openCount,
      autoApplySales: config?.autoApplySales ?? false,
      salesAppliedAt: config?.salesAppliedAt ?? null,
      linesToApply: appliedLineIds.length,
      linesUnmapped: unmappedLineIds.length,
    };
  }

  async apply(tenantId: string) {
    const config = await this.prisma.cuinerConfig.findUnique({
      where: { tenantId },
    });
    if (!config) {
      throw new BadRequestException(
        "El conector de Cuiner no está configurado",
      );
    }
    // A medio contar no se resta: al cerrar, el stock pasa a ser lo contado y
    // esas ventas se perderían.
    const openCount = await this.openCountName(tenantId);
    if (openCount) {
      throw new BadRequestException(
        `Cierra o descarta antes «${openCount}»: mientras se cuenta no se descuentan ventas`,
      );
    }
    const plan = await this.buildPlan(tenantId, config.warehouseId);
    if (
      plan.appliedLineIds.length === 0 &&
      plan.unmappedLineIds.length === 0 &&
      plan.ignoredLineIds.length === 0
    ) {
      return { applied: 0, unmapped: 0, ignored: 0, movements: 0 };
    }

    const { sellFirstIds } = plan;
    const fallbackWarehouseId = plan.warehouseOf.get("")!;
    const products = await this.prisma.product.findMany({
      where: { tenantId, id: { in: plan.consumption.map((c) => c.productId) } },
      select: {
        id: true,
        purchaseFormat: true,
        referenceUnit: true,
        unitSize: true,
      },
    });
    const productOf = new Map(products.map((p) => [p.id, p]));
    const period = this.describePeriod(plan.dateFrom, plan.dateTo);

    const movements = await this.prisma.$transaction(
      async (tx) => {
        // Reserva las líneas antes de tocar el stock: si otra pulsación
        // simultánea ya las aplicó, el recuento no cuadra y se deshace todo.
        const claimed = await tx.cuinerSaleLine.updateMany({
          where: {
            id: { in: plan.appliedLineIds },
            tenantId,
            status: CuinerSaleStatus.PENDIENTE,
          },
          data: { status: CuinerSaleStatus.APLICADA },
        });
        if (claimed.count !== plan.appliedLineIds.length) {
          throw new ConflictException(
            "Las ventas se están aplicando desde otra sesión; vuelve a intentarlo",
          );
        }
        await tx.cuinerSaleLine.updateMany({
          where: {
            id: { in: plan.unmappedLineIds },
            tenantId,
            status: CuinerSaleStatus.PENDIENTE,
          },
          data: { status: CuinerSaleStatus.SIN_MAPEO },
        });
        await tx.cuinerSaleLine.updateMany({
          where: {
            id: { in: plan.ignoredLineIds },
            tenantId,
            status: CuinerSaleStatus.PENDIENTE,
          },
          data: { status: CuinerSaleStatus.IGNORADA },
        });

        for (const { entryId, portions } of plan.madeUsage) {
          await tx.inventoryRecipeEntry.updateMany({
            where: { id: entryId, tenantId },
            data: { usedPortions: { increment: portions } },
          });
        }

        const movementIds: string[] = [];
        for (const item of plan.consumption) {
          // El plan va en formatos de compra; el stock, en la unidad de
          // referencia del artículo (formatos × tamaño del formato).
          const product = productOf.get(item.productId);
          const storedIn = plan.warehouseOf.get(item.productId);
          // Si su sitio es una cava ya vacía, lo que falte sale del general.
          const usualWarehouseId =
            storedIn && !(item.formats > 0 && sellFirstIds.includes(storedIn))
              ? storedIn
              : fallbackWarehouseId;
          const formats = Math.round(Math.abs(item.formats) * 10000) / 10000;
          const unitSize =
            product && product.unitSize > 0 ? product.unitSize : 1;
          // Sin pasar por los formatos ya redondeados: una botella de una caja
          // de 6 saldría como 1,0002.
          const quantity =
            Math.round(Math.abs(item.formats) * unitSize * 10000) / 10000;
          if (quantity === 0) {
            continue;
          }
          const parts =
            item.formats > 0
              ? splitSaleByWarehouse(
                  quantity,
                  await this.sellFirstStocks(
                    tx,
                    tenantId,
                    item.productId,
                    sellFirstIds,
                  ),
                  usualWarehouseId,
                )
              : [{ warehouseId: usualWarehouseId, quantity }];

          for (const part of parts) {
            const movement = await tx.stockMovement.create({
              data: {
                productId: item.productId,
                warehouseId: part.warehouseId,
                type: item.formats > 0 ? "EXIT" : "ENTRANCE",
                quantity: part.quantity,
                unit: product?.referenceUnit ?? item.unit,
                originalQuantity:
                  parts.length === 1
                    ? formats
                    : Math.round((part.quantity / unitSize) * 10000) / 10000,
                originalUnit: product?.purchaseFormat || null,
                reason: `Ventas Cuiner ${period}`,
              },
            });
            movementIds.push(movement.id);

            // El stock puede quedar negativo: refleja lo vendido aunque la
            // entrada de mercancía no se haya registrado aún.
            const delta = item.formats > 0 ? -part.quantity : part.quantity;
            const stock = await tx.stock.findFirst({
              where: {
                tenantId,
                productId: item.productId,
                warehouseId: part.warehouseId,
                state: STOCK_RAW,
              },
            });
            if (stock) {
              await tx.stock.update({
                where: { id: stock.id },
                data: {
                  quantity: { increment: delta },
                  lastUpdated: new Date(),
                },
              });
            } else {
              await tx.stock.create({
                data: {
                  tenantId,
                  productId: item.productId,
                  warehouseId: part.warehouseId,
                  quantity: delta,
                },
              });
            }
          }
        }

        if (movementIds.length > 0) {
          await tx.cuinerSaleLine.updateMany({
            where: { id: { in: plan.appliedLineIds } },
            data: { stockMovementIds: movementIds },
          });
        }
        await tx.cuinerConfig.update({
          where: { tenantId },
          data: { salesAppliedAt: new Date() },
        });
        return movementIds.length;
      },
      { timeout: 60000 },
    );

    return {
      applied: plan.appliedLineIds.length,
      unmapped: plan.unmappedLineIds.length,
      ignored: plan.ignoredLineIds.length,
      movements,
    };
  }

  /** Stock positivo del artículo en los almacenes que venden primero, en su orden. */
  private async sellFirstStocks(
    tx: Prisma.TransactionClient,
    tenantId: string,
    productId: string,
    sellFirstIds: string[],
  ) {
    if (sellFirstIds.length === 0) {
      return [];
    }
    const rows = await tx.stock.findMany({
      where: {
        tenantId,
        productId,
        warehouseId: { in: sellFirstIds },
        state: STOCK_RAW,
        quantity: { gt: 0 },
      },
      select: { warehouseId: true, quantity: true },
    });
    return rows.sort(
      (a, b) =>
        sellFirstIds.indexOf(a.warehouseId) -
        sellFirstIds.indexOf(b.warehouseId),
    );
  }

  /** Tras enlazar platos, devuelve a pendiente las líneas que ya tienen enlace. */
  async requeueUnmapped(tenantId: string) {
    const [dishMaps, shares] = await Promise.all([
      this.prisma.cuinerDishMap.findMany({
        where: { tenantId },
        select: { tipo: true, producto: true },
      }),
      this.prisma.cuinerMenuDishShare.findMany({
        where: { tenantId },
        select: { producto: true },
      }),
    ]);
    const maps = [
      ...dishMaps,
      ...shares.map(({ producto }) => ({ tipo: "P", producto })),
    ];
    if (maps.length === 0) {
      return { requeued: 0 };
    }
    const { count } = await this.prisma.cuinerSaleLine.updateMany({
      where: {
        tenantId,
        status: CuinerSaleStatus.SIN_MAPEO,
        OR: maps.map((m) => ({ tipo: m.tipo, producto: m.producto })),
      },
      data: { status: CuinerSaleStatus.PENDIENTE },
    });
    return { requeued: count };
  }

  private describePeriod(from: Date | null, to: Date | null): string {
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    if (!from || !to) {
      return "";
    }
    return fmt(from) === fmt(to)
      ? `del ${fmt(from)}`
      : `del ${fmt(from)} al ${fmt(to)}`;
  }

  /** Repartos por menú y los menús que hay en los tickets de esas líneas. */
  private async menuShares(
    tenantId: string,
    lines: CuinerSaleLine[],
  ): Promise<MenuShares> {
    const saved = await this.prisma.cuinerMenuDishShare.findMany({
      where: { tenantId },
    });
    if (saved.length === 0) {
      return new MenuShares([], []);
    }
    // Si la receta del reparto ya no existe, vale el enlace de la carta.
    const alive = await this.prisma.recipe.findMany({
      where: {
        tenantId,
        deletedAt: null,
        id: { in: saved.map((s) => s.recipeId) },
      },
      select: { id: true },
    });
    const recipeIds = new Set(alive.map((r) => r.id));
    const shares = saved.filter((s) => recipeIds.has(s.recipeId));
    if (shares.length === 0) {
      return new MenuShares([], []);
    }
    const dishes = new Set(shares.map((s) => s.producto));
    const tickets = new Set(
      lines
        .filter((l) => l.tipo === "P" && dishes.has(l.producto))
        .map((l) => l.idVentasCab),
    );
    const menus = await this.prisma.cuinerSaleLine.findMany({
      where: {
        tenantId,
        anulada: false,
        idVentasCab: { in: [...tickets] },
        OR: shares.map((s) => ({ tipo: s.menuTipo, producto: s.menuProducto })),
      },
      select: {
        idVentasCab: true,
        tipo: true,
        producto: true,
        unidades: true,
      },
    });
    return new MenuShares(shares, menus);
  }

  /** Inventario abierto con algo contado; null si no hay ninguno. */
  private async openCountName(tenantId: string): Promise<string | null> {
    const open = await this.prisma.inventory.findFirst({
      where: {
        tenantId,
        status: "PENDING",
        OR: [{ items: { some: {} } }, { recipeEntries: { some: {} } }],
      },
      select: { name: true },
    });
    return open?.name ?? null;
  }

  /** Platos contados ya hechos en inventarios cerrados y lo que queda de ellos. */
  private async madePortions(tenantId: string): Promise<MadePortions> {
    const [entries, full] = await Promise.all([
      this.prisma.inventoryRecipeEntry.findMany({
        where: { tenantId, inventory: { status: "COMPLETED" } },
        select: {
          id: true,
          recipeId: true,
          quantity: true,
          usedPortions: true,
          createdAt: true,
          inventoryId: true,
          inventory: { select: { warehouseId: true, completedAt: true } },
        },
      }),
      this.prisma.inventory.findMany({
        where: { tenantId, status: "COMPLETED", fullCount: true },
        select: { warehouseId: true, completedAt: true },
      }),
    ]);
    return new MadePortions(
      entries.map(({ inventory, ...e }) => ({
        ...e,
        warehouseId: inventory.warehouseId,
        completedAt: inventory.completedAt ?? e.createdAt,
      })),
      full.flatMap(({ warehouseId, completedAt }) =>
        completedAt ? [{ warehouseId, completedAt }] : [],
      ),
    );
  }

  private async productCounts(
    tenantId: string,
    productIds: string[],
  ): Promise<ProductCounts> {
    const [items, full] = await Promise.all([
      this.prisma.inventoryItem.findMany({
        where: {
          productId: { in: productIds },
          state: STOCK_RAW,
          inventory: { tenantId, status: "COMPLETED" },
        },
        select: {
          productId: true,
          actualQuantity: true,
          countedAt: true,
          inventory: { select: { warehouseId: true, completedAt: true } },
        },
      }),
      this.prisma.inventory.findMany({
        where: { tenantId, status: "COMPLETED", fullCount: true },
        select: { warehouseId: true, completedAt: true },
      }),
    ]);
    return new ProductCounts(
      items.flatMap((i) => {
        const countedAt = i.countedAt ?? i.inventory.completedAt;
        return countedAt
          ? [
              {
                productId: i.productId,
                warehouseId: i.inventory.warehouseId,
                countedAt,
                quantity: i.actualQuantity,
              },
            ]
          : [];
      }),
      full.flatMap(({ warehouseId, completedAt }) =>
        completedAt ? [{ warehouseId, completedAt }] : [],
      ),
    );
  }

  private async buildPlan(
    tenantId: string,
    configWarehouseId: string | null,
  ): Promise<SalesConsumptionPlan> {
    const [pendingLines, lines] = await Promise.all([
      this.prisma.cuinerSaleLine.count({
        where: { tenantId, status: CuinerSaleStatus.PENDIENTE },
      }),
      this.prisma.cuinerSaleLine.findMany({
        where: { tenantId, status: CuinerSaleStatus.PENDIENTE },
        orderBy: [{ idVentasCab: "asc" }, { linea: "asc" }],
        take: BATCH_SIZE,
      }),
    ]);
    const empty: SalesConsumptionPlan = {
      pendingLines,
      appliedLineIds: [],
      unmappedLineIds: [],
      ignoredLineIds: [],
      consumption: [],
      unmappedDishes: [],
      warnings: [],
      countedProducts: 0,
      madeDishes: [],
      madeUsage: [],
      warehouseOf: new Map(),
      sellFirstIds: [],
      dateFrom: null,
      dateTo: null,
    };
    if (lines.length === 0) {
      return empty;
    }

    const [
      maps,
      recipes,
      products,
      dishes,
      measureRows,
      madePortions,
      menuShares,
    ] = await Promise.all([
      this.prisma.cuinerDishMap.findMany({ where: { tenantId } }),
      this.loadRecipes(tenantId),
      this.loadProducts(tenantId),
      this.prisma.cuinerDish.findMany({ where: { tenantId } }),
      this.prisma.servingMeasure.findMany({
        where: { tenantId },
        select: { id: true, quantity: true, unit: true },
      }),
      this.madePortions(tenantId),
      this.menuShares(tenantId, lines),
    ]);
    const measures = new Map(measureRows.map((m) => [m.id, m]));
    const mapByKey = new Map(maps.map((m) => [`${m.tipo}-${m.producto}`, m]));
    const dishName = new Map(
      dishes.map((d) => [`${d.tipo}-${d.producto}`, d.nombre]),
    );

    const consumed: {
      line: CuinerSaleLine;
      productId: string;
      qty: number;
      /** Iba dentro de un plato contado ya hecho en ese momento. */
      dishCountedAt?: Date;
    }[] = [];
    const unmapped = new Map<
      string,
      { tipo: string; producto: string; unidades: number }
    >();
    const warnings = new Set<string>();
    const plan = { ...empty };

    const markUnmapped = (line: CuinerSaleLine) => {
      plan.unmappedLineIds.push(line.id);
      const key = `${line.tipo}-${line.producto}`;
      const entry = unmapped.get(key) ?? {
        tipo: line.tipo,
        producto: line.producto,
        unidades: 0,
      };
      entry.unidades += line.unidades;
      unmapped.set(key, entry);
    };

    const markApplied = (line: CuinerSaleLine) => {
      plan.appliedLineIds.push(line.id);
      plan.dateFrom =
        !plan.dateFrom || line.fecha < plan.dateFrom
          ? line.fecha
          : plan.dateFrom;
      plan.dateTo =
        !plan.dateTo || line.fecha > plan.dateTo ? line.fecha : plan.dateTo;
    };

    const consumeRecipe = (
      line: CuinerSaleLine,
      recipeId: string,
      servings: number,
    ) => {
      const { formats, missing, made } = explodeRecipe(
        recipeId,
        servings,
        recipes,
        products,
        (id, portions) => madePortions.take(id, portions, line),
      );
      made.forEach(({ productId, formats: qty, dishCountedAt }) =>
        consumed.push({ line, productId, qty, dishCountedAt }),
      );
      missing.forEach((m) =>
        warnings.add(
          `La receta «${recipes.get(recipeId)?.name ?? recipeId}» usa una sub-receta que no existe (${m})`,
        ),
      );
      formats.forEach((qty, productId) =>
        consumed.push({ line, productId, qty }),
      );
    };

    for (const line of lines) {
      const { parts, rest: units } = menuShares.take(line);
      parts.forEach((p) => consumeRecipe(line, p.recipeId, p.portions));
      if (parts.length > 0 && Math.abs(units) <= EPSILON) {
        markApplied(line);
        continue;
      }

      const map = mapByKey.get(`${line.tipo}-${line.producto}`);
      if (map?.noStock) {
        if (parts.length > 0) {
          markApplied(line);
        } else {
          plan.ignoredLineIds.push(line.id);
        }
        continue;
      }
      const recipe = map?.recipeId ? recipes.get(map.recipeId) : undefined;
      const product = map?.productId ? products.get(map.productId) : undefined;
      if (!recipe && !product) {
        if (parts.length > 0) {
          markApplied(line);
        } else {
          markUnmapped(line);
        }
        continue;
      }

      if (recipe) {
        consumeRecipe(line, recipe.id, units);
      } else if (product && product.tracksInventory) {
        const measure = map?.servingMeasureId
          ? measures.get(map.servingMeasureId)
          : null;
        if (measure && measureToReferenceQuantity(measure, product) === null) {
          warnings.add(
            getUnitMeta(product.referenceUnit)?.category === "unidad"
              ? `«${product.name}» se vende por copas pero su ficha no dice cuántos litros lleva cada unidad: esas ventas no descuentan stock hasta que lo indiques en el artículo`
              : `«${product.name}» se vende por unidades pero no tiene peso medio por unidad: esas ventas no descuentan stock hasta que lo indiques en el artículo`,
          );
        }
        consumed.push({
          line,
          productId: product.id,
          qty: directProductFormats(units, product, measure),
        });
      }
      markApplied(line);
    }

    // Cada artículo se descuenta de donde se guarda (el mismo sitio en el que lo
    // suman los albaranes). Los que no tienen sitio decidido, de donde se
    // contaron por última vez y, si no, del almacén elegido en Cuiner o del
    // predeterminado (clave vacía). Al que se quitó de un almacén sin decir dónde
    // va no se le mira el último recuento: podría ser justo ese almacén.
    const productIds = [...new Set(consumed.map((c) => c.productId))];
    const [storage, counts, sellFirst, fallbackWarehouseId] = await Promise.all(
      [
        this.storageWarehouses.resolveForProducts(tenantId, productIds),
        this.productCounts(tenantId, productIds),
        this.prisma.warehouse.findMany({
          where: { tenantId, sellFirst: true, isActive: true, deletedAt: null },
          select: { id: true },
          orderBy: { name: "asc" },
        }),
        configWarehouseId ?? resolveDefaultWarehouseId(this.prisma, tenantId),
      ],
    );
    plan.sellFirstIds = sellFirst.map((w) => w.id);
    plan.warehouseOf = new Map([["", fallbackWarehouseId]]);
    for (const id of productIds) {
      plan.warehouseOf.set(
        id,
        storage.get(id)?.warehouseId ??
          (products.get(id)?.storageUndecided
            ? undefined
            : counts.lastLocation(id)) ??
          fallbackWarehouseId,
      );
    }
    const totals = new Map<string, number>();
    const alreadyCounted = new Set<string>();
    for (const { line, productId, qty, dishCountedAt } of consumed) {
      const countedAt = counts.cutoff(
        productId,
        plan.warehouseOf.get(productId)!,
        plan.sellFirstIds,
      );
      if (dishCountedAt && isIngredientAlreadyOut(countedAt, dishCountedAt)) {
        continue;
      }
      if (isSoldAfterCount(line, countedAt)) {
        totals.set(productId, (totals.get(productId) ?? 0) + qty);
      } else {
        alreadyCounted.add(productId);
      }
    }
    plan.countedProducts = alreadyCounted.size;
    plan.madeUsage = madePortions.usage();
    const madeByRecipe = new Map<string, number>();
    for (const { recipeId, portions } of plan.madeUsage) {
      madeByRecipe.set(recipeId, (madeByRecipe.get(recipeId) ?? 0) + portions);
    }
    plan.madeDishes = [...madeByRecipe.entries()]
      .map(([recipeId, portions]) => ({
        recipeId,
        name: recipes.get(recipeId)?.name ?? recipeId,
        portions,
      }))
      .sort((a, b) => b.portions - a.portions);

    plan.consumption = [...totals.entries()]
      .filter(([, formats]) => Math.abs(formats) > EPSILON)
      .map(([productId, formats]) => {
        const p = products.get(productId);
        if (p && p.unitSize === 1 && MULTI_UNIT_FORMAT.test(p.purchaseFormat)) {
          warnings.add(
            `«${p.name}» se compra en «${p.purchaseFormat}» pero cuenta ese formato como 1 unidad: revisa sus unidades por formato antes de aplicar`,
          );
        }
        return {
          productId,
          name: p?.name ?? productId,
          unit: p?.referenceUnit ?? "",
          formats,
        };
      })
      .sort((a, b) => b.formats - a.formats);
    plan.unmappedDishes = [...unmapped.values()]
      .map((d) => ({
        ...d,
        nombre: dishName.get(`${d.tipo}-${d.producto}`) ?? d.producto,
      }))
      .sort((a, b) => b.unidades - a.unidades);
    plan.warnings = [...warnings];
    return plan;
  }

  private async loadRecipes(
    tenantId: string,
  ): Promise<Map<string, ConsumptionRecipe>> {
    const rows = await this.prisma.recipe.findMany({
      where: { tenantId, deletedAt: null },
      select: {
        id: true,
        name: true,
        portions: true,
        portionSize: true,
        ingredients: {
          select: { productId: true, quantity: true, unit: true },
        },
        subRecipes: {
          select: { subRecipeId: true, quantity: true, unit: true },
        },
      },
    });
    return new Map(rows.map((r) => [r.id, r]));
  }

  private async loadProducts(
    tenantId: string,
  ): Promise<
    Map<
      string,
      ConsumptionProduct & { purchaseFormat: string; storageUndecided: boolean }
    >
  > {
    const rows = await this.prisma.product.findMany({
      where: { tenantId, deletedAt: null },
      select: {
        id: true,
        name: true,
        referenceUnit: true,
        unitSize: true,
        tracksInventory: true,
        avgUnitWeight: true,
        wastePercentage: true,
        purchaseFormat: true,
        storageUndecided: true,
      },
    });
    return new Map(rows.map((p) => [p.id, p]));
  }
}
