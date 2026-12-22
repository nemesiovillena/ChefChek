export interface WarehouseStock {
  warehouseId: string;
  quantity: number;
}

const round = (n: number) => Math.round(n * 10000) / 10000;

/**
 * Reparte lo vendido de un artículo entre almacenes: primero lo que haya en los
 * marcados para vender antes (las cavas) y el resto del almacén habitual, que
 * es el único que puede quedar en negativo.
 */
export function splitSaleByWarehouse(
  quantity: number,
  sellFirstStocks: WarehouseStock[],
  usualWarehouseId: string,
): WarehouseStock[] {
  const parts: WarehouseStock[] = [];
  let pending = round(quantity);
  for (const stock of sellFirstStocks) {
    const taken = round(Math.min(pending, stock.quantity));
    if (taken <= 0) {
      continue;
    }
    parts.push({ warehouseId: stock.warehouseId, quantity: taken });
    pending = round(pending - taken);
  }
  if (pending > 0) {
    parts.push({ warehouseId: usualWarehouseId, quantity: pending });
  }
  return parts;
}
