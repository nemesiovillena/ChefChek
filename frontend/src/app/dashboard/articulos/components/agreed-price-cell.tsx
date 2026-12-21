'use client';

import { useState } from 'react';
import { Tags, Check, X, Copy } from 'lucide-react';
import { formatEuro } from '@/lib/utils';

interface AgreedPriceCellProps {
  /** Pacto en € por unidad de referencia (€/l, €/kg, €/ud). */
  agreedPrice: number | null;
  /** Precio actual de la oferta en la misma unidad (precio del formato ÷ tamaño). */
  currentPrice: number;
  /** «l», «kg», «ud». */
  unit: string;
  isSaving: boolean;
  onSave: (value: number | null) => void;
  /** Solo lectura: sin botones de editar/1-clic/limpiar. Default false. */
  readOnly?: boolean;
}

/** Precio pactado de una oferta de proveedor (control de desviaciones, módulo Compras):
 * ver/editar/limpiar manualmente, o fijarlo con 1 clic al precio actual de la oferta.
 * Va por unidad de referencia: sigue valiendo si el proveedor cambia la caja. */
export function AgreedPriceCell({ agreedPrice, currentPrice, unit, isSaving, onSave, readOnly = false }: AgreedPriceCellProps) {
  const perUnit = (value: number) => `${formatEuro(value)}/${unit}`;
  const [isEditing, setIsEditing] = useState(false);
  const [input, setInput] = useState('');

  const startEdit = () => {
    setInput(agreedPrice != null ? String(agreedPrice) : '');
    setIsEditing(true);
  };

  const handleSave = () => {
    const trimmed = input.trim();
    const value = trimmed === '' ? null : parseFloat(trimmed);
    if (value !== null && (isNaN(value) || value < 0)) return;
    onSave(value);
    setIsEditing(false);
  };

  if (readOnly) {
    return (
      <div className="mt-1.5 flex items-center gap-2 pl-6">
        <Tags className="h-3.5 w-3.5 shrink-0 text-text-muted" />
        <span className="text-xs text-text-muted">
          {agreedPrice != null ? `Pactado: ${perUnit(agreedPrice)}` : 'Sin pactar'}
        </span>
      </div>
    );
  }

  return (
    <div className="mt-1.5 flex items-center gap-2 pl-6">
      <Tags className="h-3.5 w-3.5 shrink-0 text-text-muted" />
      {isEditing ? (
        <>
          <input
            type="number"
            step="any"
            min="0"
            autoFocus
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSave();
              if (e.key === 'Escape') setIsEditing(false);
            }}
            placeholder={`€/${unit}`}
            aria-label={`Precio pactado en €/${unit}`}
            className="w-24 rounded border border-line px-1.5 py-0.5 text-xs focus:outline-none focus:ring-ring focus:border-ring"
          />
          <button type="button" onClick={handleSave} disabled={isSaving} className="text-success hover:text-success" title="Guardar">
            <Check className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={() => setIsEditing(false)} className="text-text-muted hover:text-text-soft" title="Cancelar">
            <X className="h-3.5 w-3.5" />
          </button>
        </>
      ) : (
        <>
          <button type="button" onClick={startEdit} className="text-xs text-text-muted hover:text-primary">
            {agreedPrice != null ? `Pactado: ${perUnit(agreedPrice)}` : 'Fijar precio pactado'}
          </button>
          <button
            type="button"
            onClick={() => onSave(Math.round(currentPrice * 10000) / 10000)}
            disabled={isSaving}
            className="shrink-0 text-text-muted hover:text-primary disabled:opacity-50"
            title={`Usar precio actual (${perUnit(currentPrice)})`}
            aria-label={`Usar precio actual (${perUnit(currentPrice)})`}
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
        </>
      )}
    </div>
  );
}
