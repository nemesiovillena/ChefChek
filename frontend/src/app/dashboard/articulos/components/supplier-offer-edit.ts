import type { ProductSupplierOffer } from '@/hooks/use-products';
import { toFormatPrice, type PriceBasis } from '@/lib/price-basis';

/** Formato/cantidad por unidad + precio: mismo shape para alta y edición de oferta. */
export interface OfferFormatState {
  purchasePrice: string;
  /** A qué corresponde el precio escrito; al servidor va siempre el del formato. */
  priceBasis: PriceBasis;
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
    priceBasis: 'format',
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

/** Precio del formato entero a partir de lo escrito; NaN si no es un número. */
export function offerFormatPrice(values: OfferFormatState): number {
  return toFormatPrice(
    parseFloat(values.purchasePrice),
    values.priceBasis,
    parseInt(values.unitsPerFormat) || 1,
    parseFloat(values.referenceUnitSize) || 1,
  );
}

/** Datos para guardar la oferta, o null si el precio no es válido. */
export function offerEditPayload({ offerId, values }: SupplierOfferEdit) {
  const purchasePrice = offerFormatPrice(values);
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
