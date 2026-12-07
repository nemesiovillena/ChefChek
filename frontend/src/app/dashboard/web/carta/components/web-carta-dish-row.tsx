'use client';

import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, ImageOff } from 'lucide-react';
import AllergenIcon from '@/components/shared/allergen-icon';
import { Switch } from '@/components/ui/switch';
import { formatWebPrice, type WebDish } from '@/hooks/use-web-carta';
import { warnCls } from './web-carta-styles';

const ALLERGEN_SOURCE: Record<string, string> = {
  receta: 'De la receta',
  tpv: 'De la receta del TPV',
  manual: 'Marcados a mano',
};

/** Una fila del listado: foto, nombre web y del TPV, precio con su origen, alérgenos y visible. */
export function WebCartaDishRow({
  dish,
  sortable,
  onOpen,
  onToggleVisible,
}: {
  dish: WebDish;
  /** false mientras hay búsqueda o filtro: el orden solo tiene sentido con la lista completa. */
  sortable: boolean;
  onOpen: () => void;
  onToggleVisible: (visible: boolean) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: dish.id,
    disabled: !sortable,
  });
  const linked = dish.prices.filter((p) => p.posProduct);
  const tpvText = linked.length
    ? linked.map((p) => `TPV ${p.posProduct!.code} · ${p.posProduct!.name}`).join(' · ')
    : 'Sin enlazar al TPV';
  const unavailable = dish.visible && !dish.published;

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`grid grid-cols-[28px_56px_minmax(0,1fr)_auto] items-center gap-3 border-t border-[var(--outline-variant)] px-3 py-3 md:grid-cols-[28px_56px_minmax(0,2.2fr)_minmax(0,1.5fr)_minmax(0,1.2fr)_88px] md:gap-4 md:px-4 ${
        isDragging ? 'relative z-10 bg-[var(--surface-container-high)]' : ''
      } ${dish.visible ? '' : 'opacity-60'}`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        disabled={!sortable}
        aria-label={`Arrastrar ${dish.name} para ordenar`}
        className="flex h-11 w-7 cursor-grab touch-none items-center justify-center text-[var(--on-surface-variant)] disabled:cursor-default disabled:opacity-30"
      >
        <GripVertical className="h-4 w-4" strokeWidth={1.5} />
      </button>

      <button type="button" onClick={onOpen} aria-label={`Abrir ficha de ${dish.name}`} className="h-14 w-14 overflow-hidden rounded-lg bg-[var(--surface-container-high)]">
        {dish.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- foto del CDN o de /uploads en desarrollo
          <img src={dish.photoUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <ImageOff className="m-auto h-5 w-5 text-[var(--on-surface-variant)]" strokeWidth={1.5} aria-hidden />
        )}
      </button>

      <button type="button" onClick={onOpen} className="flex min-w-0 flex-col items-start gap-1 text-left">
        <span className="max-w-full truncate font-medium">{dish.name}</span>
        <span className={`max-w-full truncate text-sm ${linked.length ? 'text-[var(--on-surface-variant)]' : warnCls}`}>{tpvText}</span>
        {unavailable && <span className={`text-xs ${warnCls}`}>No sale en la web: su producto del TPV está de baja u oculto</span>}
        {/* En móvil, precio debajo del nombre. */}
        <span className="text-sm md:hidden">{priceText(dish)}</span>
      </button>

      <div className="hidden flex-col gap-1 md:flex">
        <span className="font-medium">{priceText(dish)}</span>
        <span className={`text-xs ${dish.prices.some((p) => p.differsFromPos) ? warnCls : 'text-[var(--on-surface-variant)]'}`}>
          {priceSource(dish)}
        </span>
      </div>

      <div className="hidden flex-col gap-1 md:flex">
        <div className="flex flex-wrap gap-1">
          {dish.allergens.ids.map((id) => (
            <AllergenIcon key={id} id={id} size={24} />
          ))}
        </div>
        <span className={`text-xs ${dish.allergens.known ? 'text-[var(--on-surface-variant)]' : warnCls}`}>
          {!dish.allergens.known
            ? 'Sin revisar'
            : dish.allergens.ids.length === 0
              ? 'Sin alérgenos'
              : ALLERGEN_SOURCE[dish.allergens.source ?? 'manual']}
        </span>
      </div>

      <Switch checked={dish.visible} onCheckedChange={onToggleVisible} aria-label={`Mostrar ${dish.name} en la web`} />
    </li>
  );
}

function priceText(dish: WebDish): string {
  if (dish.prices.length === 0) return 'Sin precio';
  return dish.prices
    .map((p) => `${p.label ? `${p.label} ` : ''}${formatWebPrice(p.resolved.amount, p.resolved.byWeight)}`)
    .join(' · ');
}

function priceSource(dish: WebDish): string {
  const differing = dish.prices.find((p) => p.differsFromPos);
  if (differing) {
    return `Escrito en ChefChek · el TPV dice ${formatWebPrice(differing.resolved.posAmount, differing.resolved.byWeight)}`;
  }
  const sources = new Set(dish.prices.map((p) => p.resolved.source));
  if (sources.size === 0 || (sources.size === 1 && sources.has(null))) return '';
  if (sources.size > 1) return 'TPV y ChefChek';
  return sources.has('tpv')
    ? `TPV · tarifa mesas${dish.prices.some((p) => p.resolved.byWeight) ? ' · a peso' : ''}`
    : 'Escrito en ChefChek';
}
