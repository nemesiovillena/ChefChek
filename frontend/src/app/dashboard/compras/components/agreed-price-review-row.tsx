import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { AgreedPriceDecision, AgreedPriceRow } from '@/hooks/use-agreed-price-review';
import { referenceUnitLabel } from '@/lib/unit-symbols';
import { cn, formatPercent, formatUnitPrice } from '@/lib/utils';

interface AgreedPriceReviewRowProps {
  row: AgreedPriceRow;
  canManage: boolean;
  isSaving: boolean;
  onDecide: (decision: AgreedPriceDecision, message: string) => void;
}

/** Un pactado que no coincide con lo que se paga ahora, con sus salidas. */
export function AgreedPriceReviewRow({ row, canManage, isSaving, onDecide }: AgreedPriceReviewRowProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const unit = referenceUnitLabel(row.product.referenceUnit);
  const price = (value: number) => `${formatUnitPrice(value)}/${unit}`;
  const up = row.changePercent > 0;
  const inputId = `agreed-${row.offerId}`;

  const saveDraft = (e: React.FormEvent) => {
    e.preventDefault();
    const value = Number((draft ?? '').trim().replace(',', '.'));
    if (!(value > 0)) {
      setInvalid(true);
      return;
    }
    onDecide(
      { offerId: row.offerId, action: 'SET', agreedPrice: value },
      `${row.product.name}: pactado ${price(value)}`,
    );
  };

  return (
    <li className="grid gap-x-5 gap-y-2 border-b border-line-soft py-3 lg:grid-cols-[minmax(0,1fr)_15rem_auto] lg:items-center">
      <div className="min-w-0">
        <p className="font-medium text-text-strong [overflow-wrap:anywhere]">{row.product.name}</p>
        <p className="text-sm text-text-muted">{row.supplier.name}</p>
      </div>
      <div className="tabular-nums">
        <p className="text-text-default">Ahora {price(row.currentPrice)}</p>
        <p className="text-sm text-text-muted">
          Pactado {price(row.agreedPrice)}{' '}
          <span className={cn('font-medium', up ? 'text-error' : 'text-success')}>
            {up ? 'sube' : 'baja'} {formatPercent(Math.abs(row.changePercent), 0)}
          </span>
        </p>
      </div>
      {canManage &&
        (draft !== null ? (
          <form onSubmit={saveDraft} noValidate className="flex flex-wrap items-end gap-2">
            <div>
              <Label htmlFor={inputId}>Pactado, €/{unit}</Label>
              <Input
                id={inputId}
                autoFocus
                inputMode="decimal"
                value={draft}
                aria-invalid={invalid}
                aria-describedby={invalid ? `${inputId}-error` : undefined}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setInvalid(false);
                }}
                className="mt-1 h-11 w-28"
              />
            </div>
            <Button type="submit" className="h-11 px-4" disabled={isSaving}>
              Guardar
            </Button>
            <Button type="button" variant="outline" className="h-11 px-4" onClick={() => setDraft(null)}>
              Cancelar
            </Button>
            {invalid && (
              <p id={`${inputId}-error`} role="alert" className="w-full text-sm text-error">
                Escribe un precio mayor que 0
              </p>
            )}
          </form>
        ) : (
          <div className="flex flex-wrap gap-2 lg:justify-end">
            <Button
              variant="outline"
              className="h-11 grow px-4 lg:grow-0"
              disabled={isSaving}
              aria-label={`${row.group === 'UP' ? 'Aceptar subida' : 'Usar precio de ahora'}: ${row.product.name}`}
              onClick={() =>
                onDecide(
                  { offerId: row.offerId, action: 'USE_CURRENT' },
                  `${row.product.name}: pactado ${price(row.currentPrice)}`,
                )
              }
            >
              {row.group === 'UP' ? 'Aceptar subida' : 'Usar precio de ahora'}
            </Button>
            {row.group !== 'DOWN' && (
              <Button
                variant="outline"
                className="h-11 grow px-4 lg:grow-0"
                disabled={isSaving}
                aria-label={`Mantener el pactado: ${row.product.name}`}
                onClick={() =>
                  onDecide(
                    { offerId: row.offerId, action: 'KEEP' },
                    `${row.product.name}: se mantiene ${price(row.agreedPrice)}`,
                  )
                }
              >
                Mantener
              </Button>
            )}
            <Button
              variant="outline"
              className="h-11 grow px-4 lg:grow-0"
              aria-label={`Otro precio: ${row.product.name}`}
              onClick={() => {
                setInvalid(false);
                setDraft(String(row.currentPrice).replace('.', ','));
              }}
            >
              Otro precio
            </Button>
            {row.group === 'LARGE' && (
              <Link
                href={`/dashboard/articulos?productId=${row.product.id}&tab=proveedor-stock`}
                aria-label={`Ver ficha: ${row.product.name}`}
                className="inline-flex h-11 items-center rounded-lg px-3 text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                Ver ficha
              </Link>
            )}
          </div>
        ))}
    </li>
  );
}
