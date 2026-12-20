import type { ProductSupplierOffer } from '@/hooks/use-products';

/** Formato/cantidad por unidad + precio: mismo shape para alta y edición de oferta. */
export interface OfferFormatState {
  purchasePrice: string;
  purchaseFormat: string;
  referenceUnit: string;
  unitsPerFormat: string;
  referenceUnitSize: string;
}

/** Oferta abierta con el lápiz y lo que se lleva tecleado en ella. */
export interface SupplierOfferEdit {
  offerId: string;
  initial: OfferFormatState;
  values: OfferFormatState;
}

export function startOfferEdit(
  offer: ProductSupplierOffer,
  baseReferenceUnit?: string,
): SupplierOfferEdit {
  const initial: OfferFormatState = {
    purchasePrice: String(offer.purchasePrice),
    purchaseFormat: offer.purchaseFormat || '',
    referenceUnit: offer.referenceUnit || baseReferenceUnit || '',
    unitsPerFormat: String(offer.unitsPerFormat || 1),
    referenceUnitSize: String(offer.referenceUnitSize || 1),
  };
  return { offerId: offer.id, initial, values: initial };
}

export function hasOfferEditChanges({ initial, values }: SupplierOfferEdit): boolean {
  return (Object.keys(initial) as Array<keyof OfferFormatState>).some(
    (field) => initial[field] !== values[field],
  );
}

/** Datos para guardar la oferta, o null si el precio no es válido. */
export function offerEditPayload({ offerId, values }: SupplierOfferEdit) {
  const purchasePrice = parseFloat(values.purchasePrice);
  if (isNaN(purchasePrice) || purchasePrice < 0) return null;
  return {
    offerId,
    purchasePrice,
    purchaseFormat: values.purchaseFormat || undefined,
    referenceUnit: values.referenceUnit || undefined,
    unitsPerFormat: parseInt(values.unitsPerFormat) || undefined,
    referenceUnitSize: parseFloat(values.referenceUnitSize) || undefined,
  };
}
