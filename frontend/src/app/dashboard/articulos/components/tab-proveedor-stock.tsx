'use client';

import { useState } from 'react';
import { Plus, Star, Trash2, Pencil } from 'lucide-react';
import {
  useProductSupplierOffers,
  useCreateSupplierOffer,
  useDeleteSupplierOffer,
  useSetPreferredSupplierOffer,
  useUpdateSupplierOffer,
  type ProductSupplierOffer,
} from '@/hooks/use-products';
import { useConfirm } from '@/contexts/confirm.context';
import { useNotification } from '@/components/notification-system';
import { formatEuro, formatUnitPrice } from '@/lib/utils';
import { UnitSelector } from '@/components/shared/unit-selector';
import SupplierCombobox from './supplier-combobox';
import StockByWarehouseTable from './stock-by-warehouse-table';
import { useProductWarehouseOptions, type ProductStock } from '@/hooks/use-products';
import type { StockLevelDraft } from '@/lib/product-stock';
import SupplierQuickCreateDialog from '@/components/shared/supplier-quick-create-dialog';
import { AgreedPriceCell } from './agreed-price-cell';
import {
  offerEditPayload,
  offerFormatPrice,
  startOfferEdit,
  type OfferFormatState,
  type SupplierOfferEdit,
} from './supplier-offer-edit';
import { normalizeUnitSymbol, referenceUnitLabel } from '@/lib/unit-symbols';
import { PriceBasisSelector } from './price-basis-selector';
import { SupplierOffersFichaDialog } from '@/app/dashboard/proveedores/components/supplier-offers-ficha-dialog';

const emptyOfferFormat = (referenceUnit = ''): OfferFormatState => ({
  purchasePrice: '',
  priceBasis: 'format',
  purchaseFormat: '',
  referenceUnit,
  unitsPerFormat: '1',
  referenceUnitSize: '1',
});

/** Campos de formato/cantidad-por-unidad + precio, compartidos por alta y edición de oferta. */
function OfferFormatFields({
  value,
  onChange,
}: {
  value: OfferFormatState;
  onChange: (data: OfferFormatState) => void;
}) {
  const update = (field: keyof OfferFormatState, v: string) => onChange({ ...value, [field]: v });
  const unitsPerFormat = parseInt(value.unitsPerFormat) || 1;
  const referenceUnitSize = parseFloat(value.referenceUnitSize) || 1;
  const price = offerFormatPrice(value) || 0;
  const totalUnitSize = unitsPerFormat * referenceUnitSize;
  const symbol = normalizeUnitSymbol(value.referenceUnit);
  const unitNoun = symbol === 'kg' ? 'kilo' : symbol === 'L' ? 'litro' : 'unidad';
  const refPrice = totalUnitSize > 0 ? price / totalUnitSize : 0;

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <input
          type="text"
          value={value.purchaseFormat}
          onChange={(e) => update('purchaseFormat', e.target.value)}
          placeholder="Formato (ej: Caja 6x2L)"
          className="w-full px-2 py-1.5 border border-line rounded-md text-sm focus:outline-none focus:ring-ring focus:border-ring"
        />
        <UnitSelector
          value={value.referenceUnit}
          onChange={(symbol) => update('referenceUnit', symbol)}
          placeholder="Unidad ref."
        />
      </div>
      <div className="grid grid-cols-3 items-end gap-2">
        <div>
          <label className="block text-xs font-medium text-text-muted mb-0.5">Unidades por formato</label>
          <input
            type="number"
            step="1"
            min="1"
            value={value.unitsPerFormat}
            onChange={(e) => update('unitsPerFormat', e.target.value)}
            placeholder="Ej: 6"
            title="Unidades por formato (ej: 6 botellas por caja)"
            className="w-full px-2 py-1.5 border border-line rounded-md text-sm focus:outline-none focus:ring-ring focus:border-ring"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-text-muted mb-0.5">{symbol === 'kg' ? 'Kilos por unidad' : symbol === 'L' ? 'Litros por unidad' : 'Cantidad por unidad'}</label>
          <input
            type="number"
            step="any"
            min="0.001"
            value={value.referenceUnitSize}
            onChange={(e) => update('referenceUnitSize', e.target.value)}
            placeholder="Ej: 2"
            title="Cantidad por unidad (ej: 2 litros por botella)"
            className="w-full px-2 py-1.5 border border-line rounded-md text-sm focus:outline-none focus:ring-ring focus:border-ring"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-text-muted mb-0.5">Precio €</label>
          <input
            type="number"
            step="any"
            min="0"
            value={value.purchasePrice}
            onChange={(e) => update('purchasePrice', e.target.value)}
            placeholder="Ej: 12.50"
            className="w-full px-2 py-1.5 border border-line rounded-md text-sm focus:outline-none focus:ring-ring focus:border-ring"
          />
        </div>
      </div>
      <PriceBasisSelector
        basis={value.priceBasis}
        onChange={(basis) => update('priceBasis', basis)}
        unitsPerFormat={unitsPerFormat}
        referenceUnitSize={referenceUnitSize}
        unitNoun={unitNoun}
        unitSymbol={symbol || 'und'}
        formatNoun={value.purchaseFormat.trim() || 'Formato entero'}
      />
      {price > 0 && totalUnitSize > 0 && (
        <p className="text-xs text-primary">
          ≈ {formatUnitPrice(refPrice)}/{value.referenceUnit || 'ud'}
          {totalUnitSize !== 1 ? ` (total ${totalUnitSize.toLocaleString('es-ES', { maximumFractionDigits: 3 })} ${value.referenceUnit || 'ud'} por formato)` : ''}
        </p>
      )}
    </div>
  );
}

interface SupplierOption {
  id: string;
  name: string;
}

/** Form fields managed by TabProveedorStock. */
export interface ProveedorStockFormData {
  supplierId: string;
  /** Mínimo/máximo del almacén predeterminado. */
  minimumStock: string;
  maximumStock: string;
  /** Mínimo/máximo del resto de almacenes, por id de almacén. */
  stockLevels: Record<string, StockLevelDraft>;
  tracksInventory: boolean;
  /** «Puede guardarse limpio» (se marca en Mermas): enseña el stock limpio. */
  storedClean?: boolean;
}

interface TabProveedorStockProps {
  /** Presente solo en edición: habilita la gestión de varias ofertas de proveedor. */
  productId?: string;
  suppliers: SupplierOption[];
  formData: ProveedorStockFormData;
  setFormData: (data: ProveedorStockFormData) => void;
  currentStock?: number;
  /** Stock del artículo por almacén (solo en edición). */
  stocks?: ProductStock[];
  onSupplierCreated?: (supplier: SupplierOption) => void;
  /** Precio Compra ya introducido en "Formato y Precio", para sugerirlo como precio de la primera oferta. */
  basePurchasePrice?: string;
  /** Unidad de referencia del artículo (pestaña "Formato y Precio"), por defecto para nuevas ofertas. */
  baseReferenceUnit?: string;
  /** Oferta abierta con el lápiz. Vive en el modal: no se pierde al cambiar de pestaña y el Guardar general la incluye. */
  offerEdit: SupplierOfferEdit | null;
  onOfferEditChange: (edit: SupplierOfferEdit | null) => void;
  /** El proveedor preferente ha cambiado de precio o formato: la ficha pasa a tener los suyos. */
  onPreferredSaved: (offer: ProductSupplierOffer) => void;
}

export default function TabProveedorStock({
  productId,
  suppliers,
  formData,
  setFormData,
  currentStock,
  stocks,
  onSupplierCreated,
  basePurchasePrice,
  baseReferenceUnit,
  offerEdit,
  onOfferEditChange,
  onPreferredSaved,
}: TabProveedorStockProps) {
  const update = (field: string, value: string) => setFormData({ ...formData, [field]: value });
  const [showCreateSupplier, setShowCreateSupplier] = useState(false);
  const { data: warehouseOptions = [] } = useProductWarehouseOptions();
  // Con varios almacenes (y el artículo ya creado) el stock se ve y se
  // limita por almacén; con uno solo, como siempre.
  const byWarehouse = !!productId && warehouseOptions.length > 1;

  const minStock = parseFloat(formData.minimumStock) || 0;
  const maxStock = parseFloat(formData.maximumStock) || 0;
  const isAtMin = currentStock !== undefined && currentStock <= minStock && minStock > 0;
  const isAboveMax = currentStock !== undefined && maxStock > 0 && currentStock >= maxStock;

  return (
    <div className="space-y-4">
      {productId ? (
        <SupplierOffersSection
          productId={productId}
          suppliers={suppliers}
          onSupplierCreated={onSupplierCreated}
          basePurchasePrice={basePurchasePrice}
          baseReferenceUnit={baseReferenceUnit}
          offerEdit={offerEdit}
          onOfferEditChange={onOfferEditChange}
          onPreferredSaved={onPreferredSaved}
        />
      ) : (
        // Alta de artículo: todavía no existe un producto al que asociar
        // varias ofertas, así que se asigna un único proveedor inicial. Tras
        // crear el artículo, esta pestaña pasa a mostrar la lista de ofertas.
        <div>
          <label className="block text-sm font-medium text-text-default mb-1">Proveedor</label>
          <div className="flex gap-2">
            <div className="flex-1">
              <SupplierCombobox
                suppliers={suppliers}
                value={formData.supplierId}
                onValueChange={(v) => update('supplierId', v)}
                placeholder="Seleccionar proveedor..."
              />
            </div>
            <button
              type="button"
              onClick={() => setShowCreateSupplier(true)}
              className="shrink-0 h-[38px] w-[38px] inline-flex items-center justify-center rounded-md border border-line bg-surface-raised text-text-soft hover:bg-secondary-container/60 hover:text-primary hover:border-primary/60 transition-colors"
              title="Añadir nuevo proveedor"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
          <p className="text-xs text-text-muted mt-1">
            Podrás añadir más proveedores para este artículo después de crearlo.
          </p>
        </div>
      )}

      {/* Producto sin stock: cargos de servicio (portes, logística...) que no
          son inventario físico. Al confirmar un albarán no genera lote,
          movimiento ni registro de stock para este artículo. */}
      <div className="flex items-center gap-3 p-3 bg-surface-sunken rounded-lg">
        <input
          type="checkbox"
          id="tracksInventory"
          checked={!formData.tracksInventory}
          onChange={(e) => setFormData({ ...formData, tracksInventory: !e.target.checked })}
          className="h-4 w-4 text-primary border-line rounded focus:ring-ring"
        />
        <label htmlFor="tracksInventory" className="text-sm text-text-default">
          No genera stock (servicio)
        </label>
        <span className="text-xs text-text-muted ml-2">Ej: portes, gastos de logística. Al confirmar un albarán no crea lote ni movimiento de stock.</span>
      </div>

      {/* Stock limits */}
      {byWarehouse ? (
        <StockByWarehouseTable
          warehouses={warehouseOptions}
          stocks={stocks}
          formData={formData}
          setFormData={setFormData}
          disabled={!formData.tracksInventory}
          storedClean={formData.storedClean}
        />
      ) : (
      <div className={`grid grid-cols-2 gap-4 ${!formData.tracksInventory ? 'opacity-50 pointer-events-none' : ''}`}>
        <div>
          <label className="block text-sm font-medium text-text-default mb-1">Stock mínimo</label>
          <input
            type="number"
            step="any"
            min="0"
            value={formData.minimumStock}
            onChange={(e) => update('minimumStock', e.target.value)}
            className={`w-full px-3 py-2 border rounded-md focus:outline-none focus:ring-ring focus:border-ring ${isAtMin ? 'border-error bg-error/10' : 'border-line'}`}
          />
          {isAtMin && <p className="text-xs text-error mt-1">Stock en mínimo</p>}
        </div>
        <div>
          <label className="block text-sm font-medium text-text-default mb-1">Stock máximo</label>
          <input
            type="number"
            step="any"
            min="0"
            value={formData.maximumStock}
            onChange={(e) => update('maximumStock', e.target.value)}
            className={`w-full px-3 py-2 border rounded-md focus:outline-none focus:ring-ring focus:border-ring ${isAboveMax ? 'border-error bg-error/10' : 'border-line'}`}
          />
          {isAboveMax && <p className="text-xs text-error mt-1">Stock por encima del máximo</p>}
        </div>
      </div>
      )}

      {/* Quick create supplier dialog (alta inicial, sin productId aún) */}
      {!productId && (
        <SupplierQuickCreateDialog
          isOpen={showCreateSupplier}
          onClose={() => setShowCreateSupplier(false)}
          onCreated={(supplier) => {
            onSupplierCreated?.(supplier);
            update('supplierId', supplier.id);
            setShowCreateSupplier(false);
          }}
        />
      )}
    </div>
  );
}

interface SupplierOffersSectionProps {
  productId: string;
  suppliers: SupplierOption[];
  onSupplierCreated?: (supplier: SupplierOption) => void;
  basePurchasePrice?: string;
  baseReferenceUnit?: string;
  offerEdit: SupplierOfferEdit | null;
  onOfferEditChange: (edit: SupplierOfferEdit | null) => void;
  /** El proveedor preferente ha cambiado de precio o formato: la ficha pasa a tener los suyos. */
  onPreferredSaved: (offer: ProductSupplierOffer) => void;
}

/** Lista de ofertas de proveedor de un artículo existente: precio por proveedor + preferente. */
function SupplierOffersSection({ productId, suppliers, onSupplierCreated, basePurchasePrice, baseReferenceUnit, offerEdit, onOfferEditChange, onPreferredSaved }: SupplierOffersSectionProps) {
  const { data: offers, isLoading } = useProductSupplierOffers(productId);
  const createOffer = useCreateSupplierOffer();
  const deleteOffer = useDeleteSupplierOffer();
  const setPreferred = useSetPreferredSupplierOffer();
  const updateOffer = useUpdateSupplierOffer();
  const confirm = useConfirm();
  const addNotification = useNotification();

  // null = sin decisión manual todavía: se auto-abre si la lista está vacía,
  // pero en cuanto el usuario toca Añadir/Cancelar, su elección manda siempre.
  const [showAdd, setShowAdd] = useState<boolean | null>(null);
  const addVisible = showAdd ?? (!isLoading && (offers?.length ?? 0) === 0);
  const [showCreateSupplier, setShowCreateSupplier] = useState(false);
  const [newSupplierId, setNewSupplierId] = useState('');
  const [newOffer, setNewOffer] = useState<OfferFormatState>(() => emptyOfferFormat(baseReferenceUnit));
  // Ficha de proveedor (precios pactados + productos/histórico), abierta desde el nombre del proveedor
  const [fichaSupplier, setFichaSupplier] = useState<{ id: string; name: string } | null>(null);

  const existingSupplierIds = new Set((offers ?? []).map((o) => o.supplierId));
  const availableSuppliers = suppliers.filter((s) => !existingSupplierIds.has(s.id));

  // Primera oferta del artículo: sugiere el Precio Compra ya introducido en
  // "Formato y Precio" en vez de pedirlo de nuevo en blanco. Para proveedores
  // adicionales (ya hay al menos una oferta) no se sugiere nada — puede variar.
  const isFirstOffer = !isLoading && (offers?.length ?? 0) === 0;
  const effectivePrice = newOffer.purchasePrice || (isFirstOffer ? (basePurchasePrice ?? '') : '');

  // Crea la oferta preferente para `supplierId` con el precio/formato actuales.
  // Devuelve false (sin lanzar) si falta proveedor o precio válido, para que
  // el llamador decida si notifica error o queda a la espera de "Añadir".
  const commitOffer = async (supplierId: string): Promise<boolean> => {
    const price = offerFormatPrice({ ...newOffer, purchasePrice: effectivePrice });
    if (!supplierId || isNaN(price) || price < 0) return false;
    try {
      await createOffer.mutateAsync({
        productId,
        supplierId,
        purchasePrice: price,
        purchaseFormat: newOffer.purchaseFormat || undefined,
        referenceUnit: newOffer.referenceUnit || undefined,
        unitsPerFormat: parseInt(newOffer.unitsPerFormat) || undefined,
        referenceUnitSize: parseFloat(newOffer.referenceUnitSize) || undefined,
      });
      return true;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Error al añadir la oferta';
      addNotification({ type: 'error', title: 'Error', message });
      return false;
    }
  };

  const handleAdd = async () => {
    const ok = await commitOffer(newSupplierId);
    if (!ok) {
      addNotification({ type: 'error', title: 'Error', message: 'Selecciona un proveedor e indica un precio válido' });
      return;
    }
    setNewSupplierId('');
    setNewOffer(emptyOfferFormat(baseReferenceUnit));
    setShowAdd(false);
  };

  const handleSaveOfferEdit = async (edit: SupplierOfferEdit) => {
    const payload = offerEditPayload(edit);
    if (!payload) {
      addNotification({ type: 'error', title: 'Error', message: 'Precio inválido' });
      return;
    }
    try {
      const saved = await updateOffer.mutateAsync({ productId, ...payload });
      if (saved.isPreferred) onPreferredSaved(saved);
      onOfferEditChange(null);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Error al actualizar la oferta';
      addNotification({ type: 'error', title: 'Error', message });
    }
  };

  const handleDelete = async (offerId: string) => {
    const ok = await confirm({
      title: 'Eliminar oferta de proveedor',
      description: 'Esta acción no se puede deshacer.',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await deleteOffer.mutateAsync({ productId, offerId });
      if (offerEdit?.offerId === offerId) onOfferEditChange(null);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Error al eliminar la oferta';
      addNotification({ type: 'error', title: 'Error', message });
    }
  };

  const handleSetPreferred = async (offerId: string) => {
    try {
      onPreferredSaved(await setPreferred.mutateAsync({ productId, offerId }));
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Error al marcar como preferente';
      addNotification({ type: 'error', title: 'Error', message });
    }
  };

  const handleSaveAgreed = async (offer: ProductSupplierOffer, agreedPrice: number | null) => {
    try {
      await updateOffer.mutateAsync({
        productId,
        offerId: offer.id,
        purchasePrice: offer.purchasePrice,
        agreedPrice,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Error al guardar el precio pactado';
      addNotification({ type: 'error', title: 'Error', message });
    }
  };

  return (
    <div>
      <label className="block text-sm font-medium text-text-default mb-1">Proveedores</label>
      <div className="space-y-2">
        {isLoading && <p className="text-sm text-text-muted">Cargando ofertas…</p>}
        {!isLoading && (offers?.length ?? 0) === 0 && (
          <p className="text-sm text-text-muted">Este artículo no tiene proveedores asignados todavía.</p>
        )}
        {offers?.map((offer) => (
          <div
            key={offer.id}
            className="rounded-md border border-line px-3 py-2"
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleSetPreferred(offer.id)}
                disabled={offer.isPreferred || setPreferred.isPending}
                title={offer.isPreferred ? 'Proveedor preferente' : 'Marcar como preferente'}
                className={`shrink-0 ${offer.isPreferred ? 'text-warning' : 'text-text-muted hover:text-warning'}`}
              >
                <Star className="h-4 w-4" fill={offer.isPreferred ? 'currentColor' : 'none'} />
              </button>
              <button
                type="button"
                onClick={() => offer.supplier && setFichaSupplier({ id: offer.supplierId, name: offer.supplier.name })}
                className="flex-1 truncate text-left text-sm text-text-strong hover:text-primary hover:underline"
                title="Ver ficha del proveedor"
              >
                {offer.supplier?.name ?? 'Proveedor'}
              </button>
              <span className="text-sm text-text-soft">{formatEuro(offer.purchasePrice)}</span>
              <button
                type="button"
                onClick={() => onOfferEditChange(offerEdit?.offerId === offer.id ? null : startOfferEdit(offer, baseReferenceUnit))}
                className="shrink-0 text-text-muted hover:text-primary"
                title="Editar formato/precio"
              >
                <Pencil className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => handleDelete(offer.id)}
                disabled={deleteOffer.isPending}
                className="shrink-0 text-text-muted hover:text-error"
                title="Eliminar oferta"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>

            {/* Formato/cantidad por unidad: propio de CADA oferta — no lo
                sincroniza "Formato y Precio" (eso es solo del preferente).
                Sin esto no había forma de comparar €/ref.unit entre
                proveedores con distinto formato (ej. caja 6x2L vs botella 2L). */}
            {offerEdit?.offerId === offer.id ? (
              <div className="mt-2 pl-6 space-y-2">
                <OfferFormatFields
                  value={offerEdit.values}
                  onChange={(values) => onOfferEditChange({ ...offerEdit, values })}
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleSaveOfferEdit(offerEdit)}
                    disabled={updateOffer.isPending}
                    className="px-2 py-1 text-xs bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
                  >
                    Guardar
                  </button>
                  <button
                    type="button"
                    onClick={() => onOfferEditChange(null)}
                    className="px-2 py-1 text-xs text-text-soft hover:text-text-strong"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            ) : offer.unitsPerFormat * offer.referenceUnitSize !== 1 ? (
              <p className="mt-1 pl-6 text-xs text-text-muted">
                {offer.purchaseFormat || `${offer.unitsPerFormat}×${offer.referenceUnitSize}${offer.referenceUnit}`}
                {' · '}≈ {formatUnitPrice(offer.purchasePrice / (offer.unitsPerFormat * offer.referenceUnitSize))}/{offer.referenceUnit}
              </p>
            ) : null}

            {/* Precio pactado (control de desviaciones, módulo Compras) */}
            <AgreedPriceCell
              agreedPrice={offer.agreedPrice}
              currentPrice={offer.purchasePrice / (offer.unitsPerFormat * offer.referenceUnitSize || 1)}
              unit={referenceUnitLabel(offer.referenceUnit)}
              isSaving={updateOffer.isPending}
              onSave={(value) => handleSaveAgreed(offer, value)}
            />
          </div>
        ))}

        {addVisible ? (
          <div className="space-y-2 rounded-md border border-dashed border-line p-2">
            <div className="flex gap-2">
              <div className="flex-1">
                <SupplierCombobox
                  suppliers={availableSuppliers}
                  value={newSupplierId}
                  onValueChange={setNewSupplierId}
                  placeholder="Proveedor..."
                />
              </div>
              <button
                type="button"
                onClick={() => setShowCreateSupplier(true)}
                className="shrink-0 h-[38px] w-[38px] inline-flex items-center justify-center rounded-md border border-line bg-surface-raised text-text-soft hover:bg-secondary-container/60 hover:text-primary hover:border-primary/60 transition-colors"
                title="Añadir nuevo proveedor"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <OfferFormatFields
              value={{ ...newOffer, purchasePrice: effectivePrice }}
              onChange={setNewOffer}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleAdd}
                disabled={createOffer.isPending}
                className="px-3 py-2 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50"
              >
                Añadir
              </button>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="px-3 py-2 text-sm text-text-soft hover:text-text-strong"
              >
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="inline-flex items-center gap-1 text-sm text-primary hover:text-primary"
            >
              <Plus className="h-4 w-4" /> Añadir proveedor
            </button>
            <button
              type="button"
              onClick={() => setShowCreateSupplier(true)}
              className="text-sm text-text-muted hover:text-text-default"
            >
              Crear proveedor nuevo
            </button>
          </div>
        )}
      </div>

      <SupplierQuickCreateDialog
        isOpen={showCreateSupplier}
        onClose={() => setShowCreateSupplier(false)}
        onCreated={async (supplier) => {
          onSupplierCreated?.(supplier);
          setShowCreateSupplier(false);
          // Crea la oferta preferente de inmediato (mismo precio/formato del
          // formulario) para que el proveedor nuevo quede vinculado al
          // artículo y aparezca en listado y ficha. Sin esto, "Proveedor
          // creado" engañaba: la entidad existía pero sin oferta que la
          // enlazara, y el usuario creía que ya estaba asignada. Si no hay
          // precio disponible, cae al flujo manual: deja el proveedor
          // seleccionado para que el usuario introduzca precio y pulse Añadir.
          const linked = await commitOffer(supplier.id);
          if (linked) {
            setShowAdd(false);
            setNewOffer(emptyOfferFormat(baseReferenceUnit));
          } else {
            setNewSupplierId(supplier.id);
            setShowAdd(true);
          }
        }}
      />

      {fichaSupplier && (
        <SupplierOffersFichaDialog
          supplierId={fichaSupplier.id}
          supplierName={fichaSupplier.name}
          onClose={() => setFichaSupplier(null)}
        />
      )}
    </div>
  );
}
