'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CircleAlert, Tag, X } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { useSectionAccess } from '@/features/modules/hooks/use-section-access';
import { useModules } from '@/features/modules/hooks/use-modules';
import { useCreateProduct, useUpdateProduct, useUpdateSupplierOffer, useUploadProductImage, useMergeProduct, useDismissDuplicate, Product, CreateProductData } from '@/hooks/use-products';
import { useProductNameCheck } from '@/hooks/use-product-name-check';
import { useConfirm } from '@/contexts/confirm.context';
import { CategoryTreeNode } from '@/hooks/use-categories';
import PesoPrecioFields from './peso-precio-fields';
import ImagePicker from '@/components/image-picker';
import ConservationFieldset from '@/components/conservation-fieldset';
import TabAlergenos from './tab-alergenos';
import {
  changedStockLevels,
  defaultWarehouseStock,
  otherWarehouseLevels,
  type StockLevelDraft,
} from '@/lib/product-stock';
import TabProveedorStock from './tab-proveedor-stock';
import { toFormatPrice, type PriceBasis } from '@/lib/price-basis';
import { hasOfferEditChanges, offerEditPayload, type SupplierOfferEdit } from './supplier-offer-edit';
import TabNutricion from './tab-nutricion';
import TabMermas from './tab-mermas';
import { isCleanStock } from '@/lib/stock-state';
import TabCodigos from './tab-codigos';
import { unitCategory } from '@/lib/cuiner-serving-measure-suggestion';
import { ProductPriceHistoryChart } from '@/components/products/product-price-history-chart';
import { ProductPriceHistoryTable } from '@/components/products/product-price-history-table';
import { ProductLotHistoryTable } from '@/components/products/product-lot-history-table';

const TABS: Array<{ id: string; label: string; editOnly?: boolean }> = [
  { id: 'formato-precio', label: 'Formato y Precio' },
  { id: 'proveedor-stock', label: 'Proveedor y Stock' },
  { id: 'historial-precios', label: 'Hist. Precios', editOnly: true },
  { id: 'lotes', label: 'Lotes', editOnly: true },
  { id: 'mermas', label: 'Mermas' },
  { id: 'conservacion', label: 'Conservación' },
  { id: 'alergenos', label: 'Alérgenos' },
  { id: 'nutricion', label: 'Nutrición' },
  { id: 'codigos', label: 'Códigos' },
];

interface SupplierOption {
  id: string;
  name: string;
}

interface ArticuloModalProps {
  isOpen: boolean;
  onClose: () => void;
  article?: Product | null;
  tree: CategoryTreeNode[];
  suppliers?: SupplierOption[];
  initialTab?: string;
}

const emptyFormData = {
  name: '',
  purchaseFormat: '',
  referenceUnit: 'kilo',
  unitsPerFormat: '1',
  referenceUnitSize: '1',
  grossWeight: '',
  netWeight: '',
  avgUnitWeight: '',
  wastePercentage: '',
  purchasePrice: '',
  discountPercentage: '',
  iva: '10',
  qr: '',
  brand: '',
  barcode: '',
  lot: '',
  supplierId: '',
  categoryId: '',
  minimumStock: '',
  maximumStock: '',
  stockLevels: {} as Record<string, StockLevelDraft>,
  tracksInventory: true,
  storedClean: false,
  secondaryShelfLifeDays: '',
  shelfLifeFrozenDays: '',
  storageCondition: '',
  storageTempMin: '',
  storageTempMax: '',
};

const emptyNutrition = {
  energyKj: '', energyKcal: '', fat: '', saturatedFat: '', transFat: '',
  monounsaturatedFat: '', polyunsaturatedFat: '', omega3: '', cholesterol: '',
  carbohydrates: '', sugars: '', protein: '', salt: '',
};

/** Derive initial form values from the article prop (pure derivation, no setState). */
function deriveFormData(article: Product | null | undefined) {
  if (!article) return emptyFormData;
  return {
    name: article.name,
    purchaseFormat: article.purchaseFormat || '',
    referenceUnit: article.referenceUnit || 'kilo',
    unitsPerFormat: String(article.unitsPerFormat || 1),
    referenceUnitSize: String(article.referenceUnitSize || article.unitSize || 1),
    grossWeight: article.grossWeight?.toString() || '',
    netWeight: article.netWeight?.toString() || '',
    avgUnitWeight: article.avgUnitWeight ? String(article.avgUnitWeight).replace('.', ',') : '',
    wastePercentage: article.wastePercentage > 0 ? article.wastePercentage.toString() : '',
    purchasePrice: article.purchasePrice?.toString() || '',
    discountPercentage: article.discountPercentage > 0 ? article.discountPercentage.toString() : '',
    iva: article.iva?.toString() || '10',
    qr: article.qr || '',
    brand: article.brand || '',
    barcode: article.barcode || '',
    lot: article.lot || '',
    supplierId: article.supplierId || '',
    categoryId: article.categoryId || '',
    minimumStock: defaultWarehouseStock(article.stocks)?.minimumStock?.toString() || '',
    maximumStock: defaultWarehouseStock(article.stocks)?.maximumStock?.toString() || '',
    stockLevels: otherWarehouseLevels(article.stocks),
    tracksInventory: article.tracksInventory ?? true,
    storedClean: article.storedClean ?? false,
    secondaryShelfLifeDays: article.secondaryShelfLifeDays?.toString() ?? '',
    shelfLifeFrozenDays: article.shelfLifeFrozenDays?.toString() ?? '',
    storageCondition: article.storageCondition ?? '',
    storageTempMin: article.storageTempMin?.toString() ?? '',
    storageTempMax: article.storageTempMax?.toString() ?? '',
  };
}

/** '' → undefined; número válido → número. Campos de conservación opcionales. */
function numOrUndef(s: string): number | undefined {
  if (s.trim() === '') return undefined;
  const n = parseFloat(s.replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
}

/** Derive initial nutrition values from the article prop (pure derivation, no setState). */
function deriveNutrition(article: Product | null | undefined): typeof emptyNutrition {
  const ni = article?.nutritionalInfo;
  if (!ni) return emptyNutrition;
  return {
    energyKj: ni.energyKj?.toString() || '',
    energyKcal: ni.energyKcal?.toString() || '',
    fat: ni.fat?.toString() || '',
    saturatedFat: ni.saturatedFat?.toString() || '',
    transFat: ni.transFat?.toString() || '',
    monounsaturatedFat: ni.monounsaturatedFat?.toString() || '',
    polyunsaturatedFat: ni.polyunsaturatedFat?.toString() || '',
    omega3: ni.omega3?.toString() || '',
    cholesterol: ni.cholesterol?.toString() || '',
    carbohydrates: ni.carbohydrates?.toString() || '',
    sugars: ni.sugars?.toString() || '',
    protein: ni.protein?.toString() || '',
    salt: ni.salt?.toString() || '',
  };
}

/** Outer component: keeps hooks stable and mounts the form keyed by the edited entity. */
export default function ArticuloModal({ isOpen, onClose, article, tree, suppliers = [], initialTab }: ArticuloModalProps) {
  if (!isOpen) return null;
  // Keyed remount resets all internal state when switching between create/edit targets.
  return (
    <ArticuloModalForm
      key={article?.id ?? 'new'}
      article={article}
      tree={tree}
      suppliers={suppliers}
      onClose={onClose}
      initialTab={initialTab}
    />
  );
}

interface ArticuloModalFormProps {
  article?: Product | null;
  tree: CategoryTreeNode[];
  suppliers: SupplierOption[];
  onClose: () => void;
  initialTab?: string;
}

function ArticuloModalForm({ article, tree, suppliers, onClose, initialTab }: ArticuloModalFormProps) {
  const addNotification = useNotification();
  const confirm = useConfirm();
  const router = useRouter();
  const { canSee } = useSectionAccess();
  const { isEnabled } = useModules();
  const canLabel = isEnabled('etiquetado') && canSee('etiquetado.emit');
  const createMutation = useCreateProduct();
  const updateMutation = useUpdateProduct();
  const updateOfferMutation = useUpdateSupplierOffer();
  const uploadImageMutation = useUploadProductImage();
  const mergeMutation = useMergeProduct();
  const dismissDuplicateMutation = useDismissDuplicate();

  // Lazy-initialize from the article prop; the keyed remount guarantees fresh state per entity.
  const [activeTab, setActiveTab] = useState(
    () => (initialTab && TABS.some((t) => t.id === initialTab) ? initialTab : 'formato-precio'),
  );
  const [formData, setFormData] = useState(() => deriveFormData(article));
  const countedInUnits = unitCategory(formData.referenceUnit) === 'unidad';
  const [offerEdit, setOfferEdit] = useState<SupplierOfferEdit | null>(null);
  // Base del precio tecleado. Al crear se suele saber el €/kilo («el kilo a
  // 5,57»); al editar, el campo trae el precio guardado, que es por formato.
  const [priceBasis, setPriceBasis] = useState<PriceBasis>(() => (article ? 'format' : 'unit'));
  // Se guarda siempre el precio del formato entero.
  const formatPurchasePrice = (() => {
    const entered = parseFloat(formData.purchasePrice);
    if (priceBasis === 'format' || isNaN(entered)) return formData.purchasePrice;
    return String(
      toFormatPrice(
        entered,
        priceBasis,
        parseInt(formData.unitsPerFormat) || 1,
        parseFloat(formData.referenceUnitSize) || 1,
      ),
    );
  })();
  // Aviso advisory de duplicados por nombre (no bloquea). Al editar excluye el propio id.
  const { matches: rawDuplicateMatches } = useProductNameCheck(formData.name, article?.id);
  // Descartes locales inmediatos: el backend ya no volverá a devolver estos
  // ids (persistido vía dismissDuplicateMutation), pero el hook de arriba no
  // refetchea solo al pulsar la X, así que se filtran aquí también.
  const [dismissedMatchIds, setDismissedMatchIds] = useState<Set<string>>(new Set());
  const duplicateNameMatches = rawDuplicateMatches.filter((m) => !dismissedMatchIds.has(m.id));

  const handleDismissDuplicate = (matchId: string) => {
    setDismissedMatchIds((prev) => new Set(prev).add(matchId));
    if (article?.id) {
      dismissDuplicateMutation.mutate({ productId: article.id, dismissedProductId: matchId });
    }
  };
  const [allergens, setAllergens] = useState<number[]>(() => article?.allergens ?? []);
  const [hideAllergens, setHideAllergens] = useState(() => article?.hideAllergens ?? false);
  const [imageUrl, setImageUrl] = useState(() => article?.imageUrl ?? '');
  const [nutritionalData, setNutritionalData] = useState(() => deriveNutrition(article));

  // Proveedores creados desde el diálogo rápido: se añaden localmente para que
  // el combobox pueda mostrarlos seleccionados sin esperar al refetch de la query.
  const [addedSuppliers, setAddedSuppliers] = useState<SupplierOption[]>([]);
  const suppliersList = useMemo(
    () => [...suppliers, ...addedSuppliers.filter((a) => !suppliers.some((s) => s.id === a.id))],
    [suppliers, addedSuppliers],
  );

  const handleImageUpload = async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    try {
      const result = await uploadImageMutation.mutateAsync(form);
      setImageUrl(result.url);
    } catch {
      addNotification({ type: 'error', title: 'Error', message: 'Error al subir imagen' });
    }
  };

  const handleSubmit = async () => {
    if (!formData.name.trim()) {
      addNotification({ type: 'error', title: 'Error', message: 'El nombre es obligatorio' });
      return;
    }
    if (!formData.categoryId) {
      addNotification({ type: 'error', title: 'Error', message: 'Debes seleccionar una categoría' });
      setActiveTab('formato-precio');
      return;
    }

    // Proveedor abierto con el lápiz y sin guardar: se guarda con el artículo.
    const changedOffer = offerEdit && hasOfferEditChanges(offerEdit) ? offerEdit : null;
    const offerPayload = changedOffer ? offerEditPayload(changedOffer) : null;
    if (changedOffer && !offerPayload) {
      addNotification({ type: 'error', title: 'Error', message: 'El precio del proveedor no es válido' });
      setActiveTab('proveedor-stock');
      return;
    }

    const nutritionalInfo = Object.entries(nutritionalData).some(([, v]) => v)
      ? Object.fromEntries(Object.entries(nutritionalData).filter(([, v]) => v).map(([k, v]) => [k, parseFloat(v)]))
      : undefined;

    const parsedPrice = parseFloat(formatPurchasePrice);
    // `formData.purchasePrice` se congela al abrir el modal (key={article?.id},
    // sin refetch mientras está abierto) y NO se sincroniza con los precios en
    // vivo de "Proveedor y Stock". El backend reenvía cualquier purchasePrice
    // presente en el DTO a la oferta que sea preferente EN ESE MOMENTO — si el
    // proveedor preferente cambió (ej. albarán confirmado) mientras el modal
    // seguía abierto, reenviar este valor obsoleto pisaba silenciosamente el
    // precio real de la nueva oferta preferente. Solo se envía si el usuario
    // lo tocó de verdad (difiere del valor con el que se precargó el campo).
    const priceEditedByUser = !article || (!isNaN(parsedPrice) && parsedPrice !== article.purchasePrice);
    // Igual con el formato: lo que no se ha tocado no se envía, o el valor con el
    // que se abrió la ventana pisaría el que tiene ahora el proveedor preferente.
    const opened = article ? deriveFormData(article) : null;
    const formatEdited =
      !opened ||
      opened.purchaseFormat !== formData.purchaseFormat ||
      opened.unitsPerFormat !== formData.unitsPerFormat ||
      opened.referenceUnitSize !== formData.referenceUnitSize;
    const productData: CreateProductData = {
      name: formData.name,
      category: formData.categoryId || undefined,
      supplier: formData.supplierId || undefined,
      ...(formatEdited
        ? {
            purchaseFormat: formData.purchaseFormat || undefined,
            unitsPerFormat: parseInt(formData.unitsPerFormat) || undefined,
            referenceUnitSize: parseFloat(formData.referenceUnitSize) || undefined,
          }
        : {}),
      referenceUnit: formData.referenceUnit || undefined,
      purchasePrice: priceEditedByUser && !isNaN(parsedPrice) ? parsedPrice : undefined,
      discountPercentage: parseFloat(formData.discountPercentage) || 0,
      grossWeight: parseFloat(formData.grossWeight) || 0,
      netWeight: parseFloat(formData.netWeight) || 0,
      // Recepción también lo aprende sola: solo se envía si el usuario lo cambió,
      // para no borrar un peso aprendido al guardar otra cosa del artículo.
      ...(formData.avgUnitWeight !== deriveFormData(article).avgUnitWeight
        ? { avgUnitWeight: parseFloat(formData.avgUnitWeight.replace(',', '.')) > 0 ? parseFloat(formData.avgUnitWeight.replace(',', '.')) : null }
        : {}),
      wastePercentage: parseFloat(formData.wastePercentage) || 0,
      iva: parseFloat(formData.iva) || undefined,
      qr: formData.qr || undefined,
      barcode: formData.barcode || undefined,
      lot: formData.lot || undefined,
      brand: formData.brand || undefined,
      allergens,
      hideAllergens,
      // Enviar siempre imageUrl (aunque sea "") para que el backend pueda
      // distinguir "borrar imagen" de "no tocar este campo". El backend
      // coerce "" → null. Usar undefined aquí haría que JSON.stringify omita
      // la clave y la imagen antigua nunca se borraría.
      imageUrl,
      nutritionalInfo,
      tracksInventory: formData.tracksInventory,
      storedClean: formData.storedClean,
      minimumStock: parseFloat(formData.minimumStock) || undefined,
      maximumStock: parseFloat(formData.maximumStock) || undefined,
      stockLevels: (() => {
        const levels = changedStockLevels(formData.stockLevels, otherWarehouseLevels(article?.stocks));
        return levels.length > 0 ? levels : undefined;
      })(),
      secondaryShelfLifeDays: numOrUndef(formData.secondaryShelfLifeDays),
      shelfLifeFrozenDays: numOrUndef(formData.shelfLifeFrozenDays),
      storageCondition: formData.storageCondition || undefined,
      storageTempMin: numOrUndef(formData.storageTempMin),
      storageTempMax: numOrUndef(formData.storageTempMax),
    };

    try {
      if (article) {
        await updateMutation.mutateAsync({ id: article.id, ...productData });
        // Después del artículo: si es el preferente, su oferta fija el formato de la ficha.
        if (offerPayload) {
          await updateOfferMutation.mutateAsync({ productId: article.id, ...offerPayload });
        }
        addNotification({ type: 'success', title: 'Artículo actualizado', message: 'Artículo actualizado correctamente' });
      } else {
        await createMutation.mutateAsync(productData);
        addNotification({ type: 'success', title: 'Artículo creado', message: 'Artículo creado correctamente' });
      }
      onClose();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Error al guardar artículo';
      addNotification({ type: 'error', title: 'Error', message });
    }
  };

  const handleMerge = async (targetId: string, targetName: string) => {
    if (!article?.id) return;
    const ok = await confirm({
      title: 'Fusionar artículos',
      description: `Se moverán recetas, stock, histórico de precios y demás datos de «${article.name}» a «${targetName}». «${article.name}» quedará dado de baja (recuperable desde Papelera). Esta acción no se puede deshacer directamente.`,
      confirmText: 'Fusionar',
      variant: 'destructive',
    });
    if (!ok) return;

    try {
      const result = await mergeMutation.mutateAsync({ sourceId: article.id, targetId });
      addNotification({
        type: 'success',
        title: 'Artículos fusionados',
        message: `«${article.name}» se fusionó con «${targetName}»`,
      });
      if (result?.warnings?.length) {
        addNotification({
          type: 'warning',
          title: 'Revisa la fusión',
          message: result.warnings.join(' '),
        });
      }
      onClose();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Error al fusionar artículos';
      addNotification({ type: 'error', title: 'Error', message });
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending || updateOfferMutation.isPending;

  return (
    <div className="fixed inset-0 bg-black/55 overflow-y-auto z-50 flex items-start justify-center p-4">
      <div className="relative top-8 mx-auto p-6 border w-full max-w-4xl shadow-xl rounded-lg bg-surface-raised border-line-soft mb-8">
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-xl font-semibold text-text-strong">
            {article ? 'Editar artículo' : 'Crear artículo'}
          </h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-md p-1 text-text-muted transition-colors hover:bg-surface-hover hover:text-text-default">
            <X className="h-6 w-6" />
          </button>
        </div>

        {/* Foto del artículo */}
        <div className="mb-4">
          <ImagePicker
            imageUrl={imageUrl}
            onChange={setImageUrl}
            defaultQuery={[formData.name, formData.brand].filter(Boolean).join(' ')}
            onUploadFile={handleImageUpload}
            uploading={uploadImageMutation.isPending}
          />
        </div>

        {/* Name field */}
        <div className="mb-5">
          <label className="block text-sm font-medium text-text-default mb-1">Nombre *</label>
          <input
            type="text"
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            placeholder="Nombre del artículo"
            className="w-full px-4 py-2 bg-surface-raised text-text-strong border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring text-lg"
          />
          {duplicateNameMatches.length > 0 && (
            <div role="status" className="mt-2 flex items-start gap-2 rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">
              <CircleAlert aria-hidden className="mt-0.5 h-4 w-4 flex-shrink-0" />
              <div>
                <span className="font-medium">Posible duplicado.</span> Ya existe un artículo con nombre similar:{' '}
                {duplicateNameMatches.slice(0, 3).map((m, idx) => (
                  <span key={m.id}>
                    <span className="font-semibold">«{m.name}»</span>
                    {!m.isActive && <span className="font-normal italic"> (inactivo)</span>}
                    {idx < Math.min(duplicateNameMatches.length, 3) - 1 ? ', ' : ''}
                  </span>
                ))}
                {duplicateNameMatches.length > 3 ? ` y ${duplicateNameMatches.length - 3} más.` : '.'}{' '}
                Puedes continuar si es un artículo distinto.
                <div className="mt-2 flex flex-wrap gap-2">
                  {duplicateNameMatches.slice(0, 3).map((m) => (
                    <span key={m.id} className="inline-flex items-stretch overflow-hidden rounded border border-warning/30">
                      {article?.id && (
                        <button
                          type="button"
                          onClick={() => handleMerge(m.id, m.name)}
                          disabled={mergeMutation.isPending}
                          className="px-2 py-1 text-xs font-medium text-warning hover:bg-warning/10 disabled:opacity-50 transition-colors"
                        >
                          Fusionar con «{m.name}»
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDismissDuplicate(m.id)}
                        title="No es el mismo artículo: descartar este aviso"
                        aria-label={`No es el mismo artículo que «${m.name}»: descartar aviso`}
                        className="px-1.5 py-1 text-warning hover:bg-warning/20 border-l border-warning/30 transition-colors"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Tabs */}
        <div className="border-b border-line-soft mb-4">
          <div role="tablist" aria-label="Secciones del artículo" className="flex -mb-px space-x-4 overflow-x-auto">
            {TABS.filter((tab) => !tab.editOnly || !!article?.id).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`whitespace-nowrap py-3 px-1 border-b-2 font-medium text-sm transition-colors ${
                  activeTab === tab.id
                    ? 'border-primary text-primary '
                    : 'border-transparent text-text-muted hover:text-text-default hover:border-line'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tab Content */}
        <div className="min-h-[200px]">
          {activeTab === 'formato-precio' && (
            <>
              <PesoPrecioFields
                formData={formData}
                setFormData={(data) => setFormData({ ...formData, ...data })}
                tree={tree}
                priceBasis={priceBasis}
                onPriceBasisChange={setPriceBasis}
              />
              <div className="mt-4 grid gap-1 sm:max-w-xs">
                <label htmlFor="avg-unit-weight" className="text-sm font-medium text-text-default">
                  {countedInUnits ? 'Litros por unidad (o kg, si es comida)' : 'Peso medio por pieza (kg o L)'}
                </label>
                <input
                  id="avg-unit-weight"
                  inputMode="decimal"
                  value={formData.avgUnitWeight}
                  onChange={(e) => setFormData({ ...formData, avgUnitWeight: e.target.value })}
                  placeholder={countedInUnits ? 'Ej. 0,75 (una botella de vino)' : 'Ej. 0,04 (una zamburiña)'}
                  className="w-full px-3 py-2 border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring"
                />
                <p className="text-xs text-muted-foreground">
                  {countedInUnits
                    ? 'Cuentas y compras en botellas, y puedes venderlas por copas o usarlas en recetas en cl o litros. Con 0,75, una copa de 15 cl descuenta 0,2 botellas.'
                    : 'Para vender o recibir por piezas lo que compras por kilo o litro. Si lo dejas vacío, se aprende al cruzar un pedido en unidades con un albarán en kilos.'}
                </p>
              </div>
            </>
          )}
          {activeTab === 'codigos' && (
            <TabCodigos
              formData={formData}
              setFormData={(data) => setFormData({ ...formData, ...data })}
            />
          )}
          {activeTab === 'mermas' && (
            <TabMermas
              formData={formData}
              setFormData={(data) => setFormData({ ...formData, ...data })}
              hasCleanStock={article?.stocks?.some((s) => isCleanStock(s) && s.quantity !== 0)}
            />
          )}
          {activeTab === 'conservacion' && (
            <ConservationFieldset
              value={{
                shelfLifeDays: formData.secondaryShelfLifeDays,
                shelfLifeFrozenDays: formData.shelfLifeFrozenDays,
                storageCondition: formData.storageCondition,
                storageTempMin: formData.storageTempMin,
                storageTempMax: formData.storageTempMax,
              }}
              onChange={(patch) =>
                setFormData((f) => ({
                  ...f,
                  ...(patch.shelfLifeDays !== undefined
                    ? { secondaryShelfLifeDays: patch.shelfLifeDays }
                    : {}),
                  ...(patch.shelfLifeFrozenDays !== undefined
                    ? { shelfLifeFrozenDays: patch.shelfLifeFrozenDays }
                    : {}),
                  ...(patch.storageCondition !== undefined
                    ? { storageCondition: patch.storageCondition }
                    : {}),
                  ...(patch.storageTempMin !== undefined
                    ? { storageTempMin: patch.storageTempMin }
                    : {}),
                  ...(patch.storageTempMax !== undefined
                    ? { storageTempMax: patch.storageTempMax }
                    : {}),
                }))
              }
              shelfLifeLabel="Vida útil tras apertura/manipulación (días)"
            />
          )}
          {activeTab === 'alergenos' && (
            <TabAlergenos
              allergens={allergens}
              setAllergens={setAllergens}
              hideAllergens={hideAllergens}
              setHideAllergens={setHideAllergens}
            />
          )}
          {activeTab === 'proveedor-stock' && (
            <TabProveedorStock
              productId={article?.id}
              suppliers={suppliersList}
              formData={formData}
              setFormData={(data) => setFormData({ ...formData, ...data })}
              currentStock={defaultWarehouseStock(article?.stocks)?.quantity}
              stocks={article?.stocks}
              basePurchasePrice={formatPurchasePrice}
              baseReferenceUnit={formData.referenceUnit}
              offerEdit={offerEdit}
              onOfferEditChange={setOfferEdit}
              onPreferredSaved={(offer) => {
                setPriceBasis('format');
                setFormData((prev) => ({
                  ...prev,
                  purchasePrice: String(offer.purchasePrice),
                  purchaseFormat: offer.purchaseFormat || prev.purchaseFormat,
                  unitsPerFormat: String(offer.unitsPerFormat || 1),
                  referenceUnitSize: String(offer.referenceUnitSize || 1),
                }));
              }}
              onSupplierCreated={(supplier) => {
                setAddedSuppliers((prev) => [...prev, supplier]);
              }}
            />
          )}
          {activeTab === 'nutricion' && (
            <TabNutricion nutritionalData={nutritionalData} setNutritionalData={setNutritionalData} />
          )}
          {activeTab === 'historial-precios' && article?.id && (
            <div className="space-y-4">
              {/* Sin supplierId: histórico de TODOS los proveedores del
                  artículo, no solo el preferente actual — la tabla ya tiene
                  columna "Proveedor" para distinguirlos. */}
              <ProductPriceHistoryChart productId={article.id} referenceUnit={article.referenceUnit} />
              <ProductPriceHistoryTable productId={article.id} referenceUnit={article.referenceUnit} />
            </div>
          )}
          {activeTab === 'lotes' && article?.id && (
            <ProductLotHistoryTable productId={article.id} />
          )}
        </div>

        {/* Footer buttons */}
        <div className="flex flex-wrap justify-end gap-3 mt-6 pt-4 border-t border-line-soft">
          {article?.id && canLabel && (
            <button
              type="button"
              onClick={() => {
                router.push(`/dashboard/etiquetado/nueva?productId=${article.id}`);
                onClose();
              }}
              className="mr-auto inline-flex min-h-11 items-center gap-2 px-3 py-2 sm:px-6 rounded-md border border-primary/30 bg-secondary-container/50 text-primary hover:bg-secondary-container/70 transition-colors"
            >
              <Tag className="h-4 w-4" />
              Etiquetar
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 px-3 py-2 sm:px-6 bg-surface-hover text-text-default rounded-md hover:bg-surface-hover transition-colors"
          >
            Cerrar
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSaving}
            className="min-h-11 px-3 py-2 sm:px-6 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 disabled:opacity-50 transition-colors"
          >
            {isSaving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      </div>
    </div>
  );
}
