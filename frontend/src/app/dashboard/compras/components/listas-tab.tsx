'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ClipboardList,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  Wand2,
} from 'lucide-react';
import { useConfirm } from '@/contexts/confirm.context';
import { useNotification } from '@/components/notification-system';
import {
  fetchSupplierCatalogProducts,
  useCompraSupplierOptions,
  useCreatePurchaseList,
  useDeletePurchaseList,
  useGenerateOrderFromList,
  usePurchaseLists,
  useUpdatePurchaseList,
  type PurchaseList,
  type SupplierCatalogProduct,
} from '@/hooks/use-purchase-lists';
import { useCheaperSuppliers } from '@/hooks/use-supplier-comparison';
import { CheaperSupplierNotice } from './cheaper-supplier-notice';
import { ProductSearchInput } from './product-search-input';

/**
 * `canManage`: editar el checklist y generar pedidos. `canCreateOrDelete`:
 * crear y borrar listas, solo con Compras completo (quien pide con sus listas
 * asignadas no puede).
 */
export function ListasTab({
  canManage,
  canCreateOrDelete,
}: {
  canManage: boolean;
  canCreateOrDelete: boolean;
}) {
  const { data: lists, isFetchedAfterMount, error } = usePurchaseLists();
  const { data: suppliers } = useCompraSupplierOptions();
  const createMut = useCreatePurchaseList();
  const addNotification = useNotification();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newSupplierId, setNewSupplierId] = useState('');
  const [isPrefillingCatalog, setIsPrefillingCatalog] = useState(false);
  // Catálogo del proveedor recién traído para la lista creada, aún sin
  // guardar: se muestra como propuesta sin marcar (el usuario elige qué
  // incluir). No se persiste nada hasta "Guardar checklist".
  const [pendingCatalog, setPendingCatalog] = useState<{
    listId: string;
    products: SupplierCatalogProduct[];
  } | null>(null);

  const list = (lists ?? []).find((l) => l.id === selectedId) ?? null;

  const handleCreate = async () => {
    if (!newName.trim() || !newSupplierId) return;
    setIsPrefillingCatalog(true);
    try {
      const catalog = await fetchSupplierCatalogProducts(newSupplierId);
      const created = await createMut.mutateAsync({
        name: newName.trim(),
        supplierId: newSupplierId,
      });
      setNewName('');
      setSelectedId(created.id);
      setPendingCatalog({ listId: created.id, products: catalog });
      if (catalog.length === 0) {
        addNotification({
          type: 'warning',
          title: 'Lista creada vacía',
          message: 'El proveedor no tiene artículos asignados todavía.',
        });
      } else {
        addNotification({
          type: 'success',
          title: 'Lista creada',
          message: `${catalog.length} artículos del catálogo de ${created.supplier?.name ?? 'el proveedor'}. Marca los que quieras pedir y guarda el checklist.`,
        });
      }
    } catch (e) {
      addNotification({
        type: 'error',
        title: 'No se pudo crear la lista',
        message: e instanceof Error ? e.message : 'Error desconocido',
      });
    } finally {
      setIsPrefillingCatalog(false);
    }
  };

  // El editor copia la lista al abrirse: con datos de caché podría mostrar
  // cantidades de un checklist que ya se pidió.
  if (!isFetchedAfterMount) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-[var(--on-surface-variant)]">
        <Loader2 className="h-5 w-5 animate-spin" /> Cargando listas...
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-2xl bg-[var(--error-container)] p-6 text-[var(--on-error-container)]">
        No se pudieron cargar las listas: {error.message}
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[280px,1fr]">
      <aside className="space-y-4">
        {canManage && canCreateOrDelete && (
          <div className="space-y-2 rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-4">
            <h2 className="text-sm font-semibold text-[var(--on-surface)]">Nueva lista</h2>
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Nombre (p. ej. Semanal pescado)"
              className="w-full rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-sm text-[var(--on-surface)] outline-none focus:border-[var(--primary)]"
            />
            <select
              value={newSupplierId}
              onChange={(e) => setNewSupplierId(e.target.value)}
              className="w-full rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-sm text-[var(--on-surface)]"
            >
              <option value="">Proveedor...</option>
              {(suppliers ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button
              onClick={handleCreate}
              disabled={!newName.trim() || !newSupplierId || createMut.isPending || isPrefillingCatalog}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {createMut.isPending || isPrefillingCatalog ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Crear lista
            </button>
          </div>
        )}

        <ul className="space-y-2">
          {(lists ?? []).map((l) => (
            <li key={l.id}>
              <button
                onClick={() => setSelectedId(l.id)}
                className={`w-full rounded-2xl border px-4 py-3 text-left transition ${
                  l.id === selectedId
                    ? 'border-[var(--primary)] bg-[var(--surface-container-low)]'
                    : 'border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] hover:bg-[var(--surface-container-low)]'
                }`}
              >
                <p className="flex items-center gap-2 font-medium text-[var(--on-surface)]">
                  <ClipboardList className="h-4 w-4 text-[var(--primary)]" />
                  {l.name}
                </p>
                <p className="mt-0.5 text-xs text-[var(--on-surface-variant)]">
                  {l.supplier?.name} · {l.items.length} artículos
                </p>
              </button>
            </li>
          ))}
          {(lists ?? []).length === 0 && (
            <li className="rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-4 text-sm text-[var(--on-surface-variant)]">
              Sin listas todavía.
            </li>
          )}
        </ul>
      </aside>

      {list ? (
        // key fuerza remontar el editor al cambiar de lista (estado limpio)
        <ListEditor
          key={list.id}
          list={list}
          canManage={canManage}
          canDelete={canCreateOrDelete}
          pendingCatalog={
            pendingCatalog?.listId === list.id ? pendingCatalog.products : undefined
          }
          onSaved={() => setPendingCatalog(null)}
        />
      ) : (
        <div className="rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-10 text-center text-[var(--on-surface-variant)]">
          Selecciona una lista para ver su checklist o crea una nueva.
        </div>
      )}
    </div>
  );
}

interface EditorRow {
  productId: string;
  name: string;
  unitHint: string;
  /** null = sin cantidad todavía: el usuario la escribe sin borrar nada. */
  quantity: number | null;
  checked: boolean;
}

function sortRowsByName(rows: EditorRow[]): EditorRow[] {
  return [...rows].sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
}

function ListEditor({
  list,
  canManage,
  canDelete,
  pendingCatalog,
  onSaved,
}: {
  list: PurchaseList;
  canManage: boolean;
  canDelete: boolean;
  /** Catálogo recién traído para una lista creada sin guardar todavía. */
  pendingCatalog?: SupplierCatalogProduct[];
  onSaved: () => void;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const addNotification = useNotification();
  const updateMut = useUpdatePurchaseList();
  const deleteMut = useDeletePurchaseList();
  const generateMut = useGenerateOrderFromList();
  const { data: cheaper, isError: cheaperFailed } = useCheaperSuppliers(list.id);
  const cheaperByProduct = new Map((cheaper ?? []).map((c) => [c.productId, c]));

  // Un checklist guardado y aún sin pedir (draftSavedAt) se recupera tal cual:
  // marcas y cantidades. En cualquier otro caso (catálogo pendiente o pedido ya
  // generado) todo arranca sin marcar y vacío, para no heredar las cantidades
  // del pedido anterior. defaultQuantity no se usa aquí: es el fallback de los
  // pedidos programados y no distingue una cantidad vacía de un 1.
  const hasSavedChecklist = !!list.draftSavedAt;
  const [rows, setRows] = useState<EditorRow[]>(
    sortRowsByName(
      pendingCatalog && list.items.length === 0
        ? pendingCatalog.map((p) => ({
            productId: p.id,
            name: p.name,
            unitHint: p.purchaseFormat || p.referenceUnit || '',
            quantity: null,
            checked: false,
          }))
        : list.items.map((item) => ({
            productId: item.productId,
            name: item.product?.name ?? item.productId,
            unitHint: item.product?.purchaseFormat || item.product?.referenceUnit || '',
            quantity: hasSavedChecklist ? (item.draftQuantity ?? null) : null,
            checked: hasSavedChecklist,
          })),
    ),
  );

  const notifyError = (e: unknown, fallback: string) =>
    addNotification({
      type: 'error',
      title: 'Error',
      message: e instanceof Error ? e.message : fallback,
    });

  const [isSyncing, setIsSyncing] = useState(false);
  const [notes, setNotes] = useState(list.notes ?? '');
  const [additionalItems, setAdditionalItems] = useState(list.additionalItems ?? '');

  const checkedCount = rows.filter((r) => r.checked).length;
  const allChecked = rows.length > 0 && checkedCount === rows.length;
  const someChecked = checkedCount > 0;

  // El check determina pertenencia a la lista: solo se persiste lo marcado.
  const handleSave = async () => {
    if (!rows.some((r) => r.checked)) {
      const ok = await confirm({
        title: 'Guardar checklist vacío',
        description:
          'No has marcado ningún artículo. Si continúas, la lista se guardará sin artículos.',
        confirmText: 'Guardar vacío',
        variant: 'warning',
      });
      if (!ok) return;
    }
    try {
      await updateMut.mutateAsync({
        id: list.id,
        data: {
          items: rows
            .filter((r) => r.checked)
            .map((r) => ({
              productId: r.productId,
              // Sin cantidad → el backend guarda 1 (fallback del cron).
              defaultQuantity: r.quantity ?? undefined,
            })),
          notes,
          additionalItems,
        },
      });
      addNotification({ type: 'success', title: 'Lista guardada', message: list.name });
      onSaved();
    } catch (e) {
      notifyError(e, 'No se pudo guardar la lista');
    }
  };

  // Trae el catálogo del proveedor y añade como filas nuevas (sin marcar) los
  // artículos que aún no están en el checklist; no toca las filas existentes.
  const handleSyncCatalog = async () => {
    setIsSyncing(true);
    try {
      const catalog = await fetchSupplierCatalogProducts(list.supplierId);
      const existingIds = new Set(rows.map((r) => r.productId));
      const missing = catalog.filter((p) => !existingIds.has(p.id));
      if (missing.length === 0) {
        addNotification({
          type: 'info',
          title: 'Sin artículos nuevos',
          message: 'El checklist ya cubre todo el catálogo del proveedor.',
        });
        return;
      }
      setRows((prev) =>
        sortRowsByName([
          ...prev,
          ...missing.map((p) => ({
            productId: p.id,
            name: p.name,
            unitHint: p.purchaseFormat || p.referenceUnit || '',
            quantity: null,
            checked: false,
          })),
        ]),
      );
      addNotification({
        type: 'success',
        title: 'Catálogo sincronizado',
        message: `${missing.length} artículo(s) nuevo(s) añadidos. Guarda el checklist para persistirlos.`,
      });
    } catch (e) {
      notifyError(e, 'No se pudo sincronizar con el catálogo del proveedor');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleDelete = async () => {
    const ok = await confirm({
      title: `Eliminar la lista "${list.name}"`,
      description: 'Los pedidos ya generados no se ven afectados.',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await deleteMut.mutateAsync(list.id);
    } catch (e) {
      notifyError(e, 'No se pudo eliminar la lista');
    }
  };

  const generate = async (withSelection: boolean) => {
    const selection = rows.filter((r) => r.checked);
    if (withSelection && selection.length === 0) {
      addNotification({
        type: 'warning',
        title: 'Nada seleccionado',
        message: 'Marca al menos un artículo del checklist.',
      });
      return;
    }
    const missingQty = selection.filter((r) => !r.quantity || r.quantity <= 0);
    if (withSelection && missingQty.length > 0) {
      addNotification({
        type: 'warning',
        title: 'Falta la cantidad',
        message: `Pon la cantidad de: ${missingQty.map((r) => r.name).join(', ')}`,
      });
      return;
    }
    try {
      // Persiste notas/artículos nuevos si cambiaron, antes de generar (un
      // único PATCH). Así el borrador hereda siempre lo que se ve en pantalla.
      const patch: { notes?: string; additionalItems?: string } = {};
      if (notes !== (list.notes ?? '')) patch.notes = notes;
      if (additionalItems !== (list.additionalItems ?? ''))
        patch.additionalItems = additionalItems;
      if (Object.keys(patch).length) {
        await updateMut.mutateAsync({ id: list.id, data: patch });
      }
      const order = await generateMut.mutateAsync({
        listId: list.id,
        ...(withSelection
          ? {
              items: selection.map((r) => ({
                productId: r.productId,
                quantity: r.quantity as number,
              })),
            }
          : {}),
      });
      // El backend transfiere notas/artículos nuevos al pedido, los limpia de
      // la lista origen y da por pedido el checklist guardado; se refleja
      // también en el estado local para que, si el usuario vuelve atrás, el
      // checklist ya no los muestre.
      setRows((prev) => prev.map((r) => ({ ...r, quantity: null, checked: false })));
      setNotes('');
      setAdditionalItems('');
      addNotification({
        type: 'success',
        title: `Pedido ${order.orderNumber} creado`,
        message: 'Borrador listo para revisar y enviar.',
      });
      router.push(`/dashboard/compras/pedidos/${order.id}`);
    } catch (e) {
      notifyError(e, 'No se pudo generar el pedido');
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--on-surface)]">{list.name}</h2>
          <p className="text-sm text-[var(--on-surface-variant)]">
            Proveedor: {list.supplier?.name}
            {list.location?.name ? ` · Local: ${list.location.name}` : ''}
          </p>
        </div>
        {canManage && canDelete && (
          <button
            onClick={handleDelete}
            className="flex items-center gap-1 rounded-xl px-3 py-2 text-sm text-[var(--error)] hover:bg-[var(--error-container)]"
          >
            <Trash2 className="h-4 w-4" /> Eliminar lista
          </button>
        )}
      </div>

      {rows.length > 0 && canManage && (
        <div className="flex items-center justify-between px-1">
          <label className="flex items-center gap-2 text-sm text-[var(--on-surface-variant)]">
            <input
              type="checkbox"
              checked={allChecked}
              ref={(el) => {
                if (el) el.indeterminate = someChecked && !allChecked;
              }}
              onChange={(e) =>
                setRows((prev) => prev.map((r) => ({ ...r, checked: e.target.checked })))
              }
              aria-label="Seleccionar todos los artículos"
              className="h-5 w-5 accent-[var(--primary)]"
            />
            Seleccionar todos
          </label>
          <span className="text-xs text-[var(--on-surface-variant)]">
            {checkedCount} / {rows.length} seleccionados
          </span>
        </div>
      )}

      {cheaperFailed && rows.length > 0 && (
        <p className="px-1 text-sm text-[var(--on-surface-variant)]">
          No se han podido comparar los precios con otros proveedores. La lista funciona igual.
        </p>
      )}

      <ul className="space-y-2">
        {rows.map((row, index) => (
          <li
            key={row.productId}
            className="flex flex-col gap-2 rounded-xl border border-[var(--outline-variant)] px-3 py-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3"
          >
            <label className="flex min-w-0 flex-1 items-center gap-3">
              <input
                type="checkbox"
                checked={row.checked}
                onChange={(e) =>
                  setRows((prev) =>
                    prev.map((r, i) =>
                      i === index ? { ...r, checked: e.target.checked } : r,
                    ),
                  )
                }
                aria-label={`Incluir ${row.name}`}
                className="h-5 w-5 shrink-0 accent-[var(--primary)]"
              />
              <span className="min-w-0 flex-1 text-sm text-[var(--on-surface)] sm:truncate">
                {row.name}
              </span>
            </label>
            <div className="flex items-center gap-3 pl-7 sm:pl-0">
              <input
                type="number"
                min={0.001}
                step="any"
                value={row.quantity ?? ''}
                placeholder="Cant."
                aria-label={`Cantidad de ${row.name}`}
                onChange={(e) => {
                  const quantity = e.target.value === '' ? null : Number(e.target.value);
                  // Escribir una cantidad marca la fila: ahorra el toque del check.
                  setRows((prev) =>
                    prev.map((r, i) =>
                      i === index
                        ? { ...r, quantity, checked: quantity != null && quantity > 0 ? true : r.checked }
                        : r,
                    ),
                  );
                }}
                className="w-20 shrink-0 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-2 py-1 text-right text-base text-[var(--on-surface)] sm:w-24 sm:text-sm"
              />
              <span className="min-w-0 flex-1 truncate text-xs text-[var(--on-surface-variant)] sm:w-20 sm:flex-none">
                {row.unitHint}
              </span>
              {canManage && (
                <button
                  onClick={() =>
                    setRows((prev) => prev.filter((_, i) => i !== index))
                  }
                  aria-label={`Quitar ${row.name}`}
                  className="shrink-0 rounded-lg p-1.5 text-[var(--error)] hover:bg-[var(--error-container)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
            <CheaperSupplierNotice cheaper={cheaperByProduct.get(row.productId)} />
          </li>
        ))}
        {rows.length === 0 && (
          <li className="rounded-xl border border-dashed border-[var(--outline-variant)] p-4 text-center text-sm text-[var(--on-surface-variant)]">
            Añade artículos con el buscador.
          </li>
        )}
      </ul>

      {(canManage || additionalItems.trim()) && (
        <div className="space-y-2">
          <label
            htmlFor="list-additional-items"
            className="block text-sm font-medium text-[var(--on-surface)]"
          >
            Artículos nuevos
          </label>
          <textarea
            id="list-additional-items"
            value={additionalItems}
            onChange={(e) => setAdditionalItems(e.target.value)}
            readOnly={!canManage}
            rows={3}
            placeholder="Un artículo por línea. Son artículos que aún no le has comprado a este proveedor (no están en su catálogo). Al generar el pedido se añaden al final del listado, en la misma lista que los demás..."
            className="w-full resize-y rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-sm text-[var(--on-surface)] outline-none focus:border-[var(--primary)] read-only:bg-[var(--surface-container-low)]"
          />
        </div>
      )}

      {(canManage || notes.trim()) && (
        <div className="space-y-2">
          <label htmlFor="list-notes" className="block text-sm font-medium text-[var(--on-surface)]">
            Notas
          </label>
          <textarea
            id="list-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            readOnly={!canManage}
            rows={3}
            placeholder="Instrucciones o recordatorios para el proveedor que no sean artículos (se envían bajo «Notas:», tras el listado)..."
            className="w-full resize-y rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-sm text-[var(--on-surface)] outline-none focus:border-[var(--primary)] read-only:bg-[var(--surface-container-low)]"
          />
        </div>
      )}

      {canManage && (
        <ProductSearchInput
          // Sin supplierId a propósito: el checklist puede incluir artículos que
          // no se compran habitualmente a este proveedor (compra puntual). El
          // precio en el pedido generado queda a null si no hay oferta de este
          // proveedor para ese artículo (ver purchase-order.service buildLines).
          excludeIds={rows.map((r) => r.productId)}
          placeholder="Escribe el nombre del artículo y pulsa + para añadirlo..."
          showAddButton
          onSelect={(product) =>
            setRows((prev) =>
              sortRowsByName([
                ...prev,
                {
                  productId: product.id,
                  name: product.name,
                  unitHint: product.purchaseFormat || product.referenceUnit || '',
                  quantity: null,
                  checked: true,
                },
              ]),
            )
          }
        />
      )}

      {canManage && (
        <footer className="flex flex-wrap items-center gap-3 border-t border-[var(--outline-variant)] pt-4">
          <button
            onClick={handleSave}
            disabled={updateMut.isPending}
            className="rounded-xl border border-[var(--outline-variant)] px-4 py-2 text-sm font-medium text-[var(--on-surface)] hover:bg-[var(--surface-container-low)] disabled:opacity-50"
          >
            Guardar checklist
          </button>
          <button
            onClick={handleSyncCatalog}
            disabled={isSyncing}
            title="Añade al checklist los artículos que el proveedor haya incorporado desde que se creó la lista"
            className="flex items-center gap-2 rounded-xl border border-[var(--outline-variant)] px-4 py-2 text-sm font-medium text-[var(--on-surface)] hover:bg-[var(--surface-container-low)] disabled:opacity-50"
          >
            {isSyncing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Sincronizar con catálogo
          </button>
          <button
            onClick={() => generate(true)}
            disabled={generateMut.isPending}
            className="flex items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
          >
            {generateMut.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Generar pedido (selección)
          </button>
          <button
            onClick={() => generate(false)}
            // Usa los artículos guardados en la lista: sin ninguno, el pedido
            // saldría vacío.
            disabled={generateMut.isPending || list.items.length === 0}
            title={
              list.items.length === 0
                ? 'La lista no tiene artículos guardados'
                : 'Toda la lista con cantidades sugeridas según stock mín/máx'
            }
            className="flex items-center gap-2 rounded-xl border border-[var(--outline-variant)] px-4 py-2 text-sm font-medium text-[var(--on-surface)] hover:bg-[var(--surface-container-low)] disabled:opacity-50"
          >
            <Wand2 className="h-4 w-4" />
            Con cantidades sugeridas
          </button>
        </footer>
      )}
    </section>
  );
}
