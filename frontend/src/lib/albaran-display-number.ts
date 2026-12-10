// Números que pone el sistema cuando el albarán no trae uno (alta manual sin
// número, foto en la que no se leyó). Son internos: no se enseñan como número
// del proveedor. Deben coincidir con SYNTHETIC_NUMBER_PREFIXES del backend.
const SYNTHETIC_NUMBER_PREFIXES = ['MANUAL-', 'OCR-', 'FALLBACK-'];

/** Número del proveedor, o null si el que hay lo generó el sistema. */
export function supplierAlbaranNumber(albaranNumber: string | null | undefined): string | null {
  if (!albaranNumber) return null;
  return SYNTHETIC_NUMBER_PREFIXES.some((p) => albaranNumber.startsWith(p)) ? null : albaranNumber;
}

/** Lo que se enseña para identificar un albarán: su número, la referencia interna o «Sin número». */
export function albaranLabel(albaran: { albaranNumber?: string | null; internalNumber?: string | null }): string {
  return supplierAlbaranNumber(albaran.albaranNumber) || albaran.internalNumber || 'Sin número';
}
