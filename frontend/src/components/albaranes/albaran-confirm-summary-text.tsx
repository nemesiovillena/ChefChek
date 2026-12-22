import { formatEuro, formatPercent } from '@/lib/utils';
import type { AlbaranConfirmSummary, PriceChange } from '@/lib/albaran-confirm-summary';

const MAX_LISTED = 3;

function PriceChangeItem({ change }: { change: PriceChange }) {
  return (
    <li>
      {change.name}: {formatEuro(change.previous)} → {formatEuro(change.next)}{' '}
      <span className={change.percent > 0 ? 'text-error' : 'text-success'}>{formatPercent(change.percent, 1, true)}</span>
    </li>
  );
}

/** Resumen corto, siempre visible encima del botón de confirmar. */
export function AlbaranConfirmSummaryLine({
  summary,
}: {
  summary: AlbaranConfirmSummary;
}) {
  // Sin líneas confirmadas, confirmar no mete nada en el almacén ni toca precios.
  if (summary.stockLines === 0) {
    return (
      <p className="text-sm text-warning">
        Ninguna línea está confirmada: al confirmar no entrará nada en el almacén ni cambiará ningún
        precio. Revisa las líneas antes.
      </p>
    );
  }
  const parts = [
    summary.priceChanges.length === 0
      ? 'ningún precio cambia'
      : `${summary.priceChanges.length} ${summary.priceChanges.length === 1 ? 'precio cambia' : 'precios cambian'}`,
  ];
  if (summary.newProducts.length > 0) {
    parts.push(
      `${summary.newProducts.length} ${summary.newProducts.length === 1 ? 'artículo nuevo' : 'artículos nuevos'}`,
    );
  }
  return (
    <div className="text-sm text-text-default">
      <p>
        <span className="font-medium text-text-strong">Al confirmar:</span> {parts.join(' · ')}. No se puede deshacer.
      </p>
      {summary.destinations.length > 0 && (
        <p className="mt-1">
          <span className="font-medium text-text-strong">Entrará:</span>{' '}
          {summary.destinations
            .map((d) => `${d.lines} ${d.lines === 1 ? 'línea' : 'líneas'} en ${d.name}`)
            .join(' · ')}
          .
        </p>
      )}
      {summary.priceChanges.length > 0 && (
        <ul className="mt-1 list-disc pl-5 text-xs text-text-soft">
          {summary.priceChanges.slice(0, MAX_LISTED).map((c) => (
            <PriceChangeItem key={c.name} change={c} />
          ))}
          {summary.priceChanges.length > MAX_LISTED && <li>y {summary.priceChanges.length - MAX_LISTED} más</li>}
        </ul>
      )}
    </div>
  );
}

/** Contenido de la ventana que sale solo con subidas grandes o artículos nuevos. */
export function AlbaranConfirmReviewDetails({ summary }: { summary: AlbaranConfirmSummary }) {
  return (
    <div className="space-y-3 text-sm">
      {summary.bigChanges.length > 0 && (
        <div>
          <p className="font-medium text-text-strong">Precios que cambian mucho</p>
          <ul className="mt-1 list-disc pl-5 text-text-soft">
            {summary.bigChanges.map((c) => (
              <PriceChangeItem key={c.name} change={c} />
            ))}
          </ul>
        </div>
      )}
      {summary.newProducts.length > 0 && (
        <div>
          <p className="font-medium text-text-strong">Se crearán estos artículos</p>
          <ul className="mt-1 list-disc pl-5 text-text-soft">
            {summary.newProducts.map((name, i) => (
              <li key={`${name}-${i}`}>{name}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
