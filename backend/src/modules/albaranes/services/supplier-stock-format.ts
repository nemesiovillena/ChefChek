import { StockUnitProduct } from "../../../common/utils/stock-units.util";

/**
 * Artículo con el formato del proveedor que entrega, para convertir su línea a
 * stock: el mismo queso llega en bote de 2 kg de uno y por kilos de otro.
 * La ficha solo guarda el formato del preferente, así que para cualquier otro
 * proveedor mandan el tamaño y el precio de su oferta. Con el preferente, o sin
 * oferta de ese proveedor, manda la ficha.
 */
export async function withSupplierFormat<
  T extends StockUnitProduct & { id: string },
>(
  client: any,
  product: T,
  supplierId: string | null | undefined,
  tenantId: string,
): Promise<T> {
  if (!supplierId) {
    return product;
  }
  const offer = await client.productSupplierOffer.findFirst({
    where: { productId: product.id, supplierId, tenantId, deletedAt: null },
    select: SUPPLIER_FORMAT_OFFER_FIELDS,
  });
  return applySupplierOffer(product, offer);
}

/** Campos de la oferta que cambian el formato (para `select`). */
export const SUPPLIER_FORMAT_OFFER_FIELDS = {
  isPreferred: true,
  purchaseFormat: true,
  unitSize: true,
  unitsPerFormat: true,
  referenceUnitSize: true,
  purchasePrice: true,
} as const;

/** La ficha con el formato de una oferta ya leída (ver withSupplierFormat). */
export function applySupplierOffer<T extends StockUnitProduct>(
  product: T,
  offer: {
    isPreferred: boolean;
    purchaseFormat: string | null;
    unitSize: number | null;
    unitsPerFormat: number | null;
    referenceUnitSize: number | null;
    purchasePrice: number | null;
  } | null,
): T {
  if (!offer || offer.isPreferred) {
    return product;
  }
  return {
    ...product,
    purchaseFormat: offer.purchaseFormat || product.purchaseFormat,
    unitSize: offer.unitSize ?? product.unitSize,
    unitsPerFormat: offer.unitsPerFormat ?? product.unitsPerFormat,
    referenceUnitSize: offer.referenceUnitSize ?? product.referenceUnitSize,
    purchasePrice: offer.purchasePrice ?? product.purchasePrice,
  };
}
