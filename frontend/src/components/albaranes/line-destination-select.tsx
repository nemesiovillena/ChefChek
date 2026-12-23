'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useNotification } from '@/components/notification-system';
import { getAlbaranWarehouseOptions, updateLine, type AlbaranLine, type LineDestination } from '@/lib/api-albaran';

/** Almacenes que se pueden elegir. Con uno solo no hay nada que decidir. */
export function useAlbaranWarehouseOptions() {
  const { data = [] } = useQuery({
    queryKey: ['albaran-warehouse-options'],
    queryFn: getAlbaranWarehouseOptions,
    staleTime: 60_000,
  });
  return data;
}

interface LineDestinationSelectProps {
  albaranId: string;
  line: AlbaranLine;
  /** Albarán aún sin confirmar: se puede cambiar. */
  editable: boolean;
  onSaved: () => void;
}

function reason(destination: LineDestination): string {
  switch (destination.source) {
    case 'LINE':
      return 'Cambiado solo en este albarán';
    case 'PRODUCT':
      return 'Donde va siempre este artículo';
    case 'CATEGORY':
      return `Por la categoría ${destination.categoryName}`;
    case 'ALBARAN':
      return 'Sin sitio propio: el del albarán';
  }
}

/**
 * Almacén en el que entra la línea al recibir la mercancía. Llega propuesto por el
 * artículo o su categoría y se cambia aquí si esta vez va a otro lado.
 */
export function LineDestinationSelect({ albaranId, line, editable, onSaved }: LineDestinationSelectProps) {
  const addNotification = useNotification();
  const [saving, setSaving] = useState(false);
  const options = useAlbaranWarehouseOptions();
  const destination = line.destination;

  if (!destination) {
    return <span className="text-sm text-text-muted">No va a almacén</span>;
  }
  if (!editable) {
    return <span className="text-sm">{destination.warehouseName}</span>;
  }

  const handleChange = async (warehouseId: string | null) => {
    if (!warehouseId || warehouseId === destination.warehouseId) return;
    setSaving(true);
    try {
      await updateLine(albaranId, line.id, { warehouseId });
      onSaved();
    } catch (err) {
      addNotification({
        type: 'error',
        title: 'No se pudo cambiar el almacén',
        message: err instanceof Error ? err.message : 'Error al guardar el almacén de la línea',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-1 md:w-44">
      <div className="flex items-center gap-2">
        <Select value={destination.warehouseId} onValueChange={handleChange} disabled={saving}>
          <SelectTrigger
            className="w-full min-w-0 text-base max-md:h-11! md:text-sm"
            aria-label={`Se guarda en, ${line.matchedProduct?.name ?? line.description}`}
          >
            <SelectValue>
              {(value: string) => options.find((o) => o.id === value)?.name ?? destination.warehouseName}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {options.map((o) => (
              <SelectItem key={o.id} value={o.id} className="max-md:min-h-11">
                {o.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {saving && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-text-muted" aria-label="Guardando" />}
      </div>
      <span
        className={`text-[11px] leading-tight whitespace-normal ${destination.source === 'LINE' ? 'text-warning' : 'text-text-muted'}`}
      >
        {reason(destination)}
      </span>
    </div>
  );
}
