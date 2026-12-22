'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Warehouse, Loader2 } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useNotification } from '@/components/notification-system';
import { getAlbaranWarehouseOptions, updateAlbaran, type Albaran } from '@/lib/api-albaran';

interface AlbaranWarehouseSelectProps {
  albaran: Pick<Albaran, 'id' | 'status' | 'warehouseId' | 'warehouse'>;
  onChanged: () => void;
}

/**
 * Almacén de las líneas que no tienen sitio propio (ver LineDestinationSelect).
 * Se elige antes de confirmar; después queda fijo. Con un
 * solo almacén no se muestra: todo va al predeterminado.
 */
export function AlbaranWarehouseSelect({ albaran, onChanged }: AlbaranWarehouseSelectProps) {
  const queryClient = useQueryClient();
  const addNotification = useNotification();
  const [saving, setSaving] = useState(false);
  const { data: options = [] } = useQuery({
    queryKey: ['albaran-warehouse-options'],
    queryFn: getAlbaranWarehouseOptions,
    staleTime: 60_000,
  });

  if (options.length <= 1) {
    return null;
  }

  const editable = albaran.status === 'PENDIENTE' || albaran.status === 'REVISADO';
  const nameOf = (id: string | null) =>
    options.find((o) => o.id === id)?.name ?? albaran.warehouse?.name ?? 'Sin almacén';

  if (!editable) {
    return (
      <div className="flex items-center gap-2 text-sm text-text-muted">
        <Warehouse className="h-4 w-4" />
        <span>
          Lo que no tenía sitio propio entró en <span className="font-medium text-foreground">{nameOf(albaran.warehouseId)}</span>
        </span>
      </div>
    );
  }

  const handleChange = async (warehouseId: string | null) => {
    if (!warehouseId || warehouseId === albaran.warehouseId) {
      return;
    }
    setSaving(true);
    try {
      await updateAlbaran(albaran.id, { warehouseId });
      void queryClient.invalidateQueries({ queryKey: ['albaran', albaran.id] });
      void queryClient.invalidateQueries({ queryKey: ['albaranes'] });
      onChanged();
    } catch (err) {
      addNotification({
        type: 'error',
        title: 'No se pudo cambiar el almacén',
        message: err instanceof Error ? err.message : 'Error al actualizar el albarán',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="flex items-center gap-2 text-text-muted">
        <Warehouse className="h-4 w-4" />
        Lo que no tiene sitio propio entra en
      </span>
      <Select value={albaran.warehouseId ?? ''} onValueChange={handleChange} disabled={saving}>
        <SelectTrigger className="min-w-44 text-base sm:text-sm" aria-label="Almacén del albarán">
          <SelectValue>{(value: string) => nameOf(value)}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.name}
              {o.isDefault ? ' (predeterminado)' : ''}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {saving && <Loader2 className="h-4 w-4 animate-spin text-text-muted" />}
    </div>
  );
}
