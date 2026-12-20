'use client';

import { useState, useRef, useEffect } from 'react';
import { updateLine } from '@/lib/api-albaran';
import { Loader2, Pencil } from 'lucide-react';
import { formatQuantity } from '@/lib/utils';

interface EditableLineCellProps {
  albaranId: string;
  lineId: string;
  field: string;
  value: string | number;
  type?: 'text' | 'number';
  step?: string;
  suffix?: string;
  className?: string;
  format?: (v: string | number) => string;
  onSave?: () => void;
  /** Guardado alternativo al PUT genérico de la línea (p. ej. una corrección
   *  sobre un albarán ya confirmado, que va por su propio endpoint). */
  onSubmit?: (value: string | number) => Promise<unknown>;
  onError?: (err: unknown) => void;
  /** 'correction': lápiz ámbar siempre visible, como el del precio asentado. */
  variant?: 'default' | 'correction';
}

/**
 * Celda de tabla editable inline.
 * Click → input, blur/Enter → guarda vía API.
 */
export function EditableLineCell({
  albaranId,
  lineId,
  field,
  value,
  type = 'text',
  step,
  suffix,
  className = '',
  format,
  onSave,
  onSubmit,
  onError,
  variant = 'default',
}: EditableLineCellProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(value ?? ''));
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const startEdit = () => {
    setDraft(String(value ?? ''));
    setEditing(true);
  };

  const save = async () => {
    setEditing(false);
    const cleanDraft = draft.trim();
    const original = String(value ?? '');

    // No guardar si no cambió
    if (cleanDraft === original) return;

    setSaving(true);
    try {
      const parsed =
        type === 'number' ? parseFloat(cleanDraft.replace(',', '.')) || 0 : cleanDraft;
      if (onSubmit) {
        await onSubmit(parsed);
      } else {
        await updateLine(albaranId, lineId, { [field]: parsed } as Parameters<typeof updateLine>[2]);
      }
      onSave?.();
    } catch (err) {
      console.error('Error saving:', err);
      onError?.(err);
      // Revert on error
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      save();
    } else if (e.key === 'Escape') {
      setEditing(false);
    }
  };

  // Display mode
  if (!editing) {
    return (
      <span
        className={`group cursor-pointer inline-flex items-center gap-1 ${className}`}
        onClick={startEdit}
        title={variant === 'correction' ? 'Corregir' : 'Click para editar'}
      >
        {saving ? (
          <Loader2 className="h-3 w-3 animate-spin text-text-muted" />
        ) : (
          <>
            <span>
              {format
                ? format(value)
                : type === 'number' && value != null && value !== ''
                  ? formatQuantity(Number(value))
                  : (value ?? '—')}
            </span>
            {suffix && <span className="text-text-muted">{suffix}</span>}
            <Pencil
              className={`h-3 w-3 transition-opacity group-hover:opacity-100 ${
                variant === 'correction'
                  ? 'text-warning opacity-70'
                  : // En táctil (iPad) no hay hover: el lápiz debe verse
                    // siempre o parece que el valor no se puede editar.
                    'text-text-muted opacity-0 [@media(hover:none)]:text-text-muted [@media(hover:none)]:opacity-100'
              }`}
            />
          </>
        )}
      </span>
    );
  }

  // Edit mode
  // Los campos numéricos usan type="text" en vez de "number": el input nativo
  // number solo acepta el punto como separador decimal y rechaza la coma
  // española directamente (el usuario no puede ni escribirla).
  return (
    <input
      ref={inputRef}
      type={type === 'number' ? 'text' : type}
      inputMode={type === 'number' ? 'decimal' : undefined}
      step={step}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={save}
      onKeyDown={handleKeyDown}
      className="h-7 w-full px-1 text-sm border border-primary/30 rounded focus:outline-none focus:ring-1 focus:ring-ring"
    />
  );
}
