/**
 * Por encima de esta diferencia entre proveedores no se trata como oferta:
 * casi siempre es un formato mal puesto (un bote de 2 kg guardado como 1 kg).
 */
export const MAX_CREDIBLE_DISCOUNT = 0.4;

/** Precio de la oferta por unidad de referencia del artículo. */
export function offerReferencePrice(offer: {
  purchasePrice: number;
  unitSize: number;
}): number {
  return offer.purchasePrice / (offer.unitSize > 0 ? offer.unitSize : 1);
}
