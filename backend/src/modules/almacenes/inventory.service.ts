import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import { PortionLedgerService } from "../raciones/services/portion-ledger.service";
import {
  StorageWarehouse,
  StorageWarehouseService,
} from "./storage-warehouse.service";
import { resolveDefaultWarehouseId } from "./default-warehouse";
import { CreateInventoryDto, InventoryMode } from "./dto/almacenes.dto";
import { formatSizeOf } from "./inventory-count-entry.service";
import { InventoryRecipesService } from "./inventory-recipes.service";
import { pieceUnitOf, suggestPieceWeight } from "./inventory-piece-weight";
import {
  STOCK_CLEAN,
  STOCK_RAW,
  stockStateFor,
  type StockState,
} from "../../common/utils/stock-state.util";
import {
  STOCK_VALUATION_PRODUCT_FIELDS,
  roundMoney,
  stockUnitCost,
} from "../../common/utils/stock-valuation.util";
import { wasteYieldFactor } from "../../common/utils/product-costing.util";
import { ALREADY_IN_STOCK_UNIT } from "../../common/utils/stock-units.util";

interface PieceProduct {
  id: string;
  referenceUnit: string;
  wastePercentage: number;
  portionWeight: number | null;
  countedClean: boolean;
  avgUnitWeight: number | null;
}

/**
 * Peso limpio de cada pieza (g o ml), el guardado o el propuesto, y si lo
 * suelto se pesó limpio la última vez.
 */
export interface PieceCounting {
  unit: "g" | "ml";
  weight: number | null;
  suggested: number | null;
  looseClean: boolean;
}

/**
 * Inventario físico de un almacén. Se cuenta artículo a artículo (borrador
 * PENDING, se guarda sobre la marcha) y al cerrarlo:
 *  - ADJUST: el stock del almacén pasa a ser lo contado; cada diferencia queda
 *    como movimiento ADJUSTMENT.
 *  - DISTRIBUTE: lo contado se trae del almacén predeterminado («General»):
 *    salida en General y entrada en el almacén. Sirve para repartir el stock
 *    inicial de General en varios almacenes sin duplicar el total.
 * Cada recuento de una persona es una entrada (InventoryCountEntryService) y
 * la línea guarda su suma. Los artículos sin contar no se tocan. Sucio y limpio se cuentan y se ajustan
 * por separado. Al cerrar, cada línea guarda su precio y su valor, así el
 * inventario sigue valiendo lo mismo aunque luego cambien los precios.
 */
@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageWarehouseService,
    private readonly portions: PortionLedgerService,
    private readonly recipes: InventoryRecipesService,
  ) {}

  async create(tenantId: string, userId: string, dto: CreateInventoryDto) {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: dto.warehouseId, tenantId },
      select: { id: true, name: true, isDefault: true },
    });
    if (!warehouse) {
      throw new NotFoundException("Almacén no encontrado");
    }
    const mode: InventoryMode = dto.mode ?? "ADJUST";
    if (mode === "DISTRIBUTE" && warehouse.isDefault) {
      throw new BadRequestException(
        "El reparto lleva el stock desde el almacén predeterminado a otro almacén: elige un almacén distinto",
      );
    }
    const open = await this.prisma.inventory.findFirst({
      where: { tenantId, warehouseId: warehouse.id, status: "PENDING" },
      select: { id: true },
    });
    if (open) {
      throw new BadRequestException(
        `Ya hay un inventario abierto en ${warehouse.name}: termínalo o descártalo antes`,
      );
    }

    const date = new Date().toLocaleDateString("es-ES");
    return this.prisma.inventory.create({
      data: {
        tenantId,
        warehouseId: warehouse.id,
        name:
          dto.name?.trim() ||
          `${mode === "DISTRIBUTE" ? "Primer recuento" : "Inventario"} ${warehouse.name} ${date}`,
        notes: dto.notes,
        mode,
        status: "PENDING",
        createdBy: userId,
      },
      include: { warehouse: { select: { id: true, name: true } } },
    });
  }

  async list(tenantId: string) {
    const inventories = await this.prisma.inventory.findMany({
      where: { tenantId },
      include: {
        warehouse: { select: { id: true, name: true } },
        items: { select: { productId: true } },
        recipeEntries: { select: { recipeId: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    // Artículos contados: uno contado sucio y limpio cuenta una vez.
    return inventories.map(({ items, recipeEntries, ...inv }) => ({
      ...inv,
      _count: {
        items: new Set(items.map((i) => i.productId)).size,
        recipes: new Set(recipeEntries.map((e) => e.recipeId)).size,
      },
    }));
  }

  /**
   * Almacenes activos con lo que toca hacer en cada uno, el predeterminado al
   * final. Sin ningún inventario cerrado con artículos es su primer recuento.
   */
  async warehouseStatus(tenantId: string) {
    const [warehouses, closed, open] = await Promise.all([
      this.prisma.warehouse.findMany({
        where: { tenantId, isActive: true, deletedAt: null },
        select: { id: true, name: true, isDefault: true },
        orderBy: [{ isDefault: "asc" }, { name: "asc" }],
      }),
      this.prisma.inventory.groupBy({
        by: ["warehouseId"],
        where: { tenantId, status: "COMPLETED", items: { some: {} } },
        _max: { completedAt: true },
      }),
      this.prisma.inventory.findMany({
        where: { tenantId, status: "PENDING" },
        select: {
          id: true,
          warehouseId: true,
          items: { select: { productId: true } },
          recipeEntries: { select: { recipeId: true } },
        },
      }),
    ]);
    const lastOf = new Map(
      closed.map((c) => [c.warehouseId, c._max.completedAt]),
    );
    return warehouses.map((w) => {
      const inventory = open.find((i) => i.warehouseId === w.id);
      return {
        ...w,
        lastCountedAt: lastOf.get(w.id) ?? null,
        openInventory: inventory
          ? {
              id: inventory.id,
              counted:
                new Set(inventory.items.map((i) => i.productId)).size +
                new Set(inventory.recipeEntries.map((e) => e.recipeId)).size,
            }
          : null,
      };
    });
  }

  /** Cómo contar por piezas un artículo que se añade a mano al recuento. */
  async pieceCountingOf(tenantId: string, productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId, deletedAt: null },
      select: {
        id: true,
        referenceUnit: true,
        wastePercentage: true,
        portionWeight: true,
        countedClean: true,
        avgUnitWeight: true,
      },
    });
    if (!product) {
      throw new NotFoundException("Artículo no encontrado");
    }
    const [counting, counters] = await Promise.all([
      this.pieceCounting(tenantId, [product]),
      this.portions.availableByProduct(tenantId, [product.id]),
    ]);
    return {
      pieces: counting.get(product.id) ?? null,
      counterPortions: counters.get(product.id) ?? null,
    };
  }

  /**
   * Artículos que pueden contarse por piezas ya porcionadas (los que van por
   * peso o volumen), con el peso guardado o, si no hay, el que se propone.
   */
  private async pieceCounting(
    tenantId: string,
    products: PieceProduct[],
  ): Promise<Map<string, PieceCounting>> {
    const missing = products
      .filter((p) => !p.portionWeight && pieceUnitOf(p.referenceUnit))
      .map((p) => p.id);
    const uses =
      missing.length > 0
        ? await this.prisma.recipeIngredient.findMany({
            where: {
              productId: { in: missing },
              recipe: { tenantId, deletedAt: null },
            },
            select: {
              productId: true,
              quantity: true,
              unit: true,
              recipe: { select: { portions: true } },
            },
          })
        : [];
    const result = new Map<string, PieceCounting>();
    for (const p of products) {
      const unit = pieceUnitOf(p.referenceUnit);
      if (!unit) {
        continue;
      }
      result.set(p.id, {
        unit,
        weight: p.portionWeight,
        looseClean: p.countedClean,
        suggested: p.portionWeight
          ? null
          : suggestPieceWeight(
              p,
              uses
                .filter((u) => u.productId === p.id)
                .map((u) => ({ ...u, portions: u.recipe.portions })),
            ),
      });
    }
    return result;
  }

  /**
   * Detalle para la pantalla de recuento: una línea por artículo que se guarda
   * en el almacén o tiene stock en él (o en General, si es un reparto), más los
   * ya contados. `here` separa lo que toca contar aquí de lo que solo figura en
   * los papeles y se guarda en otro sitio.
   */
  async findOne(tenantId: string, inventoryId: string) {
    const inventory = await this.prisma.inventory.findFirst({
      where: { id: inventoryId, tenantId },
      include: {
        warehouse: { select: { id: true, name: true, isDefault: true } },
        items: true,
        entries: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!inventory) {
      throw new NotFoundException("Inventario no encontrado");
    }

    const sourceWarehouseId =
      inventory.mode === "DISTRIBUTE"
        ? await resolveDefaultWarehouseId(this.prisma, tenantId)
        : inventory.warehouseId;
    const sourceWarehouse = await this.prisma.warehouse.findFirst({
      where: { id: sourceWarehouseId, tenantId },
      select: { id: true, name: true },
    });

    const stocks = await this.prisma.stock.findMany({
      where: {
        tenantId,
        warehouseId: { in: [inventory.warehouseId, sourceWarehouseId] },
      },
      select: {
        productId: true,
        warehouseId: true,
        state: true,
        quantity: true,
      },
    });
    const qtyIn = (warehouseId: string, productId: string, state: string) =>
      stocks.find(
        (s) =>
          s.warehouseId === warehouseId &&
          s.productId === productId &&
          s.state === state,
      )?.quantity ?? 0;

    const open = inventory.status === "PENDING";
    // Dónde se guarda cada artículo; cerrado ya solo salen los contados.
    const tracked = open
      ? await this.prisma.product.findMany({
          where: { tenantId, tracksInventory: true, deletedAt: null },
          select: { id: true, storageUndecided: true },
        })
      : [];
    const homes = open
      ? await this.storage.resolveForProducts(
          tenantId,
          tracked.map((p) => p.id),
        )
      : new Map<string, StorageWarehouse>();

    const productIds = new Set<string>([
      ...[...homes]
        .filter(([, home]) => home.warehouseId === inventory.warehouseId)
        .map(([id]) => id),
      // Los que se quitaron de su almacén sin decir dónde van se cuentan en el
      // predeterminado aunque ahí no figure nada: si no, nadie los contaría.
      ...(inventory.warehouse.isDefault
        ? tracked.filter((p) => p.storageUndecided).map((p) => p.id)
        : []),
      ...stocks
        .filter((s) => s.warehouseId === sourceWarehouseId && s.quantity !== 0)
        .map((s) => s.productId),
      ...inventory.items.map((i) => i.productId),
    ]);
    const products = await this.prisma.product.findMany({
      where: { tenantId, id: { in: [...productIds] }, tracksInventory: true },
      select: {
        id: true,
        name: true,
        referenceUnit: true,
        purchaseFormat: true,
        storedClean: true,
        portionWeight: true,
        countedClean: true,
        avgUnitWeight: true,
        category: { select: { name: true } },
        ...STOCK_VALUATION_PRODUCT_FIELDS,
      },
      orderBy: { name: "asc" },
    });
    const itemOf = new Map(
      inventory.items.map((i) => [`${i.productId}:${i.state}`, i]),
    );

    // Cerrado ya no se cuenta: sobra buscar de dónde proponer el peso.
    const pieces = open
      ? await this.pieceCounting(tenantId, products)
      : new Map<string, PieceCounting>();
    const counters = open
      ? await this.portions.availableByProduct(
          tenantId,
          products.map((p) => p.id),
        )
      : new Map<string, number>();

    // Balda de cada artículo en el almacén que se cuenta.
    const shelves = await this.prisma.productShelf.findMany({
      where: { tenantId, warehouseId: inventory.warehouseId },
      select: { productId: true, shelf: true },
    });
    const shelfOf = new Map(shelves.map((s) => [s.productId, s.shelf]));

    // Quién contó cada recuento.
    const users = await this.prisma.user.findMany({
      where: {
        id: { in: [...new Set(inventory.entries.map((e) => e.userId))] },
      },
      select: { id: true, name: true },
    });
    const nameOf = new Map(users.map((u) => [u.id, u.name]));
    const entriesOf = (productId: string, state: string) =>
      inventory.entries
        .filter((e) => e.productId === productId && e.state === state)
        .map((e) => ({
          id: e.id,
          userName: nameOf.get(e.userId) ?? "Usuario borrado",
          boxes: e.boxes,
          loose: e.loose,
          looseClean: e.looseClean,
          pieces: e.pieces,
          pieceWeight: e.pieceWeight,
          quantity: e.quantity,
          createdAt: e.createdAt,
        }));

    let countedValue = 0;
    const countedProducts = new Set<string>();
    const lines = products.map((p) => {
      const hasClean =
        p.storedClean ||
        itemOf.has(`${p.id}:${STOCK_CLEAN}`) ||
        qtyIn(inventory.warehouseId, p.id, STOCK_CLEAN) !== 0 ||
        qtyIn(sourceWarehouseId, p.id, STOCK_CLEAN) !== 0;
      const states: StockState[] = hasClean
        ? [STOCK_RAW, STOCK_CLEAN]
        : [STOCK_RAW];
      const counts = states.map((state) => {
        const item = itemOf.get(`${p.id}:${state}`);
        // Abierto: precio de hoy. Cerrado: el que quedó guardado al cerrar.
        const unitCost =
          !open && item?.unitCost !== null && item?.unitCost !== undefined
            ? item.unitCost
            : stockUnitCost(p, state);
        // Cerrados antes de guardar el valor: sin valor, no a precio de hoy.
        const value = item
          ? open
            ? roundMoney(item.actualQuantity * unitCost)
            : item.value
          : null;
        if (item) {
          countedValue += value ?? 0;
          countedProducts.add(p.id);
        }
        return {
          state,
          unitCost,
          // Lo que hay ahora en el almacén del inventario y, si es un
          // reparto, lo que queda en General para traer.
          systemQuantity: qtyIn(inventory.warehouseId, p.id, state),
          sourceQuantity: qtyIn(sourceWarehouseId, p.id, state),
          counted: item ? item.actualQuantity : null,
          difference: item ? item.difference : null,
          value,
          entries: entriesOf(p.id, state),
        };
      });
      const home = homes.get(p.id);
      const { isDefault } = inventory.warehouse;
      return {
        productId: p.id,
        productName: p.name,
        categoryName: p.category?.name ?? null,
        // Toca contarlo aquí: se guarda aquí (lo que no tiene sitio decidido, en
        // el predeterminado), ya se ha contado o el almacén tiene existencias.
        // En el predeterminado las existencias no bastan: ahí figura todo lo que
        // aún no se ha repartido.
        here:
          !open ||
          countedProducts.has(p.id) ||
          (home ? home.warehouseId === inventory.warehouseId : isDefault) ||
          (!isDefault && counts.some((c) => c.systemQuantity !== 0)),
        unit: p.referenceUnit || p.purchaseFormat || "",
        // Formato de compra para contar en cajas: nombre y cuántas unidades
        // de referencia lleva (1 si se compra suelto).
        purchaseFormat: p.purchaseFormat,
        formatSize: formatSizeOf(p),
        wastePercentage: p.wastePercentage,
        // Contar por piezas ya porcionadas; null si el artículo va por unidades.
        pieces: pieces.get(p.id) ?? null,
        // Lo que marca su contador de platos, sumando todos los sitios.
        counterPortions: counters.get(p.id) ?? null,
        shelf: shelfOf.get(p.id) ?? null,
        counts,
      };
    });
    // Orden del recorrido: por balda y, lo que no tiene, al final por categoría.
    lines.sort(
      (a, b) =>
        (a.shelf ?? Number.MAX_SAFE_INTEGER) -
          (b.shelf ?? Number.MAX_SAFE_INTEGER) ||
        (a.shelf === null
          ? (a.categoryName ?? "\uffff").localeCompare(
              b.categoryName ?? "\uffff",
              "es",
            )
          : 0) ||
        a.productName.localeCompare(b.productName, "es"),
    );

    const recipes = await this.recipes.linesOf(tenantId, inventory);
    for (const r of recipes) {
      countedValue += r.value ?? 0;
    }

    const { items, entries, ...rest } = inventory;
    return {
      ...rest,
      sourceWarehouse,
      countedCount: countedProducts.size,
      countedRecipes: recipes.filter((r) => r.counted !== null).length,
      countedValue: roundMoney(countedValue),
      lines,
      recipes,
    };
  }

  /** Descarta un borrador (las líneas se borran con él). */
  async discard(tenantId: string, inventoryId: string) {
    const deleted = await this.prisma.inventory.deleteMany({
      where: { id: inventoryId, tenantId, status: "PENDING" },
    });
    if (deleted.count === 0) {
      throw new BadRequestException(
        "Solo se puede descartar un inventario abierto",
      );
    }
    return { success: true };
  }

  /**
   * Cierra el inventario y aplica lo contado, todo en una transacción. El
   * cambio PENDING→COMPLETED se hace primero y condicionado, así que dos
   * cierres simultáneos no aplican el recuento dos veces. Con `zeroUncounted`,
   * lo que figuraba en el almacén y nadie ha contado pasa a 0.
   */
  async complete(tenantId: string, inventoryId: string, zeroUncounted = false) {
    return this.prisma.$transaction(async (tx) => {
      const inventory = await tx.inventory.findFirst({
        where: { id: inventoryId, tenantId },
        include: {
          items: true,
          warehouse: { select: { id: true, name: true } },
          entries: {
            select: { productId: true, state: true, createdAt: true },
          },
        },
      });
      if (!inventory) {
        throw new NotFoundException("Inventario no encontrado");
      }
      if (zeroUncounted && inventory.mode === "DISTRIBUTE") {
        throw new BadRequestException(
          "Poner a 0 lo no contado solo vale en un inventario de ajuste",
        );
      }
      const closedAt = new Date();
      const claimed = await tx.inventory.updateMany({
        where: { id: inventoryId, tenantId, status: "PENDING" },
        data: {
          status: "COMPLETED",
          completedAt: closedAt,
          fullCount: zeroUncounted,
        },
      });
      if (claimed.count === 0) {
        throw new BadRequestException("Este inventario ya está cerrado");
      }
      const recipes = await this.recipes.freezeCosts(tx, tenantId, inventoryId);
      if (inventory.items.length === 0 && recipes.counted === 0) {
        throw new BadRequestException("No hay nada contado en este inventario");
      }
      const uncounted = zeroUncounted
        ? await this.addUncountedAsZero(tx, tenantId, inventory)
        : [];
      const items = [...inventory.items, ...uncounted];
      // Hora del último recuento de cada línea; lo puesto a 0, la del cierre.
      const countedAtOf = new Map<string, Date>();
      for (const e of inventory.entries) {
        const key = `${e.productId}:${e.state}`;
        const last = countedAtOf.get(key);
        if (!last || e.createdAt > last) {
          countedAtOf.set(key, e.createdAt);
        }
      }

      const products = await tx.product.findMany({
        where: {
          tenantId,
          id: { in: [...new Set(items.map((i) => i.productId))] },
        },
        select: {
          id: true,
          name: true,
          storedClean: true,
          ...STOCK_VALUATION_PRODUCT_FIELDS,
        },
      });
      const productOf = new Map(products.map((p) => [p.id, p]));

      const target = inventory.warehouse;
      const distribute = inventory.mode === "DISTRIBUTE";
      const source = distribute
        ? await tx.warehouse.findFirst({
            where: {
              id: await resolveDefaultWarehouseId(tx, tenantId),
              tenantId,
            },
            select: { id: true, name: true },
          })
        : null;
      // El nombre ya dice si es reparto o inventario («Primer recuento Barra 7/12/2026»).
      const reason = distribute
        ? `${inventory.name}: ${source!.name} → ${target.name}`
        : inventory.name;

      let changed = 0;
      let totalValue = 0;
      const sourceBelowZero: string[] = [];
      const cleanFromRaw: string[] = [];
      for (const item of items) {
        // Un artículo borrado después de contarlo se ajusta igual, sin valor.
        const product = productOf.get(item.productId);
        const state = product
          ? stockStateFor(product, item.state as StockState)
          : (item.state as StockState);
        const unitCost = product ? stockUnitCost(product, state) : 0;
        const value = roundMoney(item.actualQuantity * unitCost);
        totalValue += value;

        const current = await tx.stock.findFirst({
          where: {
            tenantId,
            productId: item.productId,
            warehouseId: target.id,
            state,
          },
          select: { id: true, quantity: true },
        });
        const before = current?.quantity ?? 0;
        const countedAt =
          countedAtOf.get(`${item.productId}:${item.state}`) ?? closedAt;
        // Lo que ha llegado después de contarlo se suma a lo contado.
        const arrived = await tx.stockMovement.aggregate({
          where: {
            productId: item.productId,
            warehouseId: target.id,
            state,
            arrivedAt: { gt: countedAt },
          },
          _sum: { quantity: true },
        });
        const after =
          Math.round(
            (item.actualQuantity + (arrived._sum.quantity ?? 0)) * 10000,
          ) / 10000;
        const delta = after - before;
        await tx.inventoryItem.update({
          where: { id: item.id },
          data: {
            theoreticalQuantity: before,
            difference: delta,
            unitCost,
            value,
            countedAt,
          },
        });
        if (delta === 0) {
          continue;
        }
        changed++;

        await this.setQuantity(tx, tenantId, item.productId, target.id, state, {
          set: after,
        });

        if (!distribute) {
          await tx.stockMovement.create({
            data: {
              productId: item.productId,
              warehouseId: target.id,
              type: "ADJUSTMENT",
              quantity: delta,
              unit: item.unit,
              originalQuantity: delta,
              originalUnit: ALREADY_IN_STOCK_UNIT,
              state,
              reason,
            },
          });
          continue;
        }

        // Reparto: lo que entra en el almacén sale de General (o vuelve a
        // General si se contó menos de lo que ya tenía el almacén). Lo
        // contado limpio sale del limpio de General; si allí no hay limpio,
        // sale del sucio, con los kilos sucios que hicieron falta (÷ 1 − merma).
        let sourceState: StockState = state;
        let sourceQty = delta;
        if (state === STOCK_CLEAN && delta > 0) {
          const sourceClean = await tx.stock.findFirst({
            where: {
              tenantId,
              productId: item.productId,
              warehouseId: source!.id,
              state: STOCK_CLEAN,
            },
            select: { quantity: true },
          });
          if (!sourceClean || sourceClean.quantity <= 0) {
            sourceState = STOCK_RAW;
            sourceQty = delta / wasteYieldFactor(product?.wastePercentage);
            cleanFromRaw.push(item.productId);
          }
        }
        const sourceAfter = await this.setQuantity(
          tx,
          tenantId,
          item.productId,
          source!.id,
          sourceState,
          { increment: -sourceQty },
        );
        if (sourceAfter < 0) {
          sourceBelowZero.push(item.productId);
        }
        const out =
          delta > 0
            ? {
                warehouseId: source!.id,
                quantity: sourceQty,
                state: sourceState,
              }
            : { warehouseId: target.id, quantity: -delta, state };
        const into =
          delta > 0
            ? { warehouseId: target.id, quantity: delta, state }
            : { warehouseId: source!.id, quantity: -delta, state };
        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            type: "EXIT",
            unit: item.unit,
            originalQuantity: out.quantity,
            originalUnit: ALREADY_IN_STOCK_UNIT,
            reason,
            ...out,
          },
        });
        await tx.stockMovement.create({
          data: {
            productId: item.productId,
            type: "ENTRANCE",
            unit: item.unit,
            originalQuantity: into.quantity,
            originalUnit: ALREADY_IN_STOCK_UNIT,
            reason,
            ...into,
          },
        });
      }

      totalValue = roundMoney(totalValue + recipes.value);
      await tx.inventory.update({
        where: { id: inventory.id },
        data: { totalValue },
      });

      return {
        success: true,
        data: {
          id: inventory.id,
          mode: inventory.mode,
          counted: inventory.items.length,
          changed,
          // Artículos sin contar que han pasado a 0.
          zeroed: uncounted.length,
          // Platos elaborados contados: suman valor, no mueven stock.
          recipes: recipes.counted,
          totalValue,
          // Reparto: artículos con los que General se ha quedado en negativo
          // (se contó más de lo que figuraba). Se corrige con un inventario
          // de General en modo ajuste.
          sourceBelowZero,
          // Reparto: artículos contados limpios que salieron del sucio de
          // General porque allí no figuraba limpio.
          cleanFromRaw,
        },
      };
    });
  }

  /**
   * Líneas a 0 para lo que figura en el almacén y nadie ha contado. Solo los
   * artículos que salen en la pantalla de recuento.
   */
  private async addUncountedAsZero(
    tx: any,
    tenantId: string,
    inventory: {
      id: string;
      warehouse: { id: string };
      items: { productId: string; state: string }[];
    },
  ): Promise<
    {
      id: string;
      productId: string;
      state: string;
      unit: string;
      actualQuantity: number;
    }[]
  > {
    const counted = new Set(
      inventory.items.map((i) => `${i.productId}:${i.state}`),
    );
    const stocks = await tx.stock.findMany({
      where: {
        tenantId,
        warehouseId: inventory.warehouse.id,
        quantity: { not: 0 },
        product: { tracksInventory: true, deletedAt: null },
      },
      select: {
        productId: true,
        state: true,
        product: { select: { referenceUnit: true, purchaseFormat: true } },
      },
    });
    const created = [];
    for (const s of stocks) {
      if (counted.has(`${s.productId}:${s.state}`)) {
        continue;
      }
      created.push(
        await tx.inventoryItem.create({
          data: {
            inventoryId: inventory.id,
            productId: s.productId,
            state: s.state,
            unit: s.product.referenceUnit || s.product.purchaseFormat || "ud",
            quantity: 0,
            actualQuantity: 0,
          },
        }),
      );
    }
    return created;
  }

  /** Fija o suma la cantidad de un artículo en un almacén; devuelve la nueva. */
  private async setQuantity(
    tx: any,
    tenantId: string,
    productId: string,
    warehouseId: string,
    state: StockState,
    change: { set: number } | { increment: number },
  ): Promise<number> {
    const row = await tx.stock.findFirst({
      where: { tenantId, productId, warehouseId, state },
      select: { id: true },
    });
    const data =
      "set" in change
        ? { quantity: change.set }
        : { quantity: { increment: change.increment } };
    if (row) {
      const updated = await tx.stock.update({
        where: { id: row.id },
        data: { ...data, lastUpdated: new Date() },
        select: { quantity: true },
      });
      return updated.quantity;
    }
    const quantity = "set" in change ? change.set : change.increment;
    await tx.stock.create({
      data: { tenantId, productId, warehouseId, state, quantity },
    });
    return quantity;
  }
}
