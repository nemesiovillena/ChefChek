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
    select: {
      isPreferred: true,
      purchaseFormat: true,
      unitSize: true,
      unitsPerFormat: true,
      referenceUnitSize: true,
      purchasePrice: true,
    },
  });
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
