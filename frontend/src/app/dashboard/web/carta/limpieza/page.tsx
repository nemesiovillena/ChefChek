'use client';

import { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/auth.context';
import { usePosCatalog, type PosCatalogItem } from '@/hooks/use-web-carta';
import { cardCls, hintCls, primaryBtnCls, warnCls } from '../components/web-carta-styles';

const MANAGER_ROLES = ['ADMIN', 'OWNER', 'SUPERADMIN'];
const DAY_MS = 86_400_000;
const PERIODS = [
  { key: '90', label: '90 días', days: 90 },
  { key: '180', label: '6 meses', days: 180 },
  { key: '365', label: '1 año', days: 365 },
  { key: 'nunca', label: 'Nunca vendido', days: null },
];

function csvCell(v: string): string {
  return /[";\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v;
}

/** Descarga la lista marcada como CSV (separador «;», se abre bien en Excel en español). */
function downloadCsv(rows: PosCatalogItem[]) {
  const lines = [
    'Código;Nombre en el TPV;Familia;Última venta',
    ...rows.map((p) =>
      [p.code, p.name, p.family ?? '', p.lastSoldAt ? new Date(p.lastSoldAt).toLocaleDateString('es-ES') : 'Nunca']
        .map(csvCell)
        .join(';'),
    ),
  ];
  const blob = new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `platos-tpv-para-dar-de-baja-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * Platos del TPV sin ventas: la lista para darlos de baja en el editor de
 * cartas del TPV. ChefChek no borra nada en el TPV; cuando el conector trae
 * la baja, desaparecen de aquí y del buscador.
 */
export default function WebCartaLimpiezaPage() {
  const { user, isLoading: authLoading } = useAuth();
  const canManage = MANAGER_ROLES.includes(user?.role ?? '');
  const [period, setPeriod] = useState('90');
  // Ids cuya marca el usuario ha cambiado respecto a la de por defecto.
  const [toggled, setToggled] = useState<string[]>([]);
  // Hora de referencia fija al abrir la pantalla: los cálculos no cambian entre renders.
  const [now] = useState(() => Date.now());
  const catalog = usePosCatalog({ includeInWeb: true, includeExcludedFamilies: true }, canManage);

  if (authLoading || (canManage && catalog.isLoading)) {
    return <Loader2 className="h-6 w-6 animate-spin text-[var(--on-surface-variant)]" aria-label="Cargando" />;
  }
  if (!canManage) return <p className={hintCls}>Esta sección es solo para gerencia.</p>;
  if (catalog.error || !catalog.data) return <p className="text-[var(--error)]">No se ha podido cargar el catálogo del TPV.</p>;

  const all = catalog.data;
  const days = PERIODS.find((p) => p.key === period)!.days;
  const soldIn90 = all.filter((p) => p.lastSoldAt && now - Date.parse(p.lastSoldAt) <= 90 * DAY_MS).length;
  const rows = all
    .filter((p) => (days === null ? !p.lastSoldAt : !p.lastSoldAt || now - Date.parse(p.lastSoldAt) > days * DAY_MS))
    .sort((a, b) => (a.lastSoldAt ?? '').localeCompare(b.lastSoldAt ?? '') || a.code.localeCompare(b.code));
  // Los platos de la web nunca se marcan solos.
  const isChecked = (p: PosCatalogItem) => !p.inWeb !== toggled.includes(p.id);
  const checked = rows.filter(isChecked);
  const toggle = (id: string) => setToggled((t) => (t.includes(id) ? t.filter((x) => x !== id) : [...t, id]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl space-y-1">
          <h2 className="font-headline-lg text-headline-lg text-primary">Platos del TPV sin ventas</h2>
          <p className={hintCls}>
            ChefChek no borra nada en el TPV. Esta lista te dice qué dar de baja en el editor de cartas del TPV; cuando el
            conector trae la baja, desaparecen de aquí y del buscador.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="limpieza-periodo" className={hintCls}>
            Sin ventas desde hace
          </label>
          <select
            id="limpieza-periodo"
            value={period}
            onChange={(e) => {
              setPeriod(e.target.value);
              setToggled([]);
            }}
            className="h-11 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 text-base"
          >
            {PERIODS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
          <button type="button" className={primaryBtnCls} disabled={checked.length === 0} onClick={() => downloadCsv(checked)}>
            <Download className="h-4 w-4" strokeWidth={1.5} />
            Descargar lista ({checked.length})
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: 'Platos en la carta del TPV', value: all.length, warn: false },
          { label: 'Vendidos en 90 días', value: soldIn90, warn: false },
          { label: `Sin ventas · ${PERIODS.find((p) => p.key === period)!.label.toLowerCase()}`, value: rows.length, warn: true },
        ].map((s) => (
          <div key={s.label} className={`${cardCls} flex flex-col gap-1 p-4`}>
            <span className={hintCls}>{s.label}</span>
            <span className={`text-3xl font-semibold tabular-nums ${s.warn ? warnCls : ''}`}>{s.value.toLocaleString('es-ES')}</span>
          </div>
        ))}
      </div>

      <section className={`${cardCls} overflow-x-auto`}>
        <table className="w-full min-w-[720px] text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-[var(--on-surface-variant)]">
            <tr>
              <th className="w-12 px-4 py-2">
                <span className="sr-only">Marcar para dar de baja</span>
              </th>
              <th className="px-2 py-2">Código</th>
              <th className="px-2 py-2">Nombre en el TPV</th>
              <th className="px-2 py-2">Familia</th>
              <th className="px-2 py-2">Última venta</th>
              <th className="px-4 py-2">Estado</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className={`px-4 py-4 ${hintCls}`}>
                  Ningún plato del TPV sin ventas en este periodo.
                </td>
              </tr>
            )}
            {rows.map((p) => {
              const on = isChecked(p);
              return (
                <tr key={p.id} className="border-t border-[var(--outline-variant)]">
                  <td className="px-4 py-2">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => toggle(p.id)}
                      aria-label={`Marcar ${p.name} para dar de baja`}
                      className="h-5 w-5 accent-[var(--primary)]"
                    />
                  </td>
                  <td className="px-2 py-2 tabular-nums text-[var(--on-surface-variant)]">{p.code}</td>
                  <td className="px-2 py-2 font-medium">{p.name}</td>
                  <td className={`px-2 py-2 ${hintCls}`}>{p.family?.replaceAll('-', ' › ') ?? '—'}</td>
                  <td className={`px-2 py-2 ${hintCls}`}>{p.lastSoldAt ? new Date(p.lastSoldAt).toLocaleDateString('es-ES') : 'Nunca'}</td>
                  <td className={`px-4 py-2 text-xs ${p.inWeb ? warnCls : hintCls}`}>
                    {p.inWeb ? 'Está en la web: revisa' : on ? 'Para dar de baja' : 'Lo dejas'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <p className={hintCls}>
        «Nunca» cuenta desde que ChefChek recibe las ventas del TPV. Los platos de la web nunca se marcan solos: si uno lleva
        meses sin venderse, sale con aviso para que decidas tú.
      </p>
    </div>
  );
}
