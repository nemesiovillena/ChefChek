'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { Button } from '@/components/ui/button';
import {
  useAgreedPricesToReview,
  useReviewAgreedPrices,
  type AgreedPriceDecision,
  type AgreedPriceGroup,
  type AgreedPriceReviewResult,
} from '@/hooks/use-agreed-price-review';
import { AgreedPriceReviewRow } from './agreed-price-review-row';

const GROUPS: { id: AgreedPriceGroup; label: string; help: string }[] = [
  {
    id: 'DOWN',
    label: 'Ha bajado',
    help: 'Ahora pagas menos de lo pactado. Si lo actualizas, ChefChek te avisará en cuanto vuelva a subir.',
  },
  {
    id: 'UP',
    label: 'Ha subido',
    help: 'Ahora pagas más de lo pactado. Acepta la subida, o mantén el pactado para reclamarla al proveedor.',
  },
  {
    id: 'LARGE',
    label: 'Diferencia grande',
    help: 'Más de un 20 %. Mira antes en la ficha si el formato del artículo está bien.',
  },
];

/** Pactados que ya no coinciden con el último precio pagado, para decidirlos de una vez. */
export function AgreedPriceReview({ canManage }: { canManage: boolean }) {
  const notify = useNotification();
  const { data, isLoading, error, refetch } = useAgreedPricesToReview();
  const review = useReviewAgreedPrices();
  const [chosen, setChosen] = useState<AgreedPriceGroup | null>(null);
  const [undo, setUndo] = useState<{ message: string; previous: AgreedPriceReviewResult['previous'] } | null>(null);

  if (isLoading) {
    return (
      <p role="status" className="flex items-center justify-center gap-2 py-16 text-text-muted">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> Buscando pactados por repasar…
      </p>
    );
  }
  if (error || !data) {
    return (
      <div className="space-y-3 py-10 text-center">
        <p role="alert" className="text-error">
          No se pudieron cargar los precios pactados{error ? `: ${error.message}` : ''}
        </p>
        <Button variant="outline" className="h-11 px-4" onClick={() => refetch()}>
          Volver a intentarlo
        </Button>
      </div>
    );
  }

  const count = (id: AgreedPriceGroup) => data.filter((r) => r.group === id).length;
  // Sin elegir, el primer grupo que tenga algo pendiente.
  const active = GROUPS.find((g) => g.id === chosen) ?? GROUPS.find((g) => count(g.id) > 0) ?? GROUPS[0];
  const rows = data.filter((r) => r.group === active.id);

  const decide = async (decisions: AgreedPriceDecision[], message: string, canUndo = true) => {
    setChosen(active.id);
    try {
      const result = await review.mutateAsync(decisions);
      setUndo(canUndo ? { message, previous: result.previous } : null);
    } catch (e) {
      notify({
        type: 'error',
        title: 'No se pudo guardar',
        message: e instanceof Error ? e.message : 'Vuelve a intentarlo',
      });
    }
  };

  return (
    <section aria-label="Precios pactados por repasar">
      <p aria-live="polite" className="text-text-soft">
        {data.length === 0
          ? 'Todos los precios pactados coinciden con lo que pagas. Cuando cambie alguno, aparecerá aquí.'
          : `${data.length === 1 ? 'Queda 1 artículo' : `Quedan ${data.length} artículos`} por repasar.`}
      </p>

      {data.length > 0 && (
        <>
          <div role="group" aria-label="Tipo de cambio" className="my-4 flex flex-wrap gap-2">
            {GROUPS.map((g) => (
              <Button
                key={g.id}
                variant={g.id === active.id ? 'default' : 'outline'}
                aria-pressed={g.id === active.id}
                className="h-11 px-4"
                onClick={() => setChosen(g.id)}
              >
                {g.label} ({count(g.id)})
              </Button>
            ))}
          </div>
          {rows.length === 0 ? (
            <p className="py-8 text-text-muted">Este grupo está repasado. Elige otro para seguir.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft pb-4">
                <p className="max-w-[60ch] text-text-muted">{active.help}</p>
                {canManage && active.id !== 'LARGE' && rows.length > 1 && (
                  <Button
                    className="h-11 px-4"
                    disabled={review.isPending}
                    onClick={() =>
                      decide(
                        rows.map((r) => ({ offerId: r.offerId, action: 'USE_CURRENT' })),
                        `${rows.length} pactados puestos al precio de ahora`,
                      )
                    }
                  >
                    {active.id === 'UP' ? 'Aceptar' : 'Actualizar'} los {rows.length}
                  </Button>
                )}
              </div>
              <ul>
                {rows.map((row) => (
                  <AgreedPriceReviewRow
                    key={row.offerId}
                    row={row}
                    canManage={canManage}
                    isSaving={review.isPending}
                    onDecide={(decision, message) => decide([decision], message)}
                  />
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {undo && (
        <div
          role="status"
          className="sticky bottom-24 z-30 mr-16 mt-4 flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-raised py-2 pl-4 pr-2 text-text-strong md:bottom-6 md:max-w-xl"
        >
          <span className="min-w-0 [overflow-wrap:anywhere]">{undo.message}</span>
          <Button
            variant="outline"
            className="h-11 px-4"
            disabled={review.isPending}
            onClick={() =>
              decide(
                undo.previous.map((p) => ({ ...p, action: 'RESTORE' })),
                '',
                false,
              )
            }
          >
            Deshacer
          </Button>
        </div>
      )}
    </section>
  );
}
