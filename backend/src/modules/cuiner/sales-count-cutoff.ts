import { madridDayString } from "../../common/utils/madrid-day.util";

/** Último recuento cerrado de un artículo en un almacén. */
export interface ProductCount {
  productId: string;
  warehouseId: string;
  countedAt: Date;
  quantity: number;
}

/** Recuento de un almacén entero: lo que no tiene línea estaba a 0. */
export interface FullCount {
  warehouseId: string;
  completedAt: Date;
}

/**
 * Último recuento de cada artículo en cada almacén. Lo contado ya refleja todo
 * lo vendido hasta ese momento, así que esas ventas no se restan otra vez.
 */
export class ProductCounts {
  private readonly byProduct = new Map<string, ProductCount[]>();

  constructor(
    counts: ProductCount[],
    private readonly fullCounts: FullCount[] = [],
  ) {
    // Del más reciente al más antiguo; de cada almacén solo cuenta el último.
    const sorted = [...counts].sort(
      (a, b) => b.countedAt.getTime() - a.countedAt.getTime(),
    );
    for (const count of sorted) {
      const list = this.byProduct.get(count.productId) ?? [];
      if (!list.some((c) => c.warehouseId === count.warehouseId)) {
        this.byProduct.set(count.productId, [...list, count]);
      }
    }
  }

  /** Almacén donde se contó por última vez con existencias. */
  lastLocation(productId: string): string | undefined {
    return this.byProduct.get(productId)?.find((c) => c.quantity > 0)
      ?.warehouseId;
  }

  /**
   * Momento hasta el que las ventas del artículo ya están contadas: su
   * recuento en el almacén del que salen o, si allí no se ha contado, el más
   * reciente del propio artículo en cualquier otro. Contar entero otro almacén
   * no dice nada de un artículo que no se guarda allí.
   */
  cutoff(
    productId: string,
    warehouseId: string,
    sellFirstIds: string[],
  ): Date | null {
    const own = (this.byProduct.get(productId) ?? []).map((c) => ({
      warehouseId: c.warehouseId,
      time: c.countedAt.getTime(),
    }));
    const all = [
      ...own,
      ...this.fullCounts.map((f) => ({
        warehouseId: f.warehouseId,
        time: f.completedAt.getTime(),
      })),
    ];
    const here = all.filter((c) => c.warehouseId === warehouseId);
    const relevant =
      here.length > 0
        ? all.filter(
            (c) =>
              c.warehouseId === warehouseId ||
              sellFirstIds.includes(c.warehouseId),
          )
        : own;
    return relevant.length > 0
      ? new Date(Math.max(...relevant.map((c) => c.time)))
      : null;
  }
}

/**
 * ¿La venta es posterior al recuento? Cuiner solo da el día del ticket, así que
 * la hora sale de cuándo llegó. El día descarta los tickets que llegan tarde.
 */
export function isSoldAfterCount(
  line: { fecha: Date; createdAt: Date },
  countedAt: Date | null,
): boolean {
  return (
    countedAt === null ||
    (line.createdAt > countedAt &&
      line.fecha.toISOString().slice(0, 10) >= madridDayString(countedAt))
  );
}
