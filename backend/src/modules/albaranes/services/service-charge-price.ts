import { AlbaranStatus } from "@prisma/client";
import { resolveAlbaranLineCost } from "../../../common/utils/albaran-line-cost.util";

const MIN_RELATIVE_CHANGE = 0.1;
/** Repartir céntimos entre envases (0,07 / 3) no es un cambio de importe. */
const MIN_ABSOLUTE_CHANGE = 0.01;

/** Cargos confirmados que se miran hacia atrás por proveedor. */
const HISTORY_LIMIT = 100;

/**
 * Importes que este proveedor ya ha cobrado por un cargo sin stock (portes,
 * punto verde...), del más reciente al más antiguo. El albarán en curso no
 * cuenta.
 */
export async function previousChargeAmounts(
  client: any,
  params: {
    tenantId: string;
    productId: string;
    supplierId: string;
    albaranId?: string;
  },
): Promise<number[]> {
  const lines = await client.albaranLine.findMany({
    where: {
      matchedProductId: params.productId,
      unitPrice: { gt: 0 },
      albaran: {
        tenantId: params.tenantId,
        supplierId: params.supplierId,
        status: { in: [AlbaranStatus.CONFIRMADO, AlbaranStatus.ARCHIVADO] },
        deletedAt: null,
        ...(params.albaranId ? { id: { not: params.albaranId } } : {}),
      },
    },
    select: {
      quantity: true,
      unitPrice: true,
      totalPrice: true,
      albaran: { select: { applyDiscountToCost: true } },
    },
    orderBy: [{ albaran: { date: "desc" } }, { lineOrder: "desc" }],
    take: HISTORY_LIMIT,
  });
  return lines
    .map((line: any) =>
      resolveAlbaranLineCost({
        applyDiscountToCost: !!line.albaran.applyDiscountToCost,
        quantity: Number(line.quantity),
        unitPrice: Number(line.unitPrice),
        totalPrice: line.totalPrice === null ? null : Number(line.totalPrice),
      }),
    )
    .filter((amount: number) => amount > 0);
}

/**
 * Un mismo artículo reúne los cargos de todos los proveedores, así que el
 * precio del artículo es el del último que entregó y no sirve para comparar.
 * Hay cambio solo si el importe no se parece a ninguno de los que ese
 * proveedor ya cobraba: el punto verde trae varios según el envase.
 */
export function detectChargeChange(
  amount: number,
  previousAmounts: number[],
): { previousAmount: number; percentageChange: number } | null {
  if (previousAmounts.length === 0) {
    return null;
  }
  const isKnown = previousAmounts.some((previous) => {
    const difference = Math.abs(amount - previous);
    return (
      difference < MIN_ABSOLUTE_CHANGE ||
      difference / previous <= MIN_RELATIVE_CHANGE
    );
  });
  if (isKnown) {
    return null;
  }
  const previousAmount = previousAmounts[0];
  return {
    previousAmount,
    percentageChange:
      (Math.abs(amount - previousAmount) / previousAmount) * 100,
  };
}
