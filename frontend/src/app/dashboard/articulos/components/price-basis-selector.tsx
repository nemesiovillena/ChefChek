'use client';

import type { PriceBasis } from '@/lib/price-basis';

interface PriceBasisSelectorProps {
  basis: PriceBasis;
  onChange: (basis: PriceBasis) => void;
  unitsPerFormat: number;
  referenceUnitSize: number;
  /** «kilo», «litro», «unidad». */
  unitNoun: string;
  /** «kg», «L», «und». */
  unitSymbol: string;
  /** Nombre del formato de compra («Caja»). */
  formatNoun: string;
}

/**
 * «Este precio es lo que cuesta: 1 kilo / 1 pieza / la caja entera». Con un
 * formato de 1 kilo, litro o unidad todas dan la misma cifra y no se pregunta.
 */
export function PriceBasisSelector({
  basis,
  onChange,
  unitsPerFormat,
  referenceUnitSize,
  unitNoun,
  unitSymbol,
  formatNoun,
}: PriceBasisSelectorProps) {
  const content = unitsPerFormat * referenceUnitSize;
  if (Math.abs(content - 1) <= 0.0005) return null;
  const amount = (n: number) => `${n.toLocaleString('es-ES', { maximumFractionDigits: 3 })} ${unitSymbol}`;
  // Contando por unidades, la pieza y la unidad son lo mismo.
  const hasPiece = unitsPerFormat > 1 && Math.abs(referenceUnitSize - 1) > 0.0005;
  const options: { value: PriceBasis; label: string }[] = [
    { value: 'unit', label: `1 ${unitNoun}` },
    ...(hasPiece ? [{ value: 'piece' as const, label: `1 pieza (${amount(referenceUnitSize)})` }] : []),
    { value: 'format', label: `${formatNoun} (${amount(content)})` },
  ];
  const selected = options.some((o) => o.value === basis) ? basis : 'format';

  return (
    <div>
      <span className="mb-1 block text-xs text-text-muted">Este precio es lo que cuesta:</span>
      <div
        role="group"
        aria-label="A qué corresponde el precio de compra"
        className="flex w-fit max-w-full flex-wrap overflow-hidden rounded-md border border-line text-xs"
      >
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            aria-pressed={selected === o.value}
            className={`px-2.5 py-1 text-left transition-colors max-sm:min-h-11 ${
              selected === o.value
                ? 'bg-primary text-primary-foreground'
                : 'bg-surface-raised text-text-soft hover:bg-secondary-container/60 hover:text-primary'
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
