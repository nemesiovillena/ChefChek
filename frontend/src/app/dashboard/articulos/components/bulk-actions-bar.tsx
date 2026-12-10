'use client';

import { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useNotification } from '@/components/notification-system';
import type { Category } from '@/hooks/use-categories';
import { useUpdateProduct, type Product } from '@/hooks/use-products';

interface BulkActionsBarProps {
  selected: Product[];
  categories: Category[];
  onClear: () => void;
}

/**
 * Acciones sobre varios artículos a la vez: mover de categoría y activar o
 * desactivar. Cada artículo pasa por la misma actualización que al editarlo
 * uno a uno, así se respetan las mismas reglas del servidor.
 */
export function BulkActionsBar({ selected, categories, onClear }: BulkActionsBarProps) {
  const updateProduct = useUpdateProduct();
  const addNotification = useNotification();
  const [busy, setBusy] = useState(false);

  const applyToAll = async (data: { category?: string; isActive?: boolean }, done: string) => {
    setBusy(true);
    const failed: string[] = [];
    for (const product of selected) {
      try {
        await updateProduct.mutateAsync({ id: product.id, ...data });
      } catch {
        failed.push(product.name);
      }
    }
    setBusy(false);
    if (failed.length === 0) {
      addNotification({ type: 'success', title: done, message: `${selected.length} artículos actualizados` });
      onClear();
    } else {
      addNotification({
        type: 'error',
        title: `No se pudieron cambiar ${failed.length} de ${selected.length}`,
        message: failed.slice(0, 5).join(', ') + (failed.length > 5 ? '…' : ''),
      });
    }
  };

  return (
    <div
      role="region"
      aria-label="Acciones con los artículos seleccionados"
      className="sticky top-16 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-raised p-3 shadow-sm"
    >
      <span className="mr-2 text-sm font-medium text-text-strong">
        {selected.length} {selected.length === 1 ? 'seleccionado' : 'seleccionados'}
      </span>
      <select
        aria-label="Mover a la categoría"
        disabled={busy}
        value=""
        onChange={(e) => {
          const category = categories.find((c) => c.id === e.target.value);
          if (category) void applyToAll({ category: category.id }, `Movidos a ${category.name}`);
        }}
        className="h-9 rounded-md border border-line bg-surface-raised px-3 text-sm text-text-strong"
      >
        <option value="">Mover a categoría…</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <Button variant="outline" disabled={busy} onClick={() => void applyToAll({ isActive: true }, 'Artículos activados')}>
        Activar
      </Button>
      <Button variant="outline" disabled={busy} onClick={() => void applyToAll({ isActive: false }, 'Artículos desactivados')}>
        Desactivar
      </Button>
      {busy && <Loader2 aria-label="Guardando" className="h-4 w-4 animate-spin text-text-muted" />}
      <Button variant="ghost" disabled={busy} onClick={onClear} className="ml-auto">
        <X className="mr-1 h-4 w-4" />
        Quitar selección
      </Button>
    </div>
  );
}
