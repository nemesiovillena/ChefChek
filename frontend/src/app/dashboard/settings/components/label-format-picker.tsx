'use client';

import { useNotification } from '@/components/notification-system';
import {
  effectiveLabelFormat,
  labelFormatOptions,
  useEtiquetadoConfig,
  useSetDefaultLabelFormat,
} from '@/hooks/use-food-labels';

/**
 * Selector del formato con el que se imprimen las etiquetas, para quien las
 * imprime (rol Usuario). Se guarda al elegir: al cambiar el rollo basta con
 * escoger su medida aquí. Las medidas de cada rollo las define administración.
 */
export function LabelFormatPicker() {
  const addNotification = useNotification();
  const { data: config } = useEtiquetadoConfig();
  const setFormat = useSetDefaultLabelFormat();

  const options = labelFormatOptions(config);
  const current = effectiveLabelFormat(config);
  if (!options.length) return null;

  const change = async (value: string) => {
    try {
      await setFormat.mutateAsync(value);
      const label = options.find((o) => o.value === value)?.label ?? value;
      addNotification({ type: 'success', title: 'Formato cambiado', message: `Las etiquetas se imprimirán en ${label}.` });
    } catch (e: unknown) {
      addNotification({
        type: 'error',
        title: 'No se pudo cambiar el formato',
        message: e instanceof Error ? e.message : 'Inténtalo de nuevo.',
      });
    }
  };

  return (
    <label className="mt-4 block text-sm">
      <span className="block font-medium text-text-default">Formato de las etiquetas</span>
      <select
        className="mt-1 rounded-md border border-line bg-surface-raised px-3 py-2 text-base"
        value={current}
        disabled={setFormat.isPending}
        onChange={(e) => change(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <span className="mt-1 block text-xs text-text-muted">
        Elige la medida del rollo que hay puesto en la impresora. Se guarda al elegirla.
      </span>
    </label>
  );
}
