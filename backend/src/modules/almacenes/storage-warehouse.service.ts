import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import { STOCK_CLEAN, STOCK_RAW } from "../../common/utils/stock-state.util";

/** De dónde sale el almacén: del propio artículo o de su categoría. */
export interface StorageWarehouse {
  warehouseId: string;
  warehouseName: string;
  source: "PRODUCT" | "CATEGORY";
  /** Categoría que lo decide, cuando `source` es CATEGORY. */
  categoryName: string | null;
}

/** Almacén de una línea de albarán. LINE = elegido a mano en esa línea. */
export interface LineDestination {
  warehouseId: string;
  warehouseName: string;
  source: "LINE" | "PRODUCT" | "CATEGORY";
  categoryName: string | null;
}

interface DestinationLine {
  id: string;
  matchedProductId: string | null;
  warehouseId?: string | null;
}

/**
 * Dónde se guarda cada artículo. Se elige una vez por categoría (las
 * subcategorías heredan de la de arriba) y un artículo puede ir a otro sitio o
 * quedar sin sitio decidido, y entonces tampoco sigue a su categoría.
 * Un almacén borrado o desactivado no cuenta: decide el siguiente nivel.
 */
@Injectable()
export class StorageWarehouseService {
  constructor(private readonly prisma: PrismaService) {}

  /** Almacén de cada artículo; los que no tienen sitio decidido no salen. */
  async resolveForProducts(
    tenantId: string,
    productIds: string[],
    client: any = this.prisma,
  ): Promise<Map<string, StorageWarehouse>> {
    return this.resolveProducts(
      tenantId,
      productIds,
      client,
      await this.activeWarehouseNames(tenantId, client),
    );
  }

  /**
   * Almacén de cada línea de albarán: el elegido en la línea, el del artículo o
   * el de su categoría. Las que no tienen ninguno no salen (van al almacén de
   * la cabecera).
   */
  async resolveForLines(
    tenantId: string,
    lines: DestinationLine[],
    client: any = this.prisma,
  ): Promise<Map<string, LineDestination>> {
    const names = await this.activeWarehouseNames(tenantId, client);
    const byProduct = await this.resolveProducts(
      tenantId,
      lines.flatMap((l) => (l.matchedProductId ? [l.matchedProductId] : [])),
      client,
      names,
    );
    const result = new Map<string, LineDestination>();
    for (const line of lines) {
      const usual = line.matchedProductId
        ? byProduct.get(line.matchedProductId)
        : undefined;
      const chosen = line.warehouseId ? names.get(line.warehouseId) : undefined;
      if (chosen !== undefined && line.warehouseId !== usual?.warehouseId) {
        result.set(line.id, {
          warehouseId: line.warehouseId!,
          warehouseName: chosen,
          source: "LINE",
          categoryName: null,
        });
      } else if (usual) {
        result.set(line.id, usual);
      }
    }
    return result;
  }

  /** Categorías de artículos y artículos que van a otro sitio, para la pantalla. */
  async list(tenantId: string) {
    const names = await this.activeWarehouseNames(tenantId, this.prisma);
    const active = (id: string | null) => (id && names.has(id) ? id : null);
    const [categories, products, undecided] = await Promise.all([
      this.prisma.category.findMany({
        where: { tenantId, context: "articles", deletedAt: null },
        select: {
          id: true,
          name: true,
          parentId: true,
          storageWarehouseId: true,
          _count: { select: { products: { where: { deletedAt: null } } } },
        },
        orderBy: { name: "asc" },
      }),
      this.prisma.product.findMany({
        where: { tenantId, deletedAt: null, storageWarehouseId: { not: null } },
        select: {
          id: true,
          name: true,
          storageWarehouseId: true,
          category: { select: { name: true } },
        },
        orderBy: { name: "asc" },
      }),
      this.prisma.product.findMany({
        where: { tenantId, deletedAt: null, storageUndecided: true },
        select: {
          id: true,
          name: true,
          category: { select: { name: true } },
        },
        orderBy: { name: "asc" },
      }),
    ]);
    return {
      categories: categories.map((c) => ({
        id: c.id,
        name: c.name,
        parentId: c.parentId,
        productCount: c._count.products,
        warehouseId: active(c.storageWarehouseId),
      })),
      products: products
        .filter((p) => active(p.storageWarehouseId))
        .map((p) => ({
          id: p.id,
          name: p.name,
          categoryName: p.category?.name ?? null,
          warehouseId: p.storageWarehouseId!,
        })),
      undecided: undecided.map((p) => ({
        id: p.id,
        name: p.name,
        categoryName: p.category?.name ?? null,
      })),
    };
  }

  /**
   * Artículos de un almacén: los que se guardan en él y los que tienen stock
   * en él aunque se guarden en otro sitio. Cada uno con lo que hay aquí y en
   * qué otros almacenes figura.
   */
  async listArticles(tenantId: string, warehouseId: string) {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: warehouseId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!warehouse) {
      throw new NotFoundException("Almacén no encontrado");
    }
    const products = await this.prisma.product.findMany({
      where: { tenantId, deletedAt: null, tracksInventory: true },
      select: {
        id: true,
        name: true,
        referenceUnit: true,
        purchaseFormat: true,
        category: { select: { name: true } },
        stocks: {
          where: { tenantId, quantity: { not: 0 } },
          select: {
            warehouseId: true,
            quantity: true,
            state: true,
            warehouse: { select: { name: true } },
          },
        },
        shelves: { where: { warehouseId }, select: { shelf: true } },
      },
      orderBy: { name: "asc" },
    });
    const homes = await this.resolveForProducts(
      tenantId,
      products.map((p) => p.id),
    );
    return products.flatMap((p) => {
      const home = homes.get(p.id);
      const here = p.stocks.filter((s) => s.warehouseId === warehouseId);
      const storedHere = home?.warehouseId === warehouseId;
      if (!storedHere && here.length === 0) {
        return [];
      }
      const quantityOf = (state: string) =>
        here.find((s) => s.state === state)?.quantity ?? 0;
      return [
        {
          id: p.id,
          name: p.name,
          categoryName: p.category?.name ?? null,
          unit: p.referenceUnit || p.purchaseFormat || "ud",
          shelf: p.shelves[0]?.shelf ?? null,
          quantity: quantityOf(STOCK_RAW),
          cleanQuantity: quantityOf(STOCK_CLEAN),
          /** Dónde se guarda si no es aquí; null si es aquí o sin decidir. */
          storedIn: storedHere ? null : (home?.warehouseName ?? null),
          elsewhere: p.stocks
            .filter((s) => s.warehouseId && s.warehouseId !== warehouseId)
            .map((s) => ({
              warehouseName: s.warehouse?.name ?? "",
              quantity: s.quantity,
              state: s.state,
            })),
        },
      ];
    });
  }

  async setCategory(
    tenantId: string,
    categoryId: string,
    warehouseId: string | null,
  ) {
    await this.assertWarehouse(tenantId, warehouseId);
    const { count } = await this.prisma.category.updateMany({
      where: { id: categoryId, tenantId, deletedAt: null },
      data: { storageWarehouseId: warehouseId },
    });
    if (count === 0) {
      throw new NotFoundException("Categoría no encontrada");
    }
    return { id: categoryId, warehouseId };
  }

  /** Con `null` el artículo vuelve a seguir a su categoría. */
  async setProduct(
    tenantId: string,
    productId: string,
    warehouseId: string | null,
  ) {
    await this.assertWarehouse(tenantId, warehouseId);
    const { count } = await this.prisma.product.updateMany({
      where: { id: productId, tenantId, deletedAt: null },
      data: { storageWarehouseId: warehouseId, storageUndecided: false },
    });
    if (count === 0) {
      throw new NotFoundException("Artículo no encontrado");
    }
    return { id: productId, warehouseId };
  }

  private async assertWarehouse(tenantId: string, warehouseId: string | null) {
    if (!warehouseId) {
      return;
    }
    const names = await this.activeWarehouseNames(tenantId, this.prisma);
    if (!names.has(warehouseId)) {
      throw new NotFoundException("El almacén no existe o no está activo");
    }
  }

  private async activeWarehouseNames(
    tenantId: string,
    client: any,
  ): Promise<Map<string, string>> {
    const rows: { id: string; name: string }[] =
      await client.warehouse.findMany({
        where: { tenantId, isActive: true, deletedAt: null },
        select: { id: true, name: true },
      });
    return new Map(rows.map((w) => [w.id, w.name]));
  }

  private async resolveProducts(
    tenantId: string,
    productIds: string[],
    client: any,
    names: Map<string, string>,
  ): Promise<Map<string, StorageWarehouse>> {
    const result = new Map<string, StorageWarehouse>();
    if (productIds.length === 0) {
      return result;
    }
    const [products, categories] = await Promise.all([
      client.product.findMany({
        where: { tenantId, id: { in: [...new Set(productIds)] } },
        select: {
          id: true,
          categoryId: true,
          storageWarehouseId: true,
          storageUndecided: true,
        },
      }),
      client.category.findMany({
        where: { tenantId, deletedAt: null },
        select: {
          id: true,
          name: true,
          parentId: true,
          storageWarehouseId: true,
        },
      }),
    ]);
    const categoryById = new Map<string, any>(
      categories.map((c: any) => [c.id, c]),
    );
    for (const product of products) {
      if (product.storageUndecided) {
        continue;
      }
      if (names.has(product.storageWarehouseId)) {
        result.set(product.id, {
          warehouseId: product.storageWarehouseId,
          warehouseName: names.get(product.storageWarehouseId)!,
          source: "PRODUCT",
          categoryName: null,
        });
        continue;
      }
      const visited = new Set<string>();
      let category = categoryById.get(product.categoryId);
      while (category && !visited.has(category.id)) {
        if (names.has(category.storageWarehouseId)) {
          result.set(product.id, {
            warehouseId: category.storageWarehouseId,
            warehouseName: names.get(category.storageWarehouseId)!,
            source: "CATEGORY",
            categoryName: category.name,
          });
          break;
        }
        visited.add(category.id);
        category = categoryById.get(category.parentId);
      }
    }
    return result;
  }
}
