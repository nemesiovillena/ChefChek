'use client';

import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { UnitSelector } from '@/components/shared/unit-selector';
import { formatEuro, formatUnitPrice } from '@/lib/utils';
import { toFormatPrice, type PriceBasis } from '@/lib/price-basis';
import { PriceBasisSelector } from './price-basis-selector';
import { normalizeUnitSymbol } from '@/lib/unit-symbols';
import { Category, CategoryTreeNode, mergeAddedCategories } from '@/hooks/use-categories';
import CategoryCombobox from '@/components/shared/category-combobox';
import CategoryQuickCreateDialog from '@/components/shared/category-quick-create-dialog';

/** Form fields managed by PesoPrecioFields. */
export interface PesoPrecioFormData {
  purchaseFormat: string;
  referenceUnit: string;
  unitsPerFormat: string;
  referenceUnitSize: string;
  purchasePrice: string;
  discountPercentage: string;
  iva: string;
  brand: string;
  categoryId: string;
}

interface PesoPrecioFieldsProps {
  formData: PesoPrecioFormData;
  setFormData: (data: PesoPrecioFormData) => void;
  tree: CategoryTreeNode[];
  /**
   * A qué corresponde el precio escrito (ver PriceBasis). Sin indicar, al
   * formato entero.
   */
  priceBasis?: PriceBasis;
  onPriceBasisChange?: (basis: PriceBasis) => void;
}

// Dynamic labels based on reference unit
const UNIT_LABELS: Record<string, { size: string; sizePlaceholder: string; total: string }> = {
  kg: { size: 'Kilos por unidad', sizePlaceholder: 'Ej: 25', total: 'kg' },
  L:  { size: 'Litros por unidad', sizePlaceholder: 'Ej: 1.5', total: 'L' },
  und: { size: 'Cantidad por unidad', sizePlaceholder: '1', total: 'und' },
};


export default function PesoPrecioFields({ formData, setFormData, tree, priceBasis, onPriceBasisChange }: PesoPrecioFieldsProps) {
  const update = (field: string, value: string) => {
    const updates: Record<string, string> = { [field]: value };

    // Al pasar a unidades el campo «Cantidad por unidad» se oculta: se pone a 1
    // para que no quede escondido el tamaño anterior (0,75 de litros → precio
    // por botella dividido entre 0,75). El selector envía el símbolo guardado
    // en la BD («unidad»), no «und»: por eso se normaliza.
    if (field === 'referenceUnit' && normalizeUnitSymbol(value) === 'und') {
      updates.referenceUnitSize = '1';
    }
    setFormData({ ...formData, ...updates });
  };

  const [showCreateCategory, setShowCreateCategory] = useState(false);
  // Categorías creadas en línea: se fusionan al árbol para mostrarlas al instante.
  const [addedCategories, setAddedCategories] = useState<Category[]>([]);
  const effectiveTree = useMemo(() => mergeAddedCategories(tree, addedCategories), [tree, addedCategories]);

  // Live reference price preview. El modelo de datos guarda purchasePrice
  // POR FORMATO (€/caja) y deriva referencePrice = purchasePrice / unitSize;
  // cuando el precio introducido ya es por unidad de referencia (base
  // 'unit'), el precio de referencia es el propio precio.
  const price = parseFloat(formData.purchasePrice) || 0;
  const unitsPerFormat = parseInt(formData.unitsPerFormat) || 1;
  const referenceUnitSize = parseFloat(formData.referenceUnitSize) || 1;
  const calculatedUnitSize = unitsPerFormat * referenceUnitSize;
  const basis = priceBasis ?? 'format';
  const formatPrice = toFormatPrice(price, basis, unitsPerFormat, referenceUnitSize);
  const refPrice = basis === 'unit' ? price : formatPrice / calculatedUnitSize;

  const unitLabelKey = normalizeUnitSymbol(formData.referenceUnit);
  const unitLabels = (unitLabelKey && UNIT_LABELS[unitLabelKey]) || {
    size: 'Cantidad por unidad',
    sizePlaceholder: 'Ej: 1',
    total: formData.referenceUnit || 'unidad',
  };
  const isUnd = unitLabelKey === 'und';
  // En unidades el tamaño debe ser 1. Si un artículo guardado trae otro valor,
  // se enseña el campo para que se vea y se pueda corregir en vez de esconderlo.
  const showSizeField = !isUnd || Math.abs(referenceUnitSize - 1) > 0.0005;

  // Etiquetas del selector de base: "por unidad/kilo/litro" vs "por Caja".
  const unitNoun =
    (unitLabelKey === 'und' && 'unidad') ||
    (unitLabelKey === 'kg' && 'kilo') ||
    (unitLabelKey === 'L' && 'litro') ||
    formData.referenceUnit ||
    'unidad';
  const formatNoun = formData.purchaseFormat.trim() || 'formato';

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className="block text-sm font-medium text-text-default mb-1">Formato de compra</label>
          <input
            type="text"
            value={formData.purchaseFormat}
            onChange={(e) => update('purchaseFormat', e.target.value)}
            placeholder="Ej: Caja 6 botellas, Saco 25kg"
            className="w-full px-3 py-2 border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-text-default mb-1">Unidad de referencia</label>
          <UnitSelector
            value={formData.referenceUnit}
            onChange={(symbol) => update('referenceUnit', symbol)}
            className="w-full"
            placeholder="Seleccionar unidad"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-text-default mb-1">Unidades por formato</label>
          <input
            type="number"
            step="1"
            min="1"
            value={formData.unitsPerFormat}
            onChange={(e) => update('unitsPerFormat', e.target.value)}
            placeholder="Ej: 6 (botellas por caja)"
            className="w-full px-3 py-2 border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        {/* Cantidad por unidad: oculta en unidades salvo que no valga 1 */}
        {showSizeField && (
          <div>
            <label className="block text-sm font-medium text-text-default mb-1">{unitLabels.size}</label>
            <input
              type="number"
              step="any"
              min="0.001"
              value={formData.referenceUnitSize}
              onChange={(e) => update('referenceUnitSize', e.target.value)}
              placeholder={unitLabels.sizePlaceholder}
              aria-describedby={isUnd ? 'cantidad-por-unidad-aviso' : undefined}
              className="w-full px-3 py-2 border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring"
            />
            {isUnd && (
              <p id="cantidad-por-unidad-aviso" className="mt-1 text-xs text-warning">
                Al contar por unidades debería ser 1.
              </p>
            )}
          </div>
        )}
        <div>
          <label className="block text-sm font-medium text-text-default mb-1">Precio Compra (&euro;)</label>
          <input
            type="number"
            step="any"
            min="0"
            value={formData.purchasePrice}
            onChange={(e) => update('purchasePrice', e.target.value)}
            className="w-full px-3 py-2 border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring"
          />
          {/* Base del precio: solo cuando el llamador la gestiona (línea de
              albarán y modal de Artículos). El llamador convierte a precio por
              formato al guardar. */}
          {/* Bloque (flex, no inline-flex): dentro de la tabla de líneas del
              albarán la celda lleva whitespace-nowrap y un selector en línea se
              quedaba a la derecha del input, tapado por el campo siguiente. */}
          {onPriceBasisChange && (
            <div className="mt-1.5">
              <PriceBasisSelector
                basis={basis}
                onChange={onPriceBasisChange}
                unitsPerFormat={unitsPerFormat}
                referenceUnitSize={referenceUnitSize}
                unitNoun={unitNoun}
                unitSymbol={unitLabels.total}
                formatNoun={formatNoun}
              />
            </div>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-text-default mb-1">% Descuento <span className="text-text-muted">(opcional)</span></label>
          <input
            type="number"
            step="any"
            min="0"
            max="100"
            value={formData.discountPercentage}
            onChange={(e) => update('discountPercentage', e.target.value)}
            placeholder="Ej: 10"
            title="Descuento informativo del proveedor sobre este artículo. No recalcula el Precio Compra."
            className="w-full px-3 py-2 border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-text-default mb-1">% IVA</label>
          <input
            type="number"
            step="any"
            min="0"
            max="100"
            value={formData.iva}
            onChange={(e) => update('iva', e.target.value)}
            className="w-full px-3 py-2 border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring"
          />
        </div>
      </div>

      {/* Reference price preview */}
      {price > 0 && (
        <div className="bg-secondary-container/50 border border-primary/30 rounded-lg px-4 py-2 flex items-center justify-between">
          <span className="text-sm text-primary">
            Precio de referencia: <strong>{formatUnitPrice(refPrice)}/{formData.referenceUnit || 'kilo'}</strong>
          </span>
          {calculatedUnitSize !== 1 && (
            <span className="text-xs text-primary">
              Total: {calculatedUnitSize.toLocaleString('es-ES', { maximumFractionDigits: 3 })} {unitLabels.total} por formato
              {basis !== 'format' && onPriceBasisChange
                ? ` (= ${formatEuro(formatPrice)}/${formatNoun})`
                : ''}
            </span>
          )}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="block text-sm font-medium text-text-default mb-1">Categoría</label>
          <div className="flex gap-2">
            <div className="flex-1">
              <CategoryCombobox
                tree={effectiveTree}
                value={formData.categoryId}
                onValueChange={(v) => update('categoryId', v)}
                placeholder="Seleccionar categoría"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowCreateCategory(true)}
              className="shrink-0 h-[38px] w-[38px] inline-flex items-center justify-center rounded-md border border-line bg-surface-raised text-text-soft hover:bg-secondary-container/60 hover:text-primary hover:border-primary/60 transition-colors"
              title="Añadir nueva categoría"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-text-default mb-1">Marca <span className="text-text-muted">(opcional)</span></label>
          <input
            type="text"
            value={formData.brand}
            onChange={(e) => update('brand', e.target.value)}
            placeholder="Marca del artículo"
            className="w-full px-3 py-2 border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring"
          />
        </div>
      </div>

      {/* Quick create category dialog — crea y autoselecciona al instante */}
      <CategoryQuickCreateDialog
        isOpen={showCreateCategory}
        onClose={() => setShowCreateCategory(false)}
        tree={tree}
        onCreated={(category) => {
          setAddedCategories((prev) => (prev.some((c) => c.id === category.id) ? prev : [...prev, category]));
          update('categoryId', category.id);
          setShowCreateCategory(false);
        }}
      />
    </div>
  );
}
