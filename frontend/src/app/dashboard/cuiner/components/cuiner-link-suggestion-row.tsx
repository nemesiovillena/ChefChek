import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { formatMeasure } from '@/lib/cuiner-serving-measure-suggestion';
import type { CuinerDishLinkInput, CuinerLinkSuggestion, CuinerLinkTarget } from '@/lib/cuiner-types';
import { DishTargetPicker } from './cuiner-dish-target-picker';

/** Enlace que se guarda al aceptar la propuesta tal cual. */
export function acceptedLink({ tipo, producto, target }: CuinerLinkSuggestion): CuinerDishLinkInput {
  const key = { tipo, producto };
  if (target?.kind === 'recipe') return { ...key, recipeId: target.id };
  if (target?.kind === 'product') {
    return { ...key, productId: target.id, servingMeasureId: target.servingMeasure?.id ?? null };
  }
  return { ...key, noStock: true };
}

function targetDetail(target: CuinerLinkTarget): string {
  if (target.kind === 'none') return 'Es una nota de cocina o de sala';
  if (target.kind === 'recipe') return 'Receta: cada venta gasta sus ingredientes';
  return target.servingMeasure
    ? `${target.servingMeasure.name}, ${formatMeasure(target.servingMeasure)} en cada venta`
    : '1 unidad entera en cada venta';
}

interface CuinerLinkSuggestionRowProps {
  row: CuinerLinkSuggestion;
  isSaving: boolean;
  onLink: (item: CuinerDishLinkInput, message: string) => void;
}

/** Un plato por enlazar con su propuesta: aceptarla, cambiarla o marcar que no descuenta. */
export function CuinerLinkSuggestionRow({ row, isSaving, onLink }: CuinerLinkSuggestionRowProps) {
  const [editing, setEditing] = useState<'measure' | 'target' | null>(null);
  const { target } = row;
  const key = { tipo: row.tipo, producto: row.producto };
  const isNone = target?.kind === 'none';
  const noStock = () => onLink({ ...key, noStock: true }, `${row.nombre}: no descuenta stock`);

  return (
    <li className="grid gap-x-5 gap-y-2 border-b border-line-soft py-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_21rem] lg:items-center">
      <div className="min-w-0">
        <p className="font-medium text-text-strong [overflow-wrap:anywhere]">{row.nombre}</p>
        <p className="text-sm text-text-muted">
          {row.sold.toLocaleString('es-ES')} {row.sold === 1 ? 'vendido' : 'vendidos'}
        </p>
      </div>
      <div className="min-w-0">
        <p className="text-text-default [overflow-wrap:anywhere]">
          {!target ? 'Sin receta ni artículo' : target.kind === 'none' ? 'No descuenta nada' : target.name}
        </p>
        {target && !row.needsMeasure && <p className="text-sm text-text-muted">{targetDetail(target)}</p>}
        {row.reason && <p className="text-sm text-warning">{row.reason}</p>}
      </div>
      {editing ? (
        <div className="lg:col-span-full">
          <DishTargetPicker
            dish={row}
            initialMode={target?.kind === 'product' ? 'product' : 'recipe'}
            initialProduct={editing === 'measure' && target?.kind === 'product' ? target : null}
            onCancel={() => setEditing(null)}
            onPick={(picked) => {
              setEditing(null);
              onLink({ ...key, ...picked }, `${row.nombre}: enlazado`);
            }}
          />
        </div>
      ) : (
        <div className="flex flex-wrap gap-2 lg:justify-end">
          {target && (
            <Button
              type="button"
              variant="outline"
              className="h-11 grow px-4 lg:grow-0"
              disabled={isSaving}
              aria-label={`${isNone ? 'No descontar' : row.needsMeasure ? 'Elegir cantidad' : 'Enlazar'}: ${row.nombre}`}
              onClick={() => {
                if (isNone) noStock();
                else if (row.needsMeasure) setEditing('measure');
                else onLink(acceptedLink(row), `${row.nombre}: ${target.name}`);
              }}
            >
              {isNone ? 'No descontar' : row.needsMeasure ? 'Elegir cantidad' : 'Enlazar'}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            className="h-11 grow px-4 lg:grow-0"
            disabled={isSaving}
            aria-label={`${target ? 'Cambiar' : 'Elegir'}: ${row.nombre}`}
            onClick={() => setEditing('target')}
          >
            {target ? 'Cambiar' : 'Elegir'}
          </Button>
          {!isNone && (
            <Button
              type="button"
              variant="ghost"
              className="h-11 grow px-4 lg:grow-0"
              disabled={isSaving}
              aria-label={`No descontar: ${row.nombre}`}
              onClick={noStock}
            >
              No descontar
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
