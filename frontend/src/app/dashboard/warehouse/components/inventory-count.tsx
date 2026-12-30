'use client';

import { useState } from 'react';
import { ArrowLeft, Loader2, ScanBarcode, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useConfirm } from '@/contexts/confirm.context';
import { useNotification } from '@/components/notification-system';
import { resolveErrorMessage } from '@/hooks/use-api';
import { MODE_LABEL, fetchPieceCounting, isBelowZero, useInventory, type InventoryLine } from '@/hooks/use-inventory';
import { foldAccents, formatEuro, plural } from '@/lib/utils';
import ProductCombobox, { type ComboboxProduct } from '@/app/dashboard/recipes/components/product-combobox';
import { InventoryCountCard, InventorySelectCard } from './inventory-count-card';
import { InventoryCountDialog } from './inventory-count-dialog';
import { InventoryMoveOutDialog } from './inventory-move-out-dialog';
import { InventoryNegativesDialog } from './inventory-negatives-dialog';
import { InventoryRecipesSection } from './inventory-recipes-section';
import { InventoryScanFlow } from './inventory-scan-flow';

const isCounted = (line: InventoryLine) => line.counts.some((c) => c.counted !== null);

/** Ha salido más de lo que constaba y nadie lo ha contado aún. */
const isUnexplained = (line: InventoryLine) =>
  line.counts.some((c) => c.counted === null && isBelowZero(c.systemQuantity));

type CountingInfo = Pick<InventoryLine, 'pieces' | 'counterPortions'>;

/** Línea vacía para un artículo que no salía en la lista (a 0 en el sistema). */
const extraLine = (p: ComboboxProduct, counting: CountingInfo): InventoryLine => ({
  productId: p.id,
  productName: p.name,
  categoryName: null,
  here: true,
  unit: p.referenceUnit ?? '',
  purchaseFormat: p.purchaseFormat ?? '',
  formatSize: p.unitSize && p.unitSize > 0 ? p.unitSize : 1,
  wastePercentage: p.wastePercentage ?? 0,
  ...counting,
  shelf: null,
  // El precio llega del servidor al apuntar el primer recuento.
  counts: (p.storedClean ? (['RAW', 'CLEAN'] as const) : (['RAW'] as const)).map((state) => ({
    state,
    unitCost: null,
    systemQuantity: 0,
    sourceQuantity: 0,
    counted: null,
    difference: null,
    value: null,
    entries: [],
  })),
});

/** Agrupa por balda y, lo que no tiene, por categoría. Ya vienen en ese orden. */
function groupLines(lines: InventoryLine[]) {
  const groups: { title: string; lines: InventoryLine[] }[] = [];
  for (const line of lines) {
    const title = line.shelf === null ? (line.categoryName ?? 'Sin categoría') : `Balda ${line.shelf}`;
    const group = groups.find((g) => g.title === title);
    if (group) group.lines.push(line);
    else groups.push({ title, lines: [line] });
  }
  return groups;
}

/**
 * Recuento de un inventario, con el aspecto del contador de platos: tarjetas
 * agrupadas por balda o categoría, solo con lo que se guarda en el almacén. Varias personas cuentan a la vez, cada una
 * desde su móvil; sus recuentos se suman. Al cerrar se aplica todo de una vez
 * (ajuste o reparto desde General) y el valor queda fijo.
 */
export default function InventoryCount({
  inventoryId,
  startProductId = null,
  onBack,
}: {
  inventoryId: string;
  /** Artículo cuyo recuento se abre al entrar. */
  startProductId?: string | null;
  onBack: () => void;
}) {
  const { inventory, isLoading, isError, refetch, complete, discard } = useInventory(inventoryId);
  const confirm = useConfirm();
  const addNotification = useNotification();
  const [search, setSearch] = useState('');
  const [onlyPending, setOnlyPending] = useState(false);
  const [extra, setExtra] = useState<InventoryLine[]>([]);
  const [countingId, setCountingId] = useState<string | null>(startProductId);
  const [scanning, setScanning] = useState(false);
  const [zeroUncounted, setZeroUncounted] = useState(false);
  const [showOthers, setShowOthers] = useState(false);
  const [onlyUnexplained, setOnlyUnexplained] = useState(false);
  const [closeWarning, setCloseWarning] = useState(false);
  // Artículos marcados para sacarlos de este almacén; null si no se está marcando.
  const [marked, setMarked] = useState<string[] | null>(null);
  const [movingOut, setMovingOut] = useState(false);
  // El artículo que se está contando resulta que no se guarda aquí.
  const [movingCounted, setMovingCounted] = useState(false);

  if (isError && !inventory) {
    return (
      <div className="space-y-3 py-12 text-center">
        <p className="text-sm text-[var(--on-surface-variant)]">No se pudo cargar el inventario.</p>
        <Button variant="outline" onClick={() => refetch()} className="min-h-[44px]">
          Volver a intentarlo
        </Button>
      </div>
    );
  }
  if (isLoading || !inventory) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const open = inventory.status === 'PENDING';
  const distribute = inventory.mode === 'DISTRIBUTE';
  const sourceName = inventory.sourceWarehouse?.name ?? 'General';
  const known = new Set(inventory.lines.map((l) => l.productId));
  const allLines = [...extra.filter((l) => !known.has(l.productId)), ...inventory.lines];
  const ownLines = allLines.filter((l) => l.here);
  const otherCount = allLines.length - ownLines.length;
  const term = foldAccents(search.trim());
  // Al buscar sale todo: puede haber algo que se guarda en otro sitio.
  const lines = (term || showOthers || onlyUnexplained ? allLines : ownLines).filter(
    (l) =>
      (!marked || !isCounted(l)) &&
      (!onlyUnexplained || isUnexplained(l)) &&
      (!term || foldAccents(l.productName).includes(term)) && (open ? !onlyPending || !isCounted(l) : isCounted(l)),
  );
  const groups = groupLines(lines);
  // Se busca en los datos de ahora: tras apuntar o borrar, el diálogo se actualiza.
  const countingLine = countingId ? allLines.find((l) => l.productId === countingId) : undefined;

  // Lo ya contado, o lo que ya se guarda en otro sitio, no se puede sacar de aquí.
  const canMoveCounting =
    !!countingLine?.here && known.has(countingLine.productId) && !isCounted(countingLine);

  const unexplained = inventory.lines.filter(isUnexplained);
  // Lo que otra persona cuente mientras se marca deja de poder sacarse.
  const markedLines = marked
    ? inventory.lines.filter((l) => marked.includes(l.productId) && !isCounted(l))
    : [];
  const toggleMarked = (id: string) =>
    setMarked((prev) => (prev?.includes(id) ? prev.filter((x) => x !== id) : [...(prev ?? []), id]));

  // Figuran en este almacén y no se han contado: solo en ajuste pueden pasar a 0.
  const uncountedLines = distribute
    ? []
    : inventory.lines.filter((l) => l.counts.some((c) => c.counted === null && c.systemQuantity !== 0));
  const uncounted = uncountedLines.length;
  // Contar este almacén antes que los demás dejaría a 0 lo que falta por repartir.
  const uncountedOthers = uncountedLines.filter((l) => !l.here).length;
  const othersWarning =
    uncountedOthers === 0
      ? ''
      : ` ${uncountedOthers === 1 ? '1 se guarda' : `${uncountedOthers} se guardan`} en otro almacén: cuenta antes los demás almacenes.`;
  const recipes = inventory.recipes;
  const countedRecipes = inventory.countedRecipes ?? 0;
  const shownRecipes = (recipes ?? []).filter(
    (r) => (!term || foldAccents(r.recipeName).includes(term)) && (!open || !onlyPending || r.counted === null),
  );
  const recipesText = countedRecipes === 1 ? '1 plato elaborado' : `${countedRecipes} platos elaborados`;
  const uncountedRecipes = distribute ? 0 : (recipes ?? []).filter((r) => r.counted === null).length;
  const canZero = inventory.countedCount > 0 && uncounted + uncountedRecipes > 0;
  const zeroing = zeroUncounted && canZero;
  const uncountedText = [
    uncounted > 0 ? `${uncounted} ${uncounted === 1 ? 'artículo' : 'artículos'}` : null,
    uncountedRecipes > 0
      ? `${uncountedRecipes} ${uncountedRecipes === 1 ? 'plato elaborado' : 'platos elaborados'}`
      : null,
  ]
    .filter(Boolean)
    .join(' y ')
    .concat(' sin contar');

  /** Abre el recuento de un artículo; si no salía en la lista, lo añade. */
  const countProduct = async (p: ComboboxProduct) => {
    if (!allLines.some((l) => l.productId === p.id)) {
      let counting: CountingInfo = { pieces: null, counterPortions: null };
      try {
        counting = await fetchPieceCounting(p.id);
      } catch (err) {
        addNotification({
          type: 'warning',
          title: 'Este artículo no se puede contar por piezas ahora',
          message: resolveErrorMessage(err, 'Puedes apuntarlo en su unidad.'),
        });
      }
      setExtra((prev) => [extraLine(p, counting), ...prev.filter((l) => l.productId !== p.id)]);
    }
    setCountingId(p.id);
  };

  const closingSummary = () => {
    const articles = inventory.countedCount === 1 ? '1 artículo' : `${inventory.countedCount} artículos`;
    const stockText =
      inventory.countedCount === 0
        ? 'No has contado ningún artículo: su stock no cambia.'
        : distribute
          ? `Lo contado de ${articles} se traspasa desde ${sourceName} a ${inventory.warehouse.name}. Lo que no hayas contado no se toca.`
          : `El stock de ${inventory.warehouse.name} pasa a ser lo contado en ${articles}, registrando cada diferencia como ajuste. ${zeroing ? `Además, ${uncountedText} ${uncounted + uncountedRecipes === 1 ? 'pasa' : 'pasan'} a 0.${othersWarning}` : 'Lo que no hayas contado no se toca.'}`;
    const recipesNote =
      countedRecipes > 0 ? `${recipesText} ${countedRecipes === 1 ? 'suma' : 'suman'} su valor al inventario.` : '';
    return [stockText, recipesNote].filter(Boolean).join(' ');
  };

  const handleComplete = async () => {
    if (unexplained.length > 0 && !zeroing) {
      setCloseWarning(true);
      return;
    }
    const ok = await confirm({
      title: `Cerrar «${inventory.name}»`,
      description: closingSummary(),
      confirmText: 'Cerrar y aplicar',
      variant: 'warning',
    });
    if (ok) await closeInventory();
  };

  const closeInventory = async () => {
    try {
      const result = await complete.mutateAsync({ zeroUncounted: zeroing });
      addNotification({
        type: 'success',
        title: 'Inventario cerrado',
        message:
          `Valor: ${formatEuro(result.totalValue)}. ${result.changed} cantidades actualizadas.` +
          (result.zeroed > 0 ? ` ${result.zeroed} sin contar puestas a 0.` : '') +
          (result.cleanFromRaw.length > 0
            ? ` ${result.cleanFromRaw.length} artículos contados limpios se han descontado del sucio de ${sourceName}, porque allí no figuraba limpio.`
            : '') +
          (result.sourceBelowZero.length > 0
            ? ` ${result.sourceBelowZero.length} han quedado en negativo en ${sourceName}: se contó más de lo que figuraba. Corrígelo con un inventario de ${sourceName}.`
            : ''),
      });
    } catch (err) {
      addNotification({ type: 'error', title: 'No se pudo cerrar', message: resolveErrorMessage(err, '') });
    }
  };

  const handleDiscard = async () => {
    const ok = await confirm({
      title: 'Descartar inventario',
      description: 'Se borra el recuento de todos hasta ahora. El stock no cambia.',
      confirmText: 'Descartar',
      variant: 'destructive',
    });
    if (!ok) return;
    await discard.mutateAsync();
    onBack();
  };

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]"
      >
        <ArrowLeft aria-hidden className="h-4 w-4" /> Inventarios
      </button>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-bold">{inventory.name}</h2>
          <Badge variant={open ? 'default' : 'secondary'}>{open ? 'Abierto' : 'Cerrado'}</Badge>
        </div>
        <p className="mt-1 text-sm text-[var(--on-surface-variant)]">
          {MODE_LABEL[inventory.mode]}
          {` · ${inventory.warehouse.name}`}
          {distribute && open && `. Al cerrar, lo contado se resta de ${sourceName}.`}
        </p>
      </div>

      {/* Arriba y no fijo abajo: en móvil el pie lo tapan el menú y el asistente. */}
      <div className="space-y-3 rounded-lg border border-[var(--outline-variant)] p-3">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-xs text-[var(--on-surface-variant)]">
              {open ? 'Valor de lo contado' : 'Valor del inventario'}
            </p>
            <p className="text-2xl font-bold">
              {open
                ? formatEuro(inventory.countedValue)
                : inventory.totalValue !== null
                  ? formatEuro(inventory.totalValue)
                  : 'Sin valorar'}
            </p>
            {!open && inventory.totalValue === null && (
              <p className="text-xs text-[var(--on-surface-variant)]">
                Se cerró antes de que los inventarios guardaran precios.
              </p>
            )}
          </div>
          <div className="text-right">
            <p className="text-xs text-[var(--on-surface-variant)]">Contados</p>
            <p className="text-sm font-semibold">
              {inventory.countedCount}
              {open && ` de ${ownLines.length}`}
            </p>
            {countedRecipes > 0 && <p className="text-xs text-[var(--on-surface-variant)]">y {recipesText}</p>}
          </div>
        </div>
        {open && canZero && (
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-sm">
            <input
              type="checkbox"
              checked={zeroUncounted}
              onChange={(e) => setZeroUncounted(e.target.checked)}
              className="h-5 w-5 shrink-0 cursor-pointer"
            />
            <span>
              Poner a 0 lo que no he contado
              <span className="block text-xs text-[var(--on-surface-variant)]">
                {uncountedText}. Márcalo solo si has contado todo el almacén.{othersWarning}
              </span>
            </span>
          </label>
        )}
        {open && (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={handleDiscard} disabled={discard.isPending} className="min-h-[44px]">
              Descartar
            </Button>
            <Button
              onClick={handleComplete}
              disabled={(inventory.countedCount === 0 && countedRecipes === 0) || complete.isPending}
              className="min-h-[44px]"
            >
              {complete.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Cerrar inventario
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-48 max-w-md flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--on-surface-variant)]"
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar artículo"
            aria-label="Buscar artículo"
            className="min-h-[44px] w-full rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] py-2 pl-9 pr-10 text-base"
          />
          {search && (
            <button
              type="button"
              aria-label="Borrar búsqueda"
              onClick={() => setSearch('')}
              className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full hover:bg-[var(--surface-container-high)]"
            >
              <X aria-hidden className="h-4 w-4" />
            </button>
          )}
        </div>
        {open && (
          <Button variant="outline" onClick={() => setScanning(true)} className="min-h-[44px]">
            <ScanBarcode aria-hidden className="mr-2 h-4 w-4" />
            Escanear
          </Button>
        )}
        {open && (
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} />
            Solo sin contar
          </label>
        )}
      </div>

      {open && !marked && (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="mb-1 text-xs text-[var(--on-surface-variant)]">¿Falta un artículo? Añádelo:</p>
            <ProductCombobox value="" onSelect={countProduct} />
          </div>
          {!onlyUnexplained && (
            <Button variant="outline" onClick={() => setMarked([])} className="min-h-[44px] max-sm:w-full">
              Quitar lo que no va aquí
            </Button>
          )}
        </div>
      )}

      {open && marked && (
        <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-high)] p-3">
          <p aria-live="polite" className="text-sm font-semibold">
            {markedLines.length === 0
              ? `Marca lo que no se guarda en ${inventory.warehouse.name}`
              : plural(markedLines.length, 'marcado', 'marcados')}
          </p>
          <div className="flex flex-wrap gap-2 max-sm:w-full">
            <Button variant="outline" onClick={() => setMarked(null)} className="min-h-[44px] max-sm:flex-1">
              Cancelar
            </Button>
            <Button
              onClick={() => setMovingOut(true)}
              disabled={markedLines.length === 0}
              className="min-h-[44px] max-sm:flex-1"
            >
              {markedLines.length === 1 ? 'No se guarda aquí' : 'No se guardan aquí'}
            </Button>
          </div>
        </div>
      )}

      {open && onlyUnexplained && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p>Solo los que están en negativo y sin contar.</p>
          <Button variant="outline" onClick={() => setOnlyUnexplained(false)} className="min-h-[44px]">
            Ver todos los artículos
          </Button>
        </div>
      )}

      {recipes && !marked && !onlyUnexplained && (open ? !term || shownRecipes.length > 0 : shownRecipes.length > 0) && (
        <InventoryRecipesSection
          inventoryId={inventoryId}
          warehouseName={inventory.warehouse.name}
          lines={shownRecipes}
          open={open}
        />
      )}

      {lines.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--outline-variant)] p-8 text-center text-sm text-[var(--on-surface-variant)]">
          {onlyUnexplained && !term
            ? 'Ya no queda ninguno por aclarar.'
            : ownLines.length === 0 && !term
            ? open
              ? 'Ninguna categoría se guarda en este almacén. Busca o añade los artículos que veas.'
              : 'En este inventario no se contó nada.'
            : onlyPending && !term
              ? 'Ya está todo contado.'
              : 'Ningún artículo coincide con la búsqueda.'}
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => {
            const done = g.lines.filter(isCounted).length;
            return (
              <section key={g.title} aria-label={g.title}>
                <h3 className={`${marked ? '' : 'sticky top-0 z-10'} mb-2 flex items-baseline gap-2 border-b border-[var(--outline-variant)] bg-background pb-1 pt-1`}>
                  <span className="text-base font-semibold text-primary">{g.title}</span>
                  <span className="text-sm text-[var(--on-surface-variant)]">
                    {open ? `${done} de ${g.lines.length} contados` : g.lines.length}
                  </span>
                </h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {g.lines.map((line) =>
                    marked ? (
                      <InventorySelectCard
                        key={line.productId}
                        line={line}
                        checked={marked.includes(line.productId)}
                        onToggle={() => toggleMarked(line.productId)}
                      />
                    ) : (
                      <InventoryCountCard
                        key={line.productId}
                        line={line}
                        open={open}
                        distribute={distribute}
                        sourceName={sourceName}
                        onOpen={() => setCountingId(line.productId)}
                      />
                    ),
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {open && otherCount > 0 && !term && !marked && !onlyUnexplained && (
        <Button variant="outline" onClick={() => setShowOthers((v) => !v)} className="min-h-[44px] max-sm:w-full">
          {showOthers ? 'Ver solo lo de este almacén' : `Ver también lo que se guarda en otro sitio (${otherCount})`}
        </Button>
      )}

      {open && movingOut && markedLines.length > 0 && (
        <InventoryMoveOutDialog
          inventoryId={inventoryId}
          warehouse={inventory.warehouse}
          lines={markedLines}
          onClose={() => setMovingOut(false)}
          onDone={() => {
            setMovingOut(false);
            setMarked(null);
          }}
        />
      )}

      {open && closeWarning && (
        <InventoryNegativesDialog
          warehouseName={inventory.warehouse.name}
          lines={unexplained}
          summary={closingSummary()}
          onClose={() => setCloseWarning(false)}
          onCount={() => {
            setCloseWarning(false);
            setMarked(null);
            setSearch('');
            setOnlyUnexplained(true);
          }}
          onCloseAnyway={() => {
            setCloseWarning(false);
            closeInventory();
          }}
        />
      )}

      {open && scanning && (
        <InventoryScanFlow
          onProduct={(p) => {
            setScanning(false);
            countProduct(p);
          }}
          onClose={() => setScanning(false)}
        />
      )}

      {open && countingLine && movingCounted && canMoveCounting && (
        <InventoryMoveOutDialog
          inventoryId={inventoryId}
          warehouse={inventory.warehouse}
          lines={[countingLine]}
          onClose={() => setMovingCounted(false)}
          onDone={() => {
            setMovingCounted(false);
            setCountingId(null);
          }}
        />
      )}

      {open && countingLine && !(movingCounted && canMoveCounting) && (
        <InventoryCountDialog
          key={countingLine.productId}
          inventoryId={inventoryId}
          warehouseId={inventory.warehouse.id}
          warehouseName={inventory.warehouse.name}
          line={countingLine}
          onClose={() => {
            setMovingCounted(false);
            setCountingId(null);
          }}
          onMoveOut={canMoveCounting ? () => setMovingCounted(true) : undefined}
        />
      )}
    </div>
  );
}
