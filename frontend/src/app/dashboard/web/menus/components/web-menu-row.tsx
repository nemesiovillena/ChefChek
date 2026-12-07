'use client';

import { ArrowDown, ArrowUp, FileText, ImageOff } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { formatWebPrice } from '@/hooks/use-web-carta';
import { WEEK_DAYS, type WebMenu } from '@/hooks/use-web-menus';
import { hintCls, secondaryBtnCls, warnCls } from '../../carta/components/web-carta-styles';

const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

/** Por qué un menú encendido no sale en la web, o null si sale. */
function hiddenReason(menu: WebMenu): string | null {
  if (!menu.visible) return null;
  if (!menu.price.available) return 'Su menú del TPV está de baja u oculto';
  if (!menu.published) return 'Caducado';
  return null;
}

/** Fila de un menú en el listado del panel. */
export function WebMenuRow({
  menu,
  onOpen,
  onToggle,
  onMove,
  first,
  last,
}: {
  menu: WebMenu;
  onOpen: () => void;
  onToggle: (visible: boolean) => void;
  onMove: (delta: number) => void;
  first: boolean;
  last: boolean;
}) {
  const reason = hiddenReason(menu);
  const days = menu.weekDays.length ? menu.weekDays.map((d) => WEEK_DAYS[d - 1]).join(' ') : null;
  const dates =
    menu.startDate || menu.endDate
      ? [menu.startDate && `desde ${shortDate(menu.startDate)}`, menu.endDate && `hasta ${shortDate(menu.endDate)}`].filter(Boolean).join(' ')
      : null;
  return (
    <li className="flex items-center gap-3 px-3 py-2">
      <button type="button" onClick={onOpen} className="flex min-h-[56px] min-w-0 flex-1 items-center gap-3 text-left">
        <span className="flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-[var(--surface-container-high)]">
          {menu.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- foto del CDN o de /uploads en desarrollo
            <img src={menu.photoUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <ImageOff className="h-4 w-4 text-[var(--on-surface-variant)]" strokeWidth={1.5} aria-hidden />
          )}
        </span>
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2 font-medium">
            {menu.name}
            {menu.pdfUrl && <FileText className="h-4 w-4 text-[var(--on-surface-variant)]" strokeWidth={1.5} aria-label="Con PDF" />}
            {reason && (
              <span className={`rounded-full bg-[var(--surface-container-high)] px-2 py-0.5 text-xs font-medium ${warnCls}`}>{reason}</span>
            )}
          </span>
          <span className={`block truncate ${hintCls}`}>
            {formatWebPrice(menu.price.amount)}
            {menu.price.source === 'tpv' && ` · TPV ${menu.posProduct?.code}`}
            {menu.price.source === 'chefchek' && ' · escrito en ChefChek'}
            {menu.differsFromPos && <span className={warnCls}> · el TPV dice {formatWebPrice(menu.price.posAmount)}</span>}
            {days && ` · ${days}`}
            {dates && ` · ${dates}`}
          </span>
        </span>
      </button>
      <Switch checked={menu.visible} onCheckedChange={onToggle} aria-label={`${menu.name} visible en la web`} />
      <span className="hidden gap-1 sm:flex">
        <button type="button" className={secondaryBtnCls} disabled={first} onClick={() => onMove(-1)} aria-label={`Subir ${menu.name}`}>
          <ArrowUp className="h-4 w-4" strokeWidth={1.5} />
        </button>
        <button type="button" className={secondaryBtnCls} disabled={last} onClick={() => onMove(1)} aria-label={`Bajar ${menu.name}`}>
          <ArrowDown className="h-4 w-4" strokeWidth={1.5} />
        </button>
      </span>
    </li>
  );
}
