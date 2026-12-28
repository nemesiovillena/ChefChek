'use client';

import { AlertTriangle, Loader2, PackageMinus, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/contexts/confirm.context';
import { useNotification } from '@/components/notification-system';
import { useAuth } from '@/contexts/auth.context';
import {
  useApplyCuinerSales,
  useCuinerSalesPreview,
  useRequeueCuinerSales,
  useUpdateCuinerConfig,
} from '@/hooks/use-cuiner';
import { CUINER_DISH_TIPO_LABELS } from '@/lib/cuiner-types';
import { CONFIG_ROLES } from './cuiner-config-tab';

const fmtQty = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 3 });
const fmtDateTime = (iso: string) => new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('es-ES');

/**
 * Ventas del TPV de Cuiner pendientes de descontar del stock de ChefChek.
 * Muestra lo que se va a descontar (en formatos de compra, como suma el
 * albarán). Se aplica al confirmarlo o, si está activado, solo tras cada
 * servicio.
 */
export function CuinerSalesTab() {
  const { data, isLoading, error } = useCuinerSalesPreview();
  const apply = useApplyCuinerSales();
  const requeue = useRequeueCuinerSales();
  const updateConfig = useUpdateCuinerConfig();
  const { user } = useAuth();
  const canEdit = !!user && CONFIG_ROLES.includes(user.role);
  const confirm = useConfirm();
  const notify = useNotification();

  async function handleApply() {
    if (!data) return;
    const ok = await confirm({
      title: 'Aplicar ventas al stock',
      description: `Se descontarán ${data.consumption.length} artículos por ${data.linesToApply} líneas de venta. Las ${data.linesUnmapped} líneas sin enlazar quedarán apartadas para más adelante.`,
      confirmText: 'Aplicar ventas',
      variant: 'warning',
    });
    if (!ok) return;
    try {
      const res = await apply.mutateAsync();
      notify({
        type: 'success',
        title: 'Ventas aplicadas',
        message: `${res.applied} líneas descontadas en ${res.movements} movimientos de stock.`,
      });
    } catch (err) {
      notify({ type: 'error', title: 'No se pudieron aplicar', message: err instanceof Error ? err.message : '' });
    }
  }

  async function toggleAuto(on: boolean) {
    if (!data) return;
    if (on) {
      const ok = await confirm({
        title: 'Descontar las ventas automáticamente',
        description:
          data.consumption.length > 0
            ? `En la próxima pasada se descontarán también las ventas pendientes: ${data.consumption.length} artículos. Si vas a hacer inventario, ciérralo antes: lo vendido hasta el recuento ya no se resta.`
            : 'Desde ahora, el stock bajará solo después de cada servicio.',
        confirmText: 'Activar',
        variant: 'warning',
      });
      if (!ok) return;
    }
    try {
      await updateConfig.mutateAsync({ autoApplySales: on });
    } catch (err) {
      notify({ type: 'error', title: 'No se pudo guardar', message: err instanceof Error ? err.message : '' });
    }
  }

  async function handleRequeue() {
    try {
      const res = await requeue.mutateAsync();
      notify({ type: 'success', title: 'Listo', message: `${res.requeued} líneas vuelven a estar pendientes.` });
    } catch (err) {
      notify({ type: 'error', title: 'Error', message: err instanceof Error ? err.message : '' });
    }
  }

  if (isLoading) return <Loader2 className="mx-auto my-8 h-6 w-6 animate-spin text-text-muted" />;
  if (error) return <p className="text-sm text-error">{error.message}</p>;
  if (!data) return null;

  const nothingPending = data.pendingLines === 0;
  const madeDishes = data.madeDishes ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-text-soft">
          {nothingPending ? (
            'No hay ventas pendientes de aplicar.'
          ) : (
            <>
              {data.pendingLines} líneas de venta pendientes
              {data.dateFrom && data.dateTo && ` (del ${fmtDate(data.dateFrom)} al ${fmtDate(data.dateTo)})`}:{' '}
              {data.linesToApply} con receta o artículo enlazado, {data.linesUnmapped} sin enlazar.
            </>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={handleRequeue} disabled={requeue.isPending} className="min-h-[44px]">
            <RotateCcw className="h-4 w-4" /> Reintentar las sin enlazar
          </Button>
          <Button
            type="button"
            onClick={handleApply}
            disabled={data.linesToApply === 0 || !!data.openCount || apply.isPending}
            className="min-h-[44px]"
          >
            {apply.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageMinus className="h-4 w-4" />} Aplicar ventas
          </Button>
        </div>
      </div>

      <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={data.autoApplySales}
          disabled={!canEdit || updateConfig.isPending}
          onChange={(e) => toggleAuto(e.target.checked)}
          className="h-5 w-5 shrink-0 cursor-pointer disabled:cursor-not-allowed"
        />
        <span>
          Descontar las ventas automáticamente
          <span className="block text-xs text-text-muted">
            Cada día a las 5:30 y a las 18:30.
            {data.salesAppliedAt && ` Última vez: ${fmtDateTime(data.salesAppliedAt)}.`}
          </span>
        </span>
      </label>

      {data.openCount && (
        <p className="flex items-start gap-2 text-sm text-warning">
          <AlertTriangle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" /> «{data.openCount}» está a medio contar. Hasta que lo
          cierres o lo descartes no se descuentan ventas.
        </p>
      )}
      {data.countedProducts > 0 && (
        <p className="text-sm text-text-soft">
          {data.countedProducts === 1 ? '1 artículo tiene' : `${data.countedProducts} artículos tienen`} ventas anteriores a su
          último recuento. No se restan, porque ya estaban contadas.
        </p>
      )}

      {data.warnings.map((w) => (
        <p key={w} className="flex items-start gap-2 text-sm text-warning">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {w}
        </p>
      ))}

      <div className="grid gap-6 lg:grid-cols-2">
        <section>
          <h3 className="mb-2 font-semibold">Se descontará del stock</h3>
          <p className="mb-2 text-xs text-text-muted">En formatos de compra, la misma unidad en la que suma el albarán.</p>
          <ul className="divide-y divide-line-soft text-sm">
            {data.consumption.map((c) => (
              <li key={c.productId} className="flex justify-between gap-3 py-2">
                <span>{c.name}</span>
                <span className={`font-mono ${c.formats < 0 ? 'text-success' : ''}`}>
                  {c.formats < 0 ? `+${fmtQty(-c.formats)}` : `−${fmtQty(c.formats)}`}
                </span>
              </li>
            ))}
            {data.consumption.length === 0 && <li className="py-3 text-text-muted">Nada que descontar.</li>}
          </ul>
          {madeDishes.length > 0 && (
            <>
              <h3 className="mb-2 mt-6 font-semibold">Sale de lo ya hecho</h3>
              <p className="mb-2 text-xs text-text-muted">
                En raciones. Se contaron hechos en el inventario, así que no gastan otra vez sus ingredientes contados.
              </p>
              <ul className="divide-y divide-line-soft text-sm">
                {madeDishes.map((d) => (
                  <li key={d.recipeId} className="flex justify-between gap-3 py-2">
                    <span>{d.name}</span>
                    <span className={`font-mono ${d.portions < 0 ? 'text-success' : ''}`}>
                      {d.portions < 0 ? `+${fmtQty(-d.portions)}` : `−${fmtQty(d.portions)}`}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
        <section>
          <h3 className="mb-2 font-semibold">Vendido sin enlazar (no descontará)</h3>
          <p className="mb-2 text-xs text-text-muted">Enlázalos en la pestaña Platos y pulsa «Reintentar las sin enlazar».</p>
          <ul className="divide-y divide-line-soft text-sm">
            {data.unmappedDishes.slice(0, 50).map((d) => (
              <li key={`${d.tipo}-${d.producto}`} className="flex justify-between gap-3 py-2">
                <span>
                  {d.nombre} <span className="text-xs text-text-muted">({CUINER_DISH_TIPO_LABELS[d.tipo] ?? d.tipo})</span>
                </span>
                <span className="font-mono">{fmtQty(d.unidades)}</span>
              </li>
            ))}
            {data.unmappedDishes.length === 0 && <li className="py-3 text-text-muted">Todo lo vendido está enlazado.</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
