import type { CheaperSupplier } from '@/hooks/use-supplier-comparison';
import { normalizeUnitSymbol } from '@/lib/unit-symbols';
import { formatEuro } from '@/lib/utils';

const roundCents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function formatPurchaseDate(iso: string): string {
  const date = new Date(iso);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** Aviso bajo un artículo de la lista: otro proveedor lo tiene más barato. */
export function CheaperSupplierNotice({ cheaper }: { cheaper?: CheaperSupplier }) {
  if (!cheaper) return null;
  const symbol = normalizeUnitSymbol(cheaper.referenceUnit);
  const unit = symbol === 'und' ? 'ud' : (symbol ?? cheaper.referenceUnit);
  // Se redondea antes de restar: el ahorro cuadra con los precios que se ven.
  const ownPrice = roundCents(cheaper.ownPrice);
  const otherPrice = roundCents(cheaper.otherPrice);
  const other = `${formatEuro(otherPrice)}/${unit}`;

  return (
    <p className="w-full pl-8 text-sm text-[var(--on-surface-variant)]">
      {cheaper.kind === 'CHEAPER' ? (
        <>
          <strong className="font-semibold text-[var(--saving)]">
            {cheaper.supplierName}: {other}
          </strong>
          , ahorras {formatEuro(ownPrice - otherPrice)}/{unit}.{' '}
          {cheaper.lastPurchaseAt
            ? `Última compra: ${formatPurchaseDate(cheaper.lastPurchaseAt)}`
            : 'Precio de tarifa, sin compras todavía'}
        </>
      ) : (
        <>
          <strong className="font-semibold text-[var(--warning)]">Revisa el formato.</strong>{' '}
          {cheaper.supplierName} sale a {other} y aquí a {formatEuro(ownPrice)}/{unit}: es
          demasiada diferencia
        </>
      )}
    </p>
  );
}
