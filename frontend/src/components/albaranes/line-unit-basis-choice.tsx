'use client';

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { cn, formatQuantity } from '@/lib/utils';
import { updateLine } from '@/lib/api-albaran';
import type { AlbaranLine, LineUnitBasis } from '@/lib/api-albaran';
import { useNotification } from '@/components/notification-system';
import { referenceUnitLabel } from '@/components/albaranes/line-price-preview';

interface LineUnitBasisChoiceProps {
  albaranId: string;
  line: AlbaranLine;
  /** Albarán aún sin confirmar: se puede elegir o cambiar. */
  editable: boolean;
  onSaved: () => void;
}

/**
 * «ud» de un artículo que va en formato de varias (caja 3 × 5 l) cuando el
 * precio no se parece ni al de la caja ni al de la garrafa. El usuario dice
 * qué es; sin respuesta el albarán no se puede confirmar, porque precio y
 * stock saldrían mal. Ya elegido, se puede cambiar mientras no se confirme.
 */
export function LineUnitBasisChoice({ albaranId, line, editable, onSaved }: LineUnitBasisChoiceProps) {
  const addNotification = useNotification();
  const [saving, setSaving] = useState<LineUnitBasis | null>(null);
  const preview = line.pricePreview;
  if (!preview?.needsBasis) return null;

  const chosen = line.unitBasis ?? null;
  const unit = referenceUnitLabel(preview.referenceUnit);
  const options: { value: LineUnitBasis; label: string; size: number }[] = [
    { value: 'SINGLE', label: 'Una unidad suelta', size: preview.referenceUnitSize },
    { value: 'FORMAT', label: preview.purchaseFormat?.trim() || 'El formato entero', size: preview.unitSize },
  ];

  if (!editable) {
    const picked = options.find((o) => o.value === chosen);
    if (!picked) return null;
    return (
      <p className="mt-1 text-xs text-text-muted">
        1 ud = {picked.label.toLowerCase()} ({formatQuantity(picked.size)} {unit})
      </p>
    );
  }

  const choose = async (value: LineUnitBasis) => {
    if (value === chosen) return;
    setSaving(value);
    try {
      await updateLine(albaranId, line.id, { unitBasis: value });
      onSaved();
    } catch (err) {
      addNotification({
        type: 'error',
        title: 'No se pudo guardar',
        message: err instanceof Error ? err.message : 'Error al guardar qué es 1 ud',
      });
    } finally {
      setSaving(null);
    }
  };

  return (
    <div
      role="group"
      aria-label="Qué es 1 ud en esta línea"
      className={cn(
        'mt-1.5 rounded-md border p-2 text-xs',
        chosen ? 'border-line-soft' : 'border-warning/50 bg-warning/10',
      )}
    >
      <p className={cn('font-medium', chosen ? 'text-text-muted' : 'text-warning')}>
        {chosen ? '1 ud es:' : '¿Qué es 1 ud? El precio no lo aclara y sin esto no se puede confirmar.'}
      </p>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {options.map((option) => {
          const selected = option.value === chosen;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              disabled={saving !== null}
              onClick={() => choose(option.value)}
              className={cn(
                'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-left md:min-h-8',
                'focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring',
                'disabled:cursor-not-allowed disabled:opacity-60',
                selected
                  ? 'border-primary bg-primary/10 font-medium text-primary'
                  : 'border-line text-text-default hover:bg-surface-hover active:bg-surface-hover/80',
              )}
            >
              {saving === option.value && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
              {option.label}
              <span className="font-normal">
                ({formatQuantity(option.size)} {unit})
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
