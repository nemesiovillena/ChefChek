interface AgreedOffer {
  agreedPrice: number | null;
  agreedKeptAtPrice?: number | null;
  purchasePrice: number;
  unitSize: number;
  referenceUnit: string;
}

export const roundAgreed = (n: number) => Math.round(n * 10000) / 10000;

/** «kg», «kilo» y «kilos» son la misma unidad: la primera letra las distingue. */
const unitKey = (unit: string) => unit.trim().toLowerCase().charAt(0) || "u";

/**
 * El pactado va por unidad de referencia. Al corregir a mano el contenido de un
 * formato (litros a botellas, una caja mal apuntada) el trato con el proveedor
 * no cambia, así que se reexpresa en la unidad nueva. Si en la misma edición
 * cambia el precio y la unidad es la misma, es otra caja: el pactado por kilo,
 * litro o unidad sigue valiendo.
 */
export function agreedFieldsAfterFormatEdit(
  before: AgreedOffer,
  after: Pick<AgreedOffer, "purchasePrice" | "unitSize" | "referenceUnit">,
): { agreedPrice?: number; agreedKeptAtPrice?: number } {
  if (
    !before.agreedPrice ||
    before.agreedPrice <= 0 ||
    before.unitSize <= 0 ||
    after.unitSize <= 0 ||
    Math.abs(before.unitSize - after.unitSize) < 1e-9
  ) {
    return {};
  }
  const sameUnit =
    unitKey(before.referenceUnit) === unitKey(after.referenceUnit);
  const samePrice = Math.abs(before.purchasePrice - after.purchasePrice) < 1e-9;
  if (sameUnit && !samePrice) {
    return {};
  }
  const factor = before.unitSize / after.unitSize;
  return {
    agreedPrice: roundAgreed(before.agreedPrice * factor),
    ...(before.agreedKeptAtPrice
      ? { agreedKeptAtPrice: roundAgreed(before.agreedKeptAtPrice * factor) }
      : {}),
  };
}
