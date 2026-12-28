'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CheckCircle, Loader2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { resolveErrorMessage } from '@/hooks/use-api';
import {
  useStockUnitReview,
  type StockUnitReviewItem,
} from '@/hooks/use-stock-unit-review';

const qty = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 3 });

/**
 * Revisión de unidades: el stock se guarda en la unidad de las recetas (kg, L,
 * ud), y estos artículos recibieron cantidades en otra unidad (bolsas, cajas…).
 * Cada tarjeta propone la cantidad corregida; se confirma, se elige entre las
 * dos cuentas (caja entera o unidad suelta) o se escribe a mano.
 */
export default function StockUnitReviewTab() {
  const { items, isLoading, confirm } = useStockUnitReview();

  if (isLoading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-text-strong">Revisar unidades</h2>
        <p className="mt-1 text-sm text-text-muted">
          El stock se guarda en la unidad de las recetas (kilos, litros o unidades). Estos artículos recibieron
          cantidades en otra unidad. Cada cambio queda apuntado en Movimientos con la cantidad de antes.
        </p>
      </div>

      {items.length === 0 ? (
        <Card className="p-12 text-center">
          <CheckCircle className="mx-auto h-10 w-10 text-text-muted" />
          <p className="mt-3 text-sm text-text-muted">No queda nada por revisar.</p>
        </Card>
      ) : (
        <>
          <p className="text-sm font-medium">
            {items.length === 1 ? 'Queda 1 artículo' : `Quedan ${items.length} artículos`}
          </p>
          <div className="space-y-3">
            {items.map((item) => (
              <ReviewCard
                // Al cambiar la propuesta (p. ej. tras corregir la ficha) la tarjeta se reinicia.
                key={`${item.productId}:${item.unitSize}:${item.rows.map((r) => `${r.stockId}=${r.quantity}`).join(',')}`}
                item={item}
                saving={confirm.isPending && confirm.variables?.productId === item.productId}
                onConfirm={(rows) => confirm.mutateAsync({ productId: item.productId, rows })}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ReviewCard({
  item,
  saving,
  onConfirm,
}: {
  item: StockUnitReviewItem;
  saving: boolean;
  onConfirm: (rows: { stockId: string; quantity: number }[]) => Promise<unknown>;
}) {
  const unit = item.referenceUnit || 'ud';
  // Cantidad elegida por fila, como texto del campo; vacía si falta decidir.
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(item.rows.map((r) => [r.stockId, r.proposal === null ? '' : String(r.proposal)])),
  );
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = item.rows.map((r) => ({
    stockId: r.stockId,
    quantity: Number((values[r.stockId] ?? '').replace(',', '.')),
    filled: (values[r.stockId] ?? '').trim() !== '',
  }));
  const ready = parsed.every((p) => p.filled && Number.isFinite(p.quantity));

  const handleConfirm = async () => {
    setError(null);
    try {
      await onConfirm(parsed.map(({ stockId, quantity }) => ({ stockId, quantity })));
    } catch (err) {
      setError(resolveErrorMessage(err, 'No se pudo guardar'));
    }
  };

  return (
    <Card className="p-4 space-y-3">
      <div className="space-y-1">
        <p className="font-medium">{item.name}</p>
        <p className="text-sm text-text-muted">
          Lo compras en <b className="text-text-default">{item.purchaseFormat || 'formato sin nombre'}</b> ·{' '}
          {item.unitsPerFormat} {item.unitsPerFormat === 1 ? 'unidad' : 'unidades'} de {qty(item.referenceUnitSize)}{' '}
          {unit} = {qty(item.unitSize)} {unit} por formato
        </p>
        {item.reasons.map((r) => (
          <p key={r} className="text-sm text-text-muted">
            {r}
          </p>
        ))}
      </div>

      <div className="space-y-2">
        {item.rows.map((row) => {
          const value = values[row.stockId] ?? '';
          const setValue = (v: string) => setValues((prev) => ({ ...prev, [row.stockId]: v }));
          return (
            <div key={row.stockId} className="rounded-lg bg-surface-sunken p-3 space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                <span className="text-text-muted">
                  {row.warehouseName} · ahora {qty(row.quantity)}
                </span>
                {!editing && row.proposal !== null && (
                  <span className="font-medium">
                    Será {qty(row.proposal)} {unit}
                  </span>
                )}
              </div>
              {row.options.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {row.options.map((o) => {
                    const active = value !== '' && Number(value) === o.quantity;
                    return (
                      <button
                        key={o.label}
                        type="button"
                        onClick={() => setValue(String(o.quantity))}
                        className={`rounded-lg border p-2 text-left text-sm transition-colors ${
                          active ? 'border-primary bg-primary/10' : 'border-line hover:bg-surface'
                        }`}
                      >
                        {o.label}: <b>{qty(o.quantity)} {unit}</b>
                      </button>
                    );
                  })}
                </div>
              )}
              {(editing || (row.proposal === null && row.options.length === 0)) && (
                <div className="flex items-center gap-2">
                  <Input
                    inputMode="decimal"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder="Cantidad"
                    className="w-32 text-base sm:text-sm"
                  />
                  <span className="text-sm text-text-muted">{unit}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {error && <p className="text-sm text-error">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button onClick={handleConfirm} disabled={!ready || saving}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {editing ? 'Guardar' : 'Correcto'}
        </Button>
        {!editing && (
          <Button variant="outline" onClick={() => setEditing(true)}>
            Otra cantidad
          </Button>
        )}
        <Link
          href={`/dashboard/articulos?productId=${item.productId}&tab=proveedor-stock&volver=${encodeURIComponent('/dashboard/warehouse?tab=revisar')}`}
          className={buttonVariants({ variant: 'outline' })}
        >
          Abrir ficha
        </Link>
      </div>
    </Card>
  );
}
