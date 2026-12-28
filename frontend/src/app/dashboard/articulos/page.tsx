'use client';

import { PageLoading, PageError } from '@/components/shared/page-states';
import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNotification } from '@/components/notification-system';
import { useAuth } from '@/contexts/auth.context';
import { useRouter, useSearchParams } from 'next/navigation';
import { useProducts, useProduct, Product, ProductsQuery, useDeleteProduct, useUpdateProduct, getReferencePrice, formatRefPrice, getRealPrice, getProductUsage, ProductUsageRecipe, useBackfillProductImages } from '@/hooks/use-products';
import { formatEuro, formatShortDate } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { BulkActionsBar } from './components/bulk-actions-bar';
import SectionTabs from '@/components/shared/section-tabs';
import { PriceHistoryPanel } from '@/app/dashboard/historico-precios/components/price-history-panel';
import { useSectionAccess } from '@/features/modules/hooks/use-section-access';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useCategoryTree, useCategories, CategoryTreeNode, Category } from '@/hooks/use-categories';
import { CategoriesManagementModal } from '@/components/shared/categories-management-modal';
import { useApiQuery } from '@/hooks/use-api';
import apiClient from '@/lib/api-client';
import { PaginatedResponse } from '@/types/api.types';
import { useQRCodes, QRCodeResponse } from '@/hooks/use-qr-codes';
import { useConfirm } from '@/contexts/confirm.context';
import { Info, Pencil, QrCode, Download, Trash2, X, ChevronUp, ChevronDown, RotateCcw, Sparkles, Package, TrendingUp, ScanBarcode } from 'lucide-react';
import { BarcodeScannerDialog } from '@/components/shared/barcode-scanner-dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import ArticuloModal from './components/articulo-modal';
import ImportModal from './components/import-modal';
import ImageThumbnail from '@/components/image-thumbnail';
import PaginationControls from '@/components/shared/pagination-controls';
import { ProductPriceTrendBadge } from '@/components/products/product-price-trend-badge';
import PageContainer from '@/components/shared/page-container';
import PageHeader from '@/components/shared/page-header';
import {
  tableCardClass, tableScrollClass, tableClass, theadClass, thSortableClass, thActionsClass,
  tbodyClass, trHoverClass, tdActionsClass, actionButtonClass,
} from '@/components/shared/data-table-classes';

interface Supplier {
  id: string;
  name: string;
}

export default function ArticulosPage() {
  const { isLoading, isAuthenticated, user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { canSee } = useSectionAccess();
  // El histórico de precios es una pestaña de esta página (?vista=historico).
  const canSeeHistory = canSee('historico-precios');
  const view: 'articulos' | 'historico' =
    canSeeHistory && searchParams.get('vista') === 'historico' ? 'historico' : 'articulos';
  const addNotification = useNotification();
  const confirm = useConfirm();
  const backfillMutation = useBackfillProductImages();
  const [backfillStatus, setBackfillStatus] = useState<{ running: boolean; done: number; remaining: number } | null>(null);
  // Roles con permisos de gestión (mismo criterio que el módulo Compras).
  const canManageArticles = ['ADMIN', 'OWNER', 'SUPERADMIN'].includes(user?.role ?? '');

  const { data: categoryTree } = useCategoryTree("articles");
  const { data: categoriesData } = useCategories("articles");
  const allCategories = useMemo(() => (Array.isArray(categoriesData) ? categoriesData : []), [categoriesData]);
  const tree: CategoryTreeNode[] = useMemo(() => (Array.isArray(categoryTree) ? categoryTree : []), [categoryTree]);

  const { data: suppliersResponse } = useApiQuery<Supplier[]>(['suppliers'], '/v1/products/suppliers');
  const suppliers: Supplier[] = Array.isArray(suppliersResponse) ? suppliersResponse : [];

  const updateProductMutation = useUpdateProduct();
  // Selección para acciones en bloque (solo los artículos de la página visible).
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const deleteProductMutation = useDeleteProduct();
  const { generateQRCode, deleteQRCode, isLoading: qrLoading } = useQRCodes();
  const [productQRCodes, setProductQRCodes] = useState<Map<string, QRCodeResponse>>(new Map());

  const [showModal, setShowModal] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showCategoriesModal, setShowCategoriesModal] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [scanningBarcode, setScanningBarcode] = useState(false);
  // En el móvil solo se ve la búsqueda; el resto de filtros, al pulsar «Filtros».
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);
  const moreFiltersClass = moreFiltersOpen ? '' : 'max-md:hidden';
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [selectedParentCategory, setSelectedParentCategory] = useState('');
  const [selectedSubcategory, setSelectedSubcategory] = useState('');
  const [selectedSupplier, setSelectedSupplier] = useState('');
  const [sortField, setSortField] = useState<string>('name');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');

  // Date filters
  const [dateFilterType, setDateFilterType] = useState<'createdAt' | 'lastPurchaseDate'>('createdAt');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const activeFilterCount = [
    selectedParentCategory,
    selectedSubcategory,
    selectedSupplier,
    startDate || endDate,
  ].filter(Boolean).length;

  // Paginación server-side
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Edición inline de "Última Compra"
  const [editingDateId, setEditingDateId] = useState<string | null>(null);
  const [dateDraft, setDateDraft] = useState('');
  const [dateDraftOriginal, setDateDraftOriginal] = useState('');

  // "Padre incluye hijos" se resuelve aquí con el árbol ya cargado; el
  // backend solo recibe la lista final de categoryIds, no la jerarquía.
  const subcategoryIdsForParent = useMemo(() => {
    if (!selectedParentCategory) return null;
    const parent = tree.find((c) => c.id === selectedParentCategory);
    if (!parent) return null;
    const ids = new Set(parent.children?.map((c) => c.id) || []);
    ids.add(parent.id);
    return ids;
  }, [selectedParentCategory, tree]);

  const categoryIdsParam = useMemo(() => {
    if (selectedSubcategory) return selectedSubcategory;
    if (subcategoryIdsForParent) return Array.from(subcategoryIdsForParent).join(',');
    return undefined;
  }, [selectedSubcategory, subcategoryIdsForParent]);

  const filterParams: ProductsQuery = useMemo(() => ({
    search: debouncedSearch || undefined,
    categoryIds: categoryIdsParam,
    supplier: selectedSupplier || undefined,
    dateField: dateFilterType,
    dateFrom: startDate || undefined,
    dateTo: endDate || undefined,
    sortBy: sortField === 'status' ? 'isActive' : sortField,
    sortOrder: sortDirection,
  }), [debouncedSearch, categoryIdsParam, selectedSupplier, dateFilterType, startDate, endDate, sortField, sortDirection]);

  const { data: productsData, isLoading: productsLoading, error: productsError, refetch } = useProducts({ ...filterParams, page, pageSize });
  const products: Product[] = productsData?.data ?? [];
  const totalItems = productsData?.total ?? 0;
  const totalPages = productsData?.totalPages ?? 1;

  // Deep-link desde una notificación (?productId=X&tab=Y): abre el modal en
  // la pestaña indicada con los datos del producto, venga o no de la página
  // actual/paginación. Puramente derivado (sin efecto): si no está entre los
  // productos ya cargados, se trae suelto vía useProduct.
  const deepLinkProductId = searchParams.get('productId');
  const deepLinkTab = searchParams.get('tab');
  // Guarda local: cerrar el modal debe ocultarlo YA, sin esperar a que
  // router.replace() propague el ?productId= limpio a searchParams (en
  // producción esa propagación compite con el refetch en background que
  // dispara la invalidación de ['products', id] tras guardar, y puede
  // demorarse lo bastante para que el modal reabra solo o no haya forma de
  // cerrarlo). Se compara por id para que un deep-link nuevo (otra
  // notificación) sí vuelva a abrir el modal con normalidad.
  const [dismissedDeepLinkId, setDismissedDeepLinkId] = useState<string | null>(null);
  const deepLinkProductFromPage = deepLinkProductId
    ? products.find((p) => p.id === deepLinkProductId) ?? null
    : null;
  const { data: deepLinkProductFetched } = useProduct(deepLinkProductId ?? '', {
    enabled: !!deepLinkProductId && !deepLinkProductFromPage,
  });
  const deepLinkProduct =
    deepLinkProductId && deepLinkProductId !== dismissedDeepLinkId
      ? deepLinkProductFromPage ?? deepLinkProductFetched ?? null
      : null;

  // El buscador ya mira el código de barras: lo leído se busca sin esperar.
  const handleBarcodeScanned = (code: string) => {
    setScanningBarcode(false);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    setSearchTerm(code);
    setDebouncedSearch(code);
    setPage(1);
  };

  const handleSearchChange = (value: string) => {
    setSearchTerm(value);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      setDebouncedSearch(value);
      setPage(1);
    }, 300);
  };

  const [isExporting, setIsExporting] = useState(false);

  // Export siempre cubre todo el resultado filtrado (no solo la página
  // visible) — pide al backend el mismo WHERE/ORDER BY sin paginar.
  const fetchAllFilteredProducts = async (): Promise<Product[]> => {
    const response = await apiClient.get<PaginatedResponse<Product>>('/v1/products', {
      params: { ...filterParams, export: 'true' },
    });
    return response.data.data;
  };

  const getExportData = (list: Product[]) => {
    return list.map((product) => ({
      Nombre: product.name,
      Descripción: product.description || '',
      Categoría: getCategoryDisplay(product.categoryId),
      Proveedor: product.supplier?.name || '-',
      'Precio Compra': product.purchasePrice.toFixed(2),
      'Precio Real': getRealPrice(product)?.toFixed(2) ?? '-',
      'Precio Referencia': formatRefPrice(getReferencePrice(product), product.referenceUnit),
      IVA: product.iva,
      Formato: product.purchaseFormat || '',
      Unidad: product.referenceUnit,
      UnidadesPorFormato: product.unitsPerFormat,
      TamañoUnidad: product.referenceUnitSize,
      CódigoBarras: product.barcode || '',
      Marca: product.brand || '',
      Estado: product.isActive ? 'Activo' : 'Desactivado',
      ÚltimaCompra: product.lastPurchaseDate ? formatLastPurchaseDate(product.lastPurchaseDate) : '-'
    }));
  };

  const runExport = async (build: (list: Product[]) => void) => {
    setIsExporting(true);
    try {
      const list = await fetchAllFilteredProducts();
      if (list.length === 0) {
        addNotification({ type: 'error', title: 'Sin datos', message: 'No hay artículos que coincidan con los filtros actuales' });
        return;
      }
      build(list);
    } catch (error: unknown) {
      addNotification({ type: 'error', title: 'Error', message: error instanceof Error ? error.message : 'No se pudo exportar el listado' });
    } finally {
      setIsExporting(false);
    }
  };

  const exportToCSV = () => runExport((list) => {
    const data = getExportData(list);
    const headers = Object.keys(data[0]).join(',');
    const rows = data.map((row) =>
      Object.values(row)
        .map((val) => `"${String(val).replace(/"/g, '""')}"`)
        .join(',')
    );
    const blob = new Blob(['\uFEFF' + [headers, ...rows].join('\r\n')], {
      type: 'text/csv;charset=utf-8;'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `articulos_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  });

  const exportToExcel = () => runExport((list) => {
    const data = getExportData(list);
    const headers = Object.keys(data[0]).join(';');
    const rows = data.map((row) =>
      Object.values(row)
        .map((val) => `"${String(val).replace(/"/g, '""')}"`)
        .join(';')
    );
    const blob = new Blob(['\uFEFF' + [headers, ...rows].join('\r\n')], {
      type: 'text/csv;charset=utf-8;'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `articulos_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  });

  const exportToPDF = () => runExport((list) => {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      addNotification({ type: 'error', title: 'Error', message: 'No se pudo abrir la ventana de impresión' });
      return;
    }

    const rowsHtml = list.map((product) => `
      <tr>
        <td style="padding: 8px; border-bottom: 1px solid #ddd;">${product.name}</td>
        <td style="padding: 8px; border-bottom: 1px solid #ddd;">${getCategoryDisplay(product.categoryId)}</td>
        <td style="padding: 8px; border-bottom: 1px solid #ddd;">${product.supplier?.name || '-'}</td>
        <td style="padding: 8px; border-bottom: 1px solid #ddd; text-align: right;">${formatEuro(product.purchasePrice)}</td>
        <td style="padding: 8px; border-bottom: 1px solid #ddd; text-align: right;">${getRealPrice(product) !== null ? formatRefPrice(getRealPrice(product)!, product.referenceUnit) : '-'}</td>
        <td style="padding: 8px; border-bottom: 1px solid #ddd; text-align: right;">${formatRefPrice(getReferencePrice(product), product.referenceUnit)}</td>
        <td style="padding: 8px; border-bottom: 1px solid #ddd; text-align: center;">${product.isActive ? 'Activo' : 'Desactivado'}</td>
      </tr>
    `).join('');

    printWindow.document.write(`
      <html>
        <head>
          <title>Listado de artículos - ChefChek</title>
          <style>
            body { font-family: sans-serif; color: #333; margin: 20px; }
            h2 { color: #4F46E5; margin-bottom: 5px; }
            p { font-size: 12px; color: #666; margin-top: 0; margin-bottom: 20px; }
            table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 13px; }
            th { background-color: #F3F4F6; padding: 10px; text-align: left; font-weight: bold; border-bottom: 2px solid #ddd; }
            tr:nth-child(even) { background-color: #F9FAFB; }
          </style>
        </head>
        <body>
          <h2>ChefChek - Reporte de Artículos</h2>
          <p>Generado el: ${new Date().toLocaleDateString('es-ES')} a las ${new Date().toLocaleTimeString('es-ES')}</p>
          <table>
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Categoría</th>
                <th>Proveedor</th>
                <th style="text-align: right;">Precio compra</th>
                <th style="text-align: right;">Precio limpio</th>
                <th style="text-align: right;">Precio referencia</th>
                <th style="text-align: center;">Estado</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
          <script>
            window.onload = function() {
              window.print();
              setTimeout(function() { window.close(); }, 500);
            };
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();
  });

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
    setPage(1);
  };

  const availableSubcategories = useMemo(() => {
    if (!selectedParentCategory) return [];
    const parent = tree.find((c) => c.id === selectedParentCategory);
    return parent?.children || [];
  }, [selectedParentCategory, tree]);

  const categoryNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    allCategories.forEach((c: Category) => { map[c.id] = c.name; });
    return map;
  }, [allCategories]);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isLoading, isAuthenticated, router]);

  const handleDelete = async (product: Product) => {
    // Aviso advisory (no bloqueante): recetas/escandallos vivos que usan el artículo.
    // Si el fetch falla, se omite el aviso y se sigue permitiendo el borrado.
    let affected: ProductUsageRecipe[] = [];
    try {
      const usage = await getProductUsage(product.id);
      affected = usage.count > 0 ? usage.recipes : [];
    } catch {
      affected = [];
    }
    const shown = affected.slice(0, 8);
    const extra = affected.length - shown.length;

    const ok = await confirm({
      title: 'Eliminar artículo',
      description:
        affected.length > 0
          ? `Se usa en ${affected.length} receta(s)/escandallo(s). Al eliminarlo, esas recetas quedarán con el ingrediente apuntando a un artículo en papelera.`
          : 'El artículo se enviará a la Papelera; podrás restaurarlo.',
      confirmText: 'Eliminar',
      variant: 'destructive',
      children: (
        <>
          <ArticleContextCard product={product} />
          {shown.length > 0 && (
            <div className="mt-3 rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-3 text-sm">
              <p className="mb-1 font-medium text-[var(--error)]">
                Recetas/escandallos afectados:
              </p>
              <ul className="space-y-0.5 text-[var(--on-surface-variant)]">
                {shown.map((r) => (
                  <li key={r.id} className="truncate">
                    • {r.name}
                  </li>
                ))}
              </ul>
              {extra > 0 && (
                <p className="mt-1 text-xs italic text-[var(--on-surface-variant)]">
                  y {extra} más…
                </p>
              )}
            </div>
          )}
        </>
      ),
    });
    if (!ok) return;
    try {
      await deleteProductMutation.mutateAsync(product.id);
      addNotification({
        type: 'success',
        title: 'Artículo eliminado',
        message: `"${product.name}" se ha eliminado correctamente.`,
      });
      refetch();
    } catch (error: unknown) {
      addNotification({
        type: 'error',
        title: 'No se pudo eliminar',
        message: error instanceof Error ? error.message : 'Error al eliminar el artículo',
      });
    }
  };

  const handleToggleStatus = async (product: Product) => {
    try {
      await updateProductMutation.mutateAsync({ id: product.id, isActive: !product.isActive });
      addNotification({
        type: 'success',
        title: 'Estado actualizado',
        message: `El artículo "${product.name}" ha sido ${!product.isActive ? 'activado' : 'desactivado'}`
      });
      refetch();
    } catch (error: unknown) {
      addNotification({ type: 'error', title: 'Error', message: error instanceof Error ? error.message : 'Error al cambiar el estado del artículo' });
    }
  };

  const handleEdit = (product: Product) => {
    setSelectedProduct(product);
    setShowModal(true);
  };

  const handleCreate = () => {
    setSelectedProduct(null);
    setShowModal(true);
  };

  /**
   * Relleno masivo de imagen: asigna la primera foto de Pexels a cada
   * artículo activo sin imageUrl, iterando lotes hasta que no queden.
   * Sin revisión humana (petición explícita del usuario); nunca pisa
   * imágenes ya asignadas. El backend filtra por tenant y limita el lote.
   */
  const handleBackfillImages = async () => {
    const ok = await confirm({
      title: 'Rellenar imágenes automáticamente',
      description: 'Se buscará en internet (Pexels) y asignará la primera imagen candidata a cada artículo activo que aún no tenga imagen. No se sobrescriben imágenes ya asignadas. El proceso va por lotes hasta completar; puede tardar un par de minutos.',
      confirmText: 'Rellenar',
      variant: 'info',
    });
    if (!ok) return;

    setBackfillStatus({ running: true, done: 0, remaining: -1 });
    let totalDone = 0;
    let totalFailed = 0;
    try {
      // Itera hasta que el backend informe remaining === 0 (o tope de seguridad).
      for (let i = 0; i < 50; i++) {
        const result = await backfillMutation.mutateAsync();
        totalDone += result.updated;
        totalFailed += result.failed.length;
        setBackfillStatus({ running: true, done: totalDone, remaining: result.remaining });
        if (result.processed === 0 || result.remaining === 0) break;
      }
      addNotification({
        type: 'success',
        title: 'Imágenes asignadas',
        message: totalFailed > 0
          ? `Se asignaron ${totalDone} imágenes. ${totalFailed} artículos sin resultado en la búsqueda.`
          : `Se asignaron ${totalDone} imágenes correctamente.`,
      });
      refetch();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Error al rellenar imágenes';
      addNotification({ type: 'error', title: 'Error', message });
    } finally {
      setBackfillStatus(null);
    }
  };

  const handleCloseModal = () => {
    setShowModal(false);
    setSelectedProduct(null);
    // Limpiar el deep-link (?productId=&tab=): el descarte local (arriba)
    // ya oculta el modal de inmediato, esto solo deja la URL limpia para que
    // refrescar la página o volver atrás no la reabra.
    if (deepLinkProductId) {
      setDismissedDeepLinkId(deepLinkProductId);
      // `volver`: la pantalla desde la que se abrió la ficha. Solo rutas propias.
      const back = searchParams.get('volver');
      router.replace(back?.startsWith('/dashboard/') ? back : '/dashboard/articulos');
    }
    refetch();
  };

  const handleGenerateQR = async (product: Product) => {
    try {
      const qrCode = await generateQRCode({
        entityType: 'product',
        entityId: product.id,
        data: { tenantId: product.tenantId || '' },
        config: { qrType: 'static', format: 'png', errorCorrection: 'M', size: 300 },
      });
      setProductQRCodes(prev => new Map(prev).set(product.id, qrCode));
      addNotification({ type: 'success', title: 'QR Generado', message: `Código QR generado para ${product.name}` });
    } catch (error: unknown) {
      addNotification({ type: 'error', title: 'Error', message: error instanceof Error ? error.message : 'Error al generar código QR' });
    }
  };

  const handleDownloadQR = async (productId: string) => {
    const qrCode = productQRCodes.get(productId);
    if (!qrCode?.qrCodeUrl) return;
    try {
      const response = await fetch(qrCode.qrCodeUrl);
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `qr-product-${productId}.png`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch {
      addNotification({ type: 'error', title: 'Error', message: 'Error al descargar código QR' });
    }
  };

  const handleDeleteQR = async (productId: string, qrCodeId: string | undefined) => {
    if (!qrCodeId) return;
    try {
      await deleteQRCode(qrCodeId);
      setProductQRCodes(prev => {
        const newMap = new Map(prev);
        newMap.delete(productId);
        return newMap;
      });
      addNotification({ type: 'success', title: 'QR Eliminado', message: 'Código QR eliminado correctamente' });
    } catch (error: unknown) {
      addNotification({ type: 'error', title: 'Error', message: error instanceof Error ? error.message : 'Error al eliminar código QR' });
    }
  };

  const getCategoryDisplay = useCallback((catId: string | undefined): string => {
    if (!catId) return '-';
    if (categoryNameMap[catId]) return categoryNameMap[catId];
    return catId;
  }, [categoryNameMap]);

  const formatLastPurchaseDate = (dateStr: string | null | undefined): string => {
    if (!dateStr) return '-';
    return formatShortDate(dateStr);
  };

  const toDateInputValue = (iso?: string | null): string =>
    iso ? new Date(iso).toISOString().slice(0, 10) : '';

  const startEditDate = (product: Product) => {
    const seed = toDateInputValue(product.manualPurchaseDate ?? product.lastPurchaseDate);
    setEditingDateId(product.id);
    setDateDraft(seed);
    setDateDraftOriginal(seed);
  };

  const commitDate = async (product: Product) => {
    const next = dateDraft || null;
    setEditingDateId(null);
    if ((next ?? '') === dateDraftOriginal) return; // sin cambios respecto a lo mostrado al abrir → no mutar
    try {
      await updateProductMutation.mutateAsync({ id: product.id, manualPurchaseDate: next });
    } catch (error: unknown) {
      addNotification({ type: 'error', title: 'Error', message: error instanceof Error ? error.message : 'No se pudo actualizar la fecha de compra' });
    }
  };

  // Categoría y Última compra solo caben a partir de 1280 px; por debajo se
  // ocultan para que Acciones no quede escondida a la derecha.
  const renderSortableHeader = (label: string, field: string, hint?: string, highlight = false, extraClass = '') => {
    const isActive = sortField === field;
    return (
      <th
        className={`${thSortableClass} ${highlight ? 'bg-primary/10 text-[var(--on-surface)]' : ''} ${extraClass}`}
        aria-sort={isActive ? (sortDirection === 'asc' ? 'ascending' : 'descending') : undefined}
      >
        <span className="flex items-center gap-1">
        {/* Botón dentro de la cabecera: así se ordena también con teclado. */}
        <button
          type="button"
          onClick={() => handleSort(field)}
          className="flex min-h-6 items-center space-x-1 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
        >
          <span>{label}</span>
          {isActive ? (
            sortDirection === 'asc' ? (
              <ChevronUp className="h-3.5 w-3.5 text-primary" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-primary" />
            )
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-text-muted opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity" />
          )}
        </button>
        {/* La explicación en un globo que se abre al tocar: el title no se ve en táctil */}
        {hint && <ColumnHint label={label} hint={hint} />}
        </span>
      </th>
    );
  };

  // Guard: not authenticated or loading
  if (!isAuthenticated || isLoading) {
    return (
      <PageLoading label="Cargando artículos…" />
    );
  }

  if (productsError) {
    return (
      <PageError
        title="No se pudieron cargar los artículos"
        detail={productsError instanceof Error ? productsError.message : undefined}
        onRetry={() => void refetch()}
      />
    );
  }

  const headerActions = (
    <>
      {canManageArticles && (
        <Button variant="outline" onClick={() => setShowCategoriesModal(true)}>
          Gestionar categorías
        </Button>
      )}
      <Button variant="outline" onClick={() => setShowImportModal(true)}>
        Importar
      </Button>
      {/* Menú de verdad (clic, teclado, táctil), no uno que solo se abre al pasar el ratón. */}
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" disabled={isExporting} />}>
          {isExporting ? 'Exportando…' : 'Exportar'}
          <ChevronDown className="h-4 w-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40">
          <DropdownMenuItem onClick={exportToCSV}>Exportar a CSV</DropdownMenuItem>
          <DropdownMenuItem onClick={exportToExcel}>Exportar a Excel</DropdownMenuItem>
          <DropdownMenuItem onClick={exportToPDF}>Exportar a PDF</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {canManageArticles && (
        <button
          onClick={handleBackfillImages}
          disabled={!!backfillStatus}
          title="Busca en internet (Pexels) y asigna la primera imagen candidata a cada artículo sin imagen"
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line bg-transparent px-4 text-sm font-medium text-text-strong transition-colors hover:bg-surface-hover disabled:opacity-50"
        >
          <Sparkles className="h-4 w-4" />
          {backfillStatus?.running
            ? `Rellenando… ${backfillStatus.done}${backfillStatus.remaining >= 0 ? `/${backfillStatus.done + backfillStatus.remaining}` : ''}`
            : 'Rellenar imágenes'}
        </button>
      )}
      <Button onClick={handleCreate}>Crear artículo</Button>
    </>
  );

  return (
    <div className="w-full">
      <PageContainer>
        <PageHeader
          title="Artículos"
          subtitle={view === 'historico' ? 'Cambios de precio de compra, más recientes primero.' : 'Artículos que compras, con sus precios y su stock.'}
          actions={view === 'articulos' ? headerActions : undefined}
        />

        {canSeeHistory && (
          <SectionTabs
            label="Secciones de artículos"
            tabs={[
              { id: 'articulos', label: 'Artículos', icon: Package },
              { id: 'historico', label: 'Histórico de precios', icon: TrendingUp },
            ]}
            active={view}
            onChange={(next) =>
              router.replace(next === 'historico' ? '/dashboard/articulos?vista=historico' : '/dashboard/articulos', {
                scroll: false,
              })
            }
          />
        )}

        {view === 'historico' ? (
          <PriceHistoryPanel />
        ) : (
          <>
          {/* Chained Filters */}
          <div className="bg-surface-raised border border-line-soft shadow rounded-lg p-4 mb-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-text-default mb-1">Buscar</label>
                <div className="flex gap-2">
                  <input aria-label="Buscar artículos" type="text" value={searchTerm} onChange={(e) => handleSearchChange(e.target.value)} placeholder="Nombre, referencia o código" className="min-w-0 flex-1 px-3 py-2 bg-surface-raised text-text-strong border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring" />
                  <button
                    type="button"
                    onClick={() => setScanningBarcode(true)}
                    className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-line px-3 text-sm text-text-default hover:bg-surface-sunken focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <ScanBarcode aria-hidden className="h-4 w-4" />
                    Escanear
                  </button>
                </div>
                {scanningBarcode && (
                  <BarcodeScannerDialog
                    title="Buscar por código de barras"
                    description="Apunta al código de barras del envase."
                    onCode={handleBarcodeScanned}
                    onClose={() => setScanningBarcode(false)}
                  />
                )}
              </div>
              <button
                type="button"
                onClick={() => setMoreFiltersOpen((open) => !open)}
                aria-expanded={moreFiltersOpen}
                className="flex min-h-11 items-center justify-between rounded-md border border-line px-3 text-sm text-text-default md:hidden"
              >
                <span>
                  Filtros
                  {activeFilterCount > 0 && <span className="ml-1 text-text-muted">({activeFilterCount})</span>}
                </span>
                {moreFiltersOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              <div className={moreFiltersClass}>
                <label className="block text-sm font-medium text-text-default mb-1">Categoría</label>
                <select aria-label="Categoría" value={selectedParentCategory} onChange={(e) => { setSelectedParentCategory(e.target.value); setSelectedSubcategory(''); setPage(1); }} className="w-full px-3 py-2 bg-surface-raised text-text-strong border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring">
                  <option value="">Todas</option>
                  {tree.map((cat) => (<option key={cat.id} value={cat.id}>{cat.name}</option>))}
                </select>
              </div>
              <div className={moreFiltersClass}>
                <label className="block text-sm font-medium text-text-default mb-1">Subcategoría</label>
                <select aria-label="Subcategoría" value={selectedSubcategory} onChange={(e) => { setSelectedSubcategory(e.target.value); setPage(1); }} disabled={!selectedParentCategory} className="w-full px-3 py-2 bg-surface-raised text-text-strong border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring disabled:bg-surface-subtle disabled:text-text-muted">
                  <option value="">Todas</option>
                  {availableSubcategories.map((sub) => (<option key={sub.id} value={sub.id}>{sub.name}</option>))}
                </select>
              </div>
              <div className={moreFiltersClass}>
                <label className="block text-sm font-medium text-text-default mb-1">Proveedor</label>
                <select aria-label="Proveedor" value={selectedSupplier} onChange={(e) => { setSelectedSupplier(e.target.value); setPage(1); }} className="w-full px-3 py-2 bg-surface-raised text-text-strong border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring">
                  <option value="">Todos</option>
                  {suppliers.map((s) => (<option key={s.id} value={s.id}>{s.name}</option>))}
                </select>
              </div>
              <div className={moreFiltersClass}>
                <label className="block text-sm font-medium text-text-default mb-1">Filtrar por fecha</label>
                <select aria-label="Tipo de fecha" value={dateFilterType} onChange={(e) => { setDateFilterType(e.target.value as 'createdAt' | 'lastPurchaseDate'); setPage(1); }} className="w-full px-3 py-2 bg-surface-raised text-text-strong border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring">
                  <option value="createdAt">Registro</option>
                  <option value="lastPurchaseDate">Última compra</option>
                </select>
              </div>
              <div className={moreFiltersClass}>
                <label className="block text-sm font-medium text-text-default mb-1">Desde</label>
                <input aria-label="Fecha desde" type="date" value={startDate} onChange={(e) => { setStartDate(e.target.value); setPage(1); }} className="w-full px-3 py-2 bg-surface-raised text-text-strong border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring" />
              </div>
              <div className={moreFiltersClass}>
                <label className="block text-sm font-medium text-text-default mb-1">Hasta</label>
                <div className="flex gap-2">
                  <input aria-label="Fecha hasta" type="date" value={endDate} onChange={(e) => { setEndDate(e.target.value); setPage(1); }} className="w-full flex-1 px-3 py-2 bg-surface-raised text-text-strong border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring" />
                  {(startDate || endDate) && (
                    <button onClick={() => { setStartDate(''); setEndDate(''); setPage(1); }} className="px-2 bg-surface-subtle hover:bg-surface-hover text-text-soft rounded-md transition-colors" title="Limpiar fechas">
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
              <div className={`flex items-end ${moreFiltersClass}`}>
                <button
                  type="button"
                  disabled={
                    !searchTerm &&
                    !selectedParentCategory &&
                    !selectedSubcategory &&
                    !selectedSupplier &&
                    dateFilterType === 'createdAt' &&
                    !startDate &&
                    !endDate
                  }
                  onClick={() => {
                    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
                    setSearchTerm('');
                    setDebouncedSearch('');
                    setSelectedParentCategory('');
                    setSelectedSubcategory('');
                    setSelectedSupplier('');
                    setDateFilterType('createdAt');
                    setStartDate('');
                    setEndDate('');
                    setPage(1);
                  }}
                  className="w-full px-4 py-2 rounded-md border transition-all duration-200 flex items-center justify-center gap-2 h-[42px] font-medium text-sm select-none
                    disabled:opacity-40 disabled:cursor-not-allowed disabled:bg-surface-sunken disabled:text-text-muted disabled:border-line-soft
                    enabled:bg-surface-raised enabled:hover:bg-surface-sunken enabled:text-text-default enabled:border-line
                    enabled:cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                  Limpiar filtros
                </button>
              </div>
            </div>
          </div>

          <div className="mb-6">
            <PaginationControls
              variant="card"
              page={page}
              totalPages={totalPages}
              total={totalItems}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
              emptyLabel="Sin artículos"
            />
          </div>

          {/* Móvil: una tarjeta por artículo en vez de la tabla de 8 columnas. */}
          <ul className="space-y-2 lg:hidden" aria-label="Artículos">
            {productsLoading ? (
              <li className="p-4 text-center text-sm text-[var(--on-surface-variant)]">Cargando…</li>
            ) : products.length === 0 ? (
              <li className="p-4 text-center text-sm text-[var(--on-surface-variant)]">No hay artículos con estos filtros</li>
            ) : (
              products.map((product: Product) => (
                <li key={product.id}>
                  <button
                    type="button"
                    onClick={() => handleEdit(product)}
                    className="flex w-full items-center gap-3 rounded-lg border border-line-soft bg-surface-raised p-3 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
                  >
                    <ImageThumbnail imageUrl={product.imageUrl} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-[var(--on-surface)]">{product.name}</span>
                      <span className="block truncate text-xs text-[var(--on-surface-variant)]">
                        {getCategoryDisplay(product.categoryId)} · {product.supplier?.name || 'Sin proveedor'}
                      </span>
                      {!product.isActive && <span className="text-xs text-error">Desactivado</span>}
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-sm font-medium text-[var(--on-surface)]">
                        {formatRefPrice(getReferencePrice(product), product.referenceUnit)}
                      </span>
                      <span className="block text-xs text-[var(--on-surface-variant)]">
                        Precio compra {formatEuro(product.purchasePrice)}
                      </span>
                    </span>
                  </button>
                </li>
              ))
            )}
          </ul>

          {canManageArticles && products.some((p: Product) => selectedIds.has(p.id)) && (
            <BulkActionsBar
              selected={products.filter((p: Product) => selectedIds.has(p.id))}
              categories={allCategories}
              onClear={() => setSelectedIds(new Set())}
            />
          )}

          {/* Articles Table */}
          <div className={`${tableCardClass} hidden lg:block`}>
            <div className={tableScrollClass}>
              <table className={tableClass}>
                <thead className={theadClass}>
                  <tr>
                    {canManageArticles && (
                      <th className="w-8 py-3 pl-3 pr-0">
                        <input
                          type="checkbox"
                          aria-label="Seleccionar todos los artículos de esta página"
                          checked={products.length > 0 && products.every((p: Product) => selectedIds.has(p.id))}
                          onChange={(e) =>
                            setSelectedIds(e.target.checked ? new Set(products.map((p: Product) => p.id)) : new Set())
                          }
                          className="h-4 w-4"
                        />
                      </th>
                    )}
                    <th className="w-12 px-3 py-3"></th>
                    {renderSortableHeader('Nombre', 'name')}
                    {renderSortableHeader('Categoría', 'category', undefined, false, 'hidden xl:table-cell')}
                    {renderSortableHeader('Proveedor', 'supplier')}
                    {renderSortableHeader('Precio compra', 'purchasePrice', 'Lo que cobra el proveedor por el formato de compra')}
                    {renderSortableHeader('Precio limpio', 'realPrice', 'Coste por unidad ya limpia, después de la merma')}
                    {renderSortableHeader('Precio referencia', 'referencePrice', 'El precio que usan los escandallos', true)}
                    {renderSortableHeader('Última compra', 'lastPurchaseDate', undefined, false, 'hidden xl:table-cell')}
                    {renderSortableHeader('Estado', 'status')}
                    <th className={thActionsClass}>Acciones</th>
                  </tr>
                </thead>
                <tbody className={tbodyClass}>
                  {productsLoading ? (
                    <tr><td colSpan={canManageArticles ? 11 : 10} className="px-6 py-4 text-center text-[var(--on-surface-variant)]">Cargando…</td></tr>
                  ) : products.length === 0 ? (
                    <tr><td colSpan={canManageArticles ? 11 : 10} className="px-6 py-4 text-center text-[var(--on-surface-variant)]">No hay artículos</td></tr>
                  ) : (
                    products.map((product: Product) => {
                      // Nombre propio de la categoría del producto: la subcategoría
                      // si tiene padre, o la categoría raíz si no tiene subcategoría.
                      const productCatName = getCategoryDisplay(product.categoryId);
                      return (
                        <tr key={product.id} className={trHoverClass}>
                          {canManageArticles && (
                            <td className="py-2 pl-3 pr-0">
                              <input
                                type="checkbox"
                                aria-label={`Seleccionar ${product.name}`}
                                checked={selectedIds.has(product.id)}
                                onChange={(e) =>
                                  setSelectedIds((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) next.add(product.id);
                                    else next.delete(product.id);
                                    return next;
                                  })
                                }
                                className="h-4 w-4"
                              />
                            </td>
                          )}
                          <td className="px-2 py-2"><ImageThumbnail imageUrl={product.imageUrl} size={32} /></td>
                          <td className="px-3 py-3 max-w-[160px] xl:max-w-[190px]">
                            <div className="truncate text-sm font-medium text-[var(--on-surface)]" title={product.name}>{product.name}</div>
                          </td>
                          <td className="hidden xl:table-cell px-3 py-3 max-w-[160px] text-sm text-[var(--on-surface-variant)]">
                            <div className="truncate" title={productCatName}>{productCatName}</div>
                          </td>
                          <td className="px-3 py-3 max-w-[120px] xl:max-w-[140px] text-sm text-[var(--on-surface-variant)]">
                            <div className="truncate" title={product.supplier?.name || undefined}>{product.supplier?.name || '-'}</div>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-sm text-[var(--on-surface-variant)]">
                            {/* El porcentaje va debajo del precio: al lado ensanchaba la columna
                                y la tabla dejaba de caber en la caja de la página. */}
                            <span className="flex flex-col items-start gap-0.5">
                              {formatEuro(product.purchasePrice)}
                              <ProductPriceTrendBadge
                                current={product.purchasePrice}
                                currentUnitSize={product.unitSize}
                                discountPercentage={product.discountPercentage}
                                latestPriceChange={product.latestPriceChange ?? null}
                                productId={product.id}
                                productName={product.name}
                                supplierId={product.supplierId ?? undefined}
                                referenceUnit={product.referenceUnit}
                              />
                            </span>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-sm text-[var(--on-surface-variant)]">
                            {getRealPrice(product) !== null
                              ? formatRefPrice(getRealPrice(product)!, product.referenceUnit)
                              : <span className="text-[var(--outline)]">—</span>}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap bg-primary/5 text-sm font-semibold text-[var(--on-surface)]">{formatRefPrice(getReferencePrice(product), product.referenceUnit)}</td>
                          <td className="hidden xl:table-cell px-3 py-3 whitespace-nowrap text-sm">
                            {editingDateId === product.id ? (
                              <input aria-label="Fecha de la última compra"
                                type="date"
                                autoFocus
                                value={dateDraft}
                                onChange={(e) => setDateDraft(e.target.value)}
                                onBlur={() => commitDate(product)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') commitDate(product);
                                  if (e.key === 'Escape') setEditingDateId(null);
                                }}
                                className="px-2 py-1 bg-surface-raised text-text-strong border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() => startEditDate(product)}
                                title={
                                  product.purchaseDateSource === 'manual'
                                    ? 'Fecha editada manualmente. Clic para editar'
                                    : product.purchaseDateSource === 'albaran'
                                      ? 'Según último albarán. Clic para editar'
                                      : 'Sin compras registradas. Clic para fijar fecha manual'
                                }
                                className="inline-flex items-center gap-1 cursor-pointer hover:underline"
                              >
                                {/* Sin compras se dice tal cual: antes salía la fecha de alta en
                                    gris y se confundía con una compra. */}
                                {product.lastPurchaseDate ? (
                                  <span className="text-[var(--on-surface)]">
                                    {formatLastPurchaseDate(product.lastPurchaseDate)}
                                  </span>
                                ) : (
                                  <span className="text-[var(--on-surface-variant)]">Sin compras</span>
                                )}
                                {product.purchaseDateSource === 'manual' && (
                                  <Pencil aria-hidden className="h-3 w-3 text-primary" />
                                )}
                              </button>
                            )}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <button
                              onClick={() => handleToggleStatus(product)}
                              className={`min-h-6 px-2.5 inline-flex items-center text-xs font-semibold rounded-full cursor-pointer hover:opacity-85 active:scale-95 transition-[opacity,transform] duration-150 ${
                                product.isActive
                                  ? 'bg-success/10 text-success'
                                  : 'bg-error/10 text-error'
                              }`}
                            >
                              {product.isActive ? 'Activo' : 'Desactivado'}
                            </button>
                          </td>
                          <td className={tdActionsClass}>
                            <button
                              onClick={() => handleEdit(product)}
                              title="Editar artículo"
                              aria-label="Editar artículo"
                              className={`${actionButtonClass} border border-primary/30 bg-secondary-container/50 text-primary hover:bg-secondary-container/70`}
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            {productQRCodes.has(product.id) ? (
                              <>
                                <button
                                  onClick={() => handleDownloadQR(product.id)}
                                  disabled={qrLoading}
                                  title="Descargar código QR"
                                  aria-label="Descargar código QR"
                                  className={`${actionButtonClass} border border-primary/30 bg-secondary-container/50 text-primary hover:bg-secondary-container/70 disabled:opacity-50`}
                                >
                                  <Download className="h-4 w-4" />
                                </button>
                                <button
                                  onClick={() => handleDeleteQR(product.id, productQRCodes.get(product.id)?.qrCodeId)}
                                  disabled={qrLoading}
                                  title="Eliminar código QR"
                                  aria-label="Eliminar código QR"
                                  className={`${actionButtonClass} border border-error/30 bg-error/10 text-error hover:bg-error/10 dark:border-[var(--error)]/30 dark:bg-[var(--error)]/10 dark:text-[var(--error)] dark:hover:bg-[var(--error)]/20 disabled:opacity-50`}
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </>
                            ) : (
                              <button
                                onClick={() => handleGenerateQR(product)}
                                disabled={qrLoading}
                                title="Generar código QR"
                                aria-label="Generar código QR"
                                className={`${actionButtonClass} border border-primary/30 bg-secondary-container/50 text-primary hover:bg-secondary-container/70 disabled:opacity-50`}
                              >
                                <QrCode className="h-4 w-4" />
                              </button>
                            )}
                            <button
                              onClick={() => handleDelete(product)}
                              title="Eliminar artículo"
                              aria-label="Eliminar artículo"
                              className={`${actionButtonClass} border border-error/30 bg-error/10 text-error hover:bg-error/10 dark:border-[var(--error)]/30 dark:bg-[var(--error)]/10 dark:text-[var(--error)] dark:hover:bg-[var(--error)]/20`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <PaginationControls
              page={page}
              totalPages={totalPages}
              total={totalItems}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
              emptyLabel="Sin artículos"
            />
          </div>
          </>
        )}
      </PageContainer>

      <ArticuloModal
        isOpen={showModal || !!deepLinkProduct}
        onClose={handleCloseModal}
        article={selectedProduct ?? deepLinkProduct}
        tree={tree}
        suppliers={suppliers}
        initialTab={!selectedProduct && deepLinkProduct ? (deepLinkTab ?? undefined) : undefined}
      />

      <CategoriesManagementModal
        isOpen={showCategoriesModal}
        onClose={() => setShowCategoriesModal(false)}
        context="articles"
      />

      <ImportModal
        isOpen={showImportModal}
        onClose={() => { setShowImportModal(false); refetch(); }}
      />
    </div>
  );
}

/** Tarjeta de contexto para el diálogo de borrado: ancla la confirmación al artículo real. */
function ArticleContextCard({ product }: { product: Product }) {
  const refPrice = formatRefPrice(getReferencePrice(product), product.referenceUnit);
  const meta = [product.category?.name, refPrice].filter(Boolean).join(' · ');

  return (
    <div className="flex items-center gap-3 rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-3">
      <ImageThumbnail imageUrl={product.imageUrl} size={44} className="rounded-xl" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-[var(--on-surface)]">{product.name}</p>
        {meta && <p className="truncate text-xs text-[var(--on-surface-variant)]">{meta}</p>}
      </div>
    </div>
  );
}

/** Botón «i» de una cabecera: explica la columna con un toque o con el teclado. */
function ColumnHint({ label, hint }: { label: string; hint: string }) {
  return (
    <Popover>
      <PopoverTrigger
        aria-label={`Qué es ${label.toLowerCase()}`}
        className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-[var(--on-surface-variant)] hover:bg-[var(--surface-container-high)] hover:text-[var(--on-surface)]"
      >
        <Info className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent className="w-64 text-sm font-normal normal-case tracking-normal">{hint}</PopoverContent>
    </Popover>
  );
}
