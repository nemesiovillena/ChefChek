'use client';

import { useState } from 'react';
import { Search } from 'lucide-react';
import { formatWebPrice, usePosCatalog, type PosCatalogItem } from '@/hooks/use-web-carta';
import { hintCls, bareInputCls, searchBoxCls } from './web-carta-styles';

/** Buscador del catálogo del TPV para enlazar un precio del plato a su código. */
export function WebPosProductPicker({
  onPick,
  type,
  placeholder = 'Buscar en el TPV por nombre o código',
}: {
  onPick: (product: PosCatalogItem) => void;
  /** P = platos (por defecto), M = menús. */
  type?: 'P' | 'M';
  placeholder?: string;
}) {
  const [q, setQ] = useState('');
  const term = q.trim();
  // Aquí se busca en todo: también lo que ya está en la web o en familias excluidas.
  // Los menús son pocos: se listan sin escribir nada.
  const minChars = type === 'M' ? 0 : 2;
  const results = usePosCatalog(
    { q: term || undefined, type, includeInWeb: true, includeExcludedFamilies: true },
    term.length >= minChars,
  );

  return (
    <div className="space-y-2">
      <label className={`${searchBoxCls}`}>
        <Search className="h-4 w-4 text-[var(--on-surface-variant)]" strokeWidth={1.5} aria-hidden />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder}
          aria-label="Buscar en el catálogo del TPV"
          className={bareInputCls}
        />
      </label>
      {term.length >= minChars && (
        <ul className="max-h-60 overflow-y-auto rounded-lg border border-[var(--outline-variant)]">
          {results.isLoading && <li className={`px-3 py-2 ${hintCls}`}>Buscando…</li>}
          {results.data?.length === 0 && (
            <li className={`px-3 py-2 ${hintCls}`}>
              {term ? `Nada en el TPV con «${term}».` : 'No hay menús en el TPV.'}
            </li>
          )}
          {results.data?.slice(0, 20).map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => {
                  onPick(p);
                  setQ('');
                }}
                className="flex min-h-[44px] w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-[var(--surface-container-high)]"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {p.code} · {p.name}
                  </span>
                  <span className={`block truncate text-xs ${hintCls}`}>{p.family ?? 'Sin familia'}</span>
                </span>
                <span className="shrink-0 text-sm tabular-nums">{formatWebPrice(p.price, p.byWeight)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
