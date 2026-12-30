'use client';

import { useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useConfirm } from '@/contexts/confirm.context';
import { useNotification } from '@/components/notification-system';
import { resolveErrorMessage } from '@/hooks/use-api';
import { isBelowZero, useInventory, type InventoryCountEntry, type InventoryLine } from '@/hooks/use-inventory';
import { formatQuantity } from '@/lib/utils';
import { STOCK_STATE_LABEL, type StockState } from '@/lib/stock-state';
import {
  boxesLabel,
  cleanToRaw,
  detectUnitMixup,
  entryBreakdown,
  formatPlural,
  looseLabel,
  parseQty,
  piecesToReference,
  quantityText,
  unitWords,
} from '@/lib/inventory-count-units';

const fieldClass =
  'mt-1 min-h-[44px] w-full rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-base';

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

interface Props {
  inventoryId: string;
  warehouseId: string;
  warehouseName: string;
  line: InventoryLine;
  onClose: () => void;
  /** Decir que no se guarda en este almacén; sin ella no se ofrece. */
  onMoveOut?: () => void;
}

/**
 * Contar un artículo: cajas y sueltas en campos separados, con el total a la
 * vista antes de apuntarlo. Cada recuento queda a nombre de quien cuenta y se
 * suma a los de los demás; aquí se ven y se puede borrar uno equivocado.
 * Lo que se compra a peso y se guarda porcionado se cuenta en piezas: el peso
 * de cada una se escribe la primera vez y queda guardado en el artículo.
 * Si tiene contador de platos, se ve lo que marca y se puede usar esa cifra.
 * Lo que se guarda limpio se pesa limpio y se le suma la merma.
 * Si ha salido más de lo que constaba se explica, en vez de enseñar un negativo.
 * También se pone la balda del artículo en este almacén.
 */
export function InventoryCountDialog({ inventoryId, warehouseId, warehouseName, line, onClose, onMoveOut }: Props) {
  const { addEntry, deleteEntry, setShelf } = useInventory(inventoryId);
  const confirm = useConfirm();
  const addNotification = useNotification();
  const [state, setState] = useState<StockState>(line.counts[0].state);
  const [boxesRaw, setBoxesRaw] = useState('');
  const [looseRaw, setLooseRaw] = useState('');
  const [shelfRaw, setShelfRaw] = useState(line.shelf === null ? '' : String(line.shelf));

  const [byPieces, setByPieces] = useState(!!line.pieces && (!!line.pieces.weight || !!line.counterPortions));
  const [piecesRaw, setPiecesRaw] = useState('');
  const [weightRaw, setWeightRaw] = useState(
    String(line.pieces?.weight ?? line.pieces?.suggested ?? '').replace('.', ','),
  );

  const [weighedClean, setWeighedClean] = useState(!!line.pieces?.looseClean);

  const unit = line.unit || 'ud';
  const split = line.counts.length > 1;
  const withBoxes = line.formatSize > 1 && !!line.purchaseFormat;
  const count = line.counts.find((c) => c.state === state) ?? line.counts[0];

  // Con stock limpio aparte ya se elige arriba, y sin merma pesa lo mismo.
  const canWeighClean = !!line.pieces && !split && line.wastePercentage > 0 && line.wastePercentage < 100;
  const looseClean = canWeighClean && weighedClean;

  const boxes = parseQty(boxesRaw);
  const loose = parseQty(looseRaw);
  const pieces = byPieces ? parseQty(piecesRaw) : null;
  const pieceWeight = parseQty(weightRaw);
  const invalid =
    boxes === undefined || loose === undefined || pieces === undefined || (byPieces && pieceWeight === undefined);
  const empty = boxes === null && loose === null && pieces === null;
  const missingWeight = pieces !== null && !pieceWeight;
  const total = invalid
    ? null
    : (boxes ?? 0) * line.formatSize +
      (looseClean ? cleanToRaw(loose ?? 0, line.wastePercentage) : (loose ?? 0)) +
      piecesToReference(pieces ?? 0, pieceWeight ?? 0, unit, line.wastePercentage, state === 'CLEAN');
  // El contador suma todos los sitios: se propone lo que aún no se ha apuntado aquí.
  const countedPieces = count.entries.reduce((sum, e) => sum + (e.pieces ?? 0), 0);
  const counterLeft = Math.max(0, (line.counterPortions ?? 0) - countedPieces);
  const breakdown = (e: Pick<InventoryCountEntry, 'boxes' | 'loose' | 'looseClean' | 'pieces' | 'quantity'>) =>
    entryBreakdown(e, unit, line.purchaseFormat);

  /** Si lo escrito parece de la otra unidad, pregunta antes de apuntarlo. */
  const confirmUnits = async () => {
    if (invalid) return false;
    if (pieces !== null) return true;
    const mixup = detectUnitMixup({
      boxes,
      loose,
      // Sin campo de cajas no hay confusión posible.
      formatSize: withBoxes ? line.formatSize : 1,
      already: count.counted ?? 0,
      system: count.systemQuantity,
    });
    if (!mixup) return true;
    const boxesName = formatPlural(line.purchaseFormat).toLowerCase();
    const inBoxes = formatQuantity(count.systemQuantity / line.formatSize);
    const typed = breakdown({ boxes, loose, looseClean, pieces, quantity: total ?? 0 });
    return confirm({
      title: `¿Son ${boxesName} o sueltas?`,
      description:
        `Figuran ${quantityText(count.systemQuantity, unit)} (${inBoxes} ${boxesName}). ` +
        (mixup === 'boxes-as-units'
          ? `Has escrito ${typed} ${unitWords(unit).feminine ? 'sueltas' : 'sueltos'}. Si has contado ${boxesName}, corrígelo y escríbelo en el campo de ${boxesName}.`
          : `Has escrito ${typed}, que son ${quantityText(total ?? 0, unit)}. Si has contado sueltas, corrígelo.`),
      confirmText: `Sí, son ${typed}`,
      cancelText: 'Corregir',
      variant: 'warning',
    });
  };

  const missing = isBelowZero(count.systemQuantity) && count.counted === null;

  const nothingLeft = async () => {
    if (addEntry.isPending) return;
    try {
      await addEntry.mutateAsync({ productId: line.productId, state, loose: 0 });
      addNotification({ type: 'success', title: 'Recuento apuntado', message: `${line.productName}: no queda nada.` });
      onClose();
    } catch (err) {
      addNotification({ type: 'error', title: 'No se apuntó el recuento', message: resolveErrorMessage(err, '') });
    }
  };

  const submit = async () => {
    if (invalid || empty || missingWeight || addEntry.isPending) return;
    if (!(await confirmUnits())) return;
    try {
      await addEntry.mutateAsync({
        productId: line.productId,
        state,
        boxes: boxes ?? undefined,
        loose: loose ?? undefined,
        ...(canWeighClean && loose !== null ? { looseClean } : {}),
        ...(pieces !== null ? { pieces, pieceWeight: pieceWeight ?? undefined } : {}),
      });
      addNotification({
        type: 'success',
        title: 'Recuento apuntado',
        message: `${line.productName}: ${quantityText(total ?? 0, unit)}.`,
      });
      onClose();
    } catch (err) {
      addNotification({ type: 'error', title: 'No se apuntó el recuento', message: resolveErrorMessage(err, '') });
    }
  };

  const removeEntry = async (entry: InventoryCountEntry) => {
    const ok = await confirm({
      title: 'Borrar recuento',
      description: `Se borra el recuento de ${entry.userName} (${breakdown(entry)}). El total pasa a la suma de los demás.`,
      confirmText: 'Borrar',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await deleteEntry.mutateAsync(entry.id);
    } catch (err) {
      addNotification({ type: 'error', title: 'No se borró el recuento', message: resolveErrorMessage(err, '') });
    }
  };

  const saveShelf = async () => {
    const t = shelfRaw.trim();
    const shelf = t === '' ? null : Number(t);
    if (shelf !== null && (!Number.isInteger(shelf) || shelf < 1 || shelf > 999)) {
      addNotification({ type: 'error', title: 'Balda no válida', message: 'Escribe un número del 1 al 999.' });
      return;
    }
    if (shelf === line.shelf) return;
    try {
      await setShelf.mutateAsync({ warehouseId, productId: line.productId, shelf });
    } catch (err) {
      addNotification({ type: 'error', title: 'No se guardó la balda', message: resolveErrorMessage(err, '') });
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="pr-8">{line.productName}</DialogTitle>
          <DialogDescription>
            {warehouseName}
            {!missing && ` · figuran ${quantityText(count.systemQuantity, unit)}`}
            {split && ` ${STOCK_STATE_LABEL[state].toLowerCase()}`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {split && (
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Sucio o limpio">
              {line.counts.map((c) => (
                <button
                  key={c.state}
                  type="button"
                  role="radio"
                  aria-checked={state === c.state}
                  onClick={() => setState(c.state)}
                  className={`min-h-[44px] cursor-pointer rounded-lg border text-sm font-semibold ${
                    state === c.state
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-[var(--outline-variant)] hover:bg-[var(--surface-container-high)]'
                  }`}
                >
                  {STOCK_STATE_LABEL[c.state]}
                </button>
              ))}
            </div>
          )}

          {missing && (
            <div className="rounded-lg border border-warning p-3 text-sm">
              <p className="font-semibold text-warning">
                {count.systemQuantity === -1 ? 'Ha salido' : 'Han salido'} {quantityText(-count.systemQuantity, unit)} que
                no constaban aquí
              </p>
              <p className="mt-1">Apunta lo que hay ahora. Al cerrar el inventario queda corregido.</p>
            </div>
          )}

          {typeof line.counterPortions === 'number' && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <p>
                El contador de platos marca{' '}
                <strong className="tabular-nums">{formatQuantity(line.counterPortions)}</strong>
                <span className="block text-xs text-[var(--on-surface-variant)]">
                  Es el total de todos los sitios.
                  {countedPieces > 0 && ` Aquí ya hay ${formatQuantity(countedPieces)} apuntadas.`}
                </span>
              </p>
              {line.pieces && counterLeft > 0 && (
                <Button
                  variant="outline"
                  className="min-h-[44px]"
                  onClick={() => {
                    setByPieces(true);
                    setPiecesRaw(String(counterLeft).replace('.', ','));
                  }}
                >
                  Usar {formatQuantity(counterLeft)}
                </Button>
              )}
            </div>
          )}

          {line.pieces && byPieces && (
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm">
                <span className="text-[var(--on-surface-variant)]">Piezas</span>
                <input
                  autoFocus
                  inputMode="decimal"
                  value={piecesRaw}
                  onChange={(e) => setPiecesRaw(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && submit()}
                  className={fieldClass}
                />
              </label>
              <label className="block text-sm">
                <span className="text-[var(--on-surface-variant)]">
                  {line.pieces.unit === 'g' ? 'Gramos' : 'Mililitros'} por pieza
                </span>
                <input
                  inputMode="decimal"
                  value={weightRaw}
                  aria-describedby="piece-weight-help"
                  onChange={(e) => setWeightRaw(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && submit()}
                  className={fieldClass}
                />
              </label>
              <p id="piece-weight-help" className="col-span-2 text-xs text-[var(--on-surface-variant)]">
                Peso ya limpio, como va al plato. Se guarda para la próxima vez.
              </p>
            </div>
          )}

          <div className={withBoxes ? 'grid grid-cols-2 gap-3' : ''}>
            {withBoxes && (
              <label className="block text-sm">
                <span className="text-[var(--on-surface-variant)]">
                  {boxesLabel(line.purchaseFormat, line.formatSize, unit)}
                </span>
                <input
                  autoFocus={!byPieces}
                  inputMode="decimal"
                  value={boxesRaw}
                  onChange={(e) => setBoxesRaw(e.target.value)}
                  className={fieldClass}
                />
              </label>
            )}
            <label className="block text-sm">
              <span className="text-[var(--on-surface-variant)]">{looseLabel(unit, withBoxes || byPieces)}</span>
              <input
                autoFocus={!withBoxes && !byPieces}
                inputMode="decimal"
                value={looseRaw}
                onChange={(e) => setLooseRaw(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submit()}
                className={fieldClass}
              />
            </label>
          </div>

          {/* Las piezas ya son limpias: solo se pregunta por los kilos sueltos. */}
          {canWeighClean && (!byPieces || loose !== null) && (
            <div>
              <div
                className="grid grid-cols-2 gap-2"
                role="radiogroup"
                aria-label={byPieces ? 'Cómo has pesado lo suelto' : 'Cómo lo has pesado'}
              >
                {[
                  { clean: false, label: 'Sin limpiar' },
                  { clean: true, label: 'Peso limpio' },
                ].map((o) => (
                  <button
                    key={o.label}
                    type="button"
                    role="radio"
                    aria-checked={looseClean === o.clean}
                    onClick={() => setWeighedClean(o.clean)}
                    className={`min-h-[44px] cursor-pointer rounded-lg border text-sm font-semibold ${
                      looseClean === o.clean
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-[var(--outline-variant)] hover:bg-[var(--surface-container-high)]'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              {looseClean && (
                <p className="mt-1 text-xs text-[var(--on-surface-variant)]">
                  Se le suma la merma del {formatQuantity(line.wastePercentage)} %, porque el stock va en peso de
                  compra.
                </p>
              )}
            </div>
          )}

          {line.pieces && !byPieces && (
            <Button variant="outline" className="min-h-[44px] w-full" onClick={() => setByPieces(true)}>
              Contar por piezas
            </Button>
          )}

          {count.entries.length === 0 && empty && (
            <Button
              variant="outline"
              className="min-h-[44px] w-full"
              onClick={nothingLeft}
              disabled={addEntry.isPending}
            >
              No queda nada
            </Button>
          )}

          {onMoveOut && empty && (
            <Button
              variant="outline"
              className="min-h-[44px] w-full"
              onClick={onMoveOut}
              disabled={addEntry.isPending}
            >
              No se guarda aquí
            </Button>
          )}

          <p className="text-sm" aria-live="polite">
            {invalid ? (
              <span className="text-error">Escribe solo números.</span>
            ) : empty ? (
              <span className="text-[var(--on-surface-variant)]">Escribe lo que has contado.</span>
            ) : missingWeight ? (
              <span className="text-[var(--on-surface-variant)]">Escribe cuánto pesa cada pieza.</span>
            ) : (
              <>
                Apuntas <strong className="text-lg tabular-nums">{quantityText(total ?? 0, unit)}</strong>
                {count.entries.length > 0 && (
                  <span className="text-[var(--on-surface-variant)]">
                    {' '}
                    · total con los demás {quantityText((count.counted ?? 0) + (total ?? 0), unit)}
                  </span>
                )}
              </>
            )}
          </p>

          {count.entries.length > 0 && (
            <div>
              <p className="mb-1 text-sm text-[var(--on-surface-variant)]">Ya contado</p>
              <ul className="divide-y divide-[var(--outline-variant)] rounded-lg border border-[var(--outline-variant)]">
                {count.entries.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-2 py-1 pl-3 pr-1 text-sm">
                    <span className="min-w-0">
                      <span className="font-medium">{e.userName}</span>{' '}
                      <span className="tabular-nums">{breakdown(e)}</span>{' '}
                      <span className="text-xs text-[var(--on-surface-variant)]">{timeOf(e.createdAt)}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => removeEntry(e)}
                      disabled={deleteEntry.isPending}
                      aria-label={`Borrar el recuento de ${e.userName}`}
                      className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-error disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Trash2 aria-hidden className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <label className="flex items-center justify-between gap-3 text-sm">
            <span className="text-[var(--on-surface-variant)]">Balda en {warehouseName}</span>
            <input
              inputMode="numeric"
              value={shelfRaw}
              onChange={(e) => setShelfRaw(e.target.value)}
              onBlur={saveShelf}
              placeholder="Sin balda"
              className="min-h-[44px] w-28 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-right text-base"
            />
          </label>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={addEntry.isPending}>
            Cerrar
          </Button>
          <Button onClick={submit} disabled={invalid || empty || missingWeight || addEntry.isPending}>
            {addEntry.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Apuntar recuento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
