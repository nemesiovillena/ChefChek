'use client';

import { PageLoading, PageError } from '@/components/shared/page-states';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useAuth } from '@/contexts/auth.context';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { CUINER_ROLES } from '@/lib/cuiner-types';
import { useNotification } from '@/components/notification-system';
import { useConfirm } from '@/contexts/confirm.context';
import {
  useRecipes,
  useRecipeInitials,
  useRecipeOptions,
  Recipe,
  useCreateRecipe,
  useUpdateRecipe,
  useDeleteRecipe,
  useDismissRecipeDuplicate,
  useUploadRecipeImage,
  RecipeIngredient,
} from '@/hooks/use-recipes';
import { processImageForUpload } from '@/lib/image-processing';
import { AlphabetFilterBar, nameStartsWithLetter } from '@/components/alphabet-filter-bar';

type SubRecipeRow = { subRecipeId: string; quantity: number; unit: string; note?: string };

// Unidades de ingrediente/sub-receta con peso conocido, convertidas a gramos
// (densidad=1 para l/ml/cl — misma convención que calculateSubRecipeCost en
// backend). "units"/"raciones" no tienen peso conocido en el sistema.
const KNOWN_WEIGHT_UNIT_FACTORS: Record<string, number> = { kg: 1000, g: 1, l: 1000, ml: 1, cl: 10 };
import ElaborationStepEditor, {
  ElaborationStep,
  parseSteps,
  serializeSteps,
} from './components/elaboration-step-editor';
import ProductCombobox from './components/product-combobox';
import SubRecipeCombobox from './components/sub-recipe-combobox';
import RecipeCostModal from './components/recipe-cost-modal';
import RecipeVisualView from './components/recipe-visual-view';
import RecipeCaptureNotes from './components/recipe-capture-notes';
import RecipeDuplicateDialog from './components/recipe-duplicate-dialog';
import RecipeArticleWasteNotice, {
  ArticleWasteChangeList,
  findArticleWasteChanges,
} from './components/recipe-article-waste-notice';
import RecipeRemovedAllergensNotice, {
  findRemovedIngredientAllergens,
  type KnownIngredientAllergens,
} from './components/recipe-removed-allergens-notice';
import ImagePicker from '@/components/image-picker';
import ConservationFieldset from '@/components/conservation-fieldset';
import { useInvalidateQueries, useApiQuery } from '@/hooks/use-api';
import { ChevronUp, ChevronDown, RotateCcw, BookOpen, FileText, Calculator, Pencil, Trash2, Plus, ListChecks, Layers, Check, X, Eye, Tag, Link2, Link2Off, Copy } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { useCategories, Category } from '@/hooks/use-categories';
import { useAllergens } from '@/hooks/use-allergens';
import { useRecipeNameCheck } from '@/hooks/use-recipe-name-check';
import AllergenBadge from '@/components/shared/allergen-badge';
import AllergenIcon from '@/components/shared/allergen-icon';
import apiClient from '@/lib/api-client';
import { formatEuro } from '@/lib/utils';
import { CategoriesManagementModal } from '@/components/shared/categories-management-modal';
import PaginationControls from '@/components/shared/pagination-controls';
import PageContainer from '@/components/shared/page-container';
import PageHeader from '@/components/shared/page-header';
import { useSectionAccess } from '@/features/modules/hooks/use-section-access';
import { useModules } from '@/features/modules/hooks/use-modules';
import {
  tableCardClass, tableScrollClass, tableClass, theadClass, thBaseClass, thSortableClass, thActionsClass,
  tbodyClass, trHoverClass, tdBaseClass, tdActionsClass, actionButtonClass,
} from '@/components/shared/data-table-classes';

export const dynamic = 'force-dynamic';

// Estilos Material 3 compartidos del modal de receta. Los tokens viven en
// globals.css y .dark los redefine, por eso no hace falta variante dark:.
const m3InputBase =
  'px-3 py-2 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] text-[var(--on-surface)] focus:outline-none focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/30 transition-colors';
const m3Field = `mt-1 block w-full text-sm placeholder:text-[var(--on-surface-variant)] ${m3InputBase}`;
const m3Label = 'block text-sm font-medium text-[var(--on-surface)]';
const RECIPE_TABS = [
  { id: 'general', label: 'General' },
  { id: 'elaboracion', label: 'Elaboración' },
  { id: 'clasificacion', label: 'Clasificación' },
] as const;

const EMPTY_RECIPE_FORM = {
  name: '',
  description: '',
  // Recipe.notes: ingredientes pendientes de una receta capturada.
  notes: '',
  portions: '1',
  portionSize: '',
  totalYieldWeight: '',
  preparationTimeMinutes: '',
  cookingTimeMinutes: '',
  shelfLifeDays: '',
  shelfLifeFrozenDays: '',
  storageCondition: '',
  storageTempMin: '',
  storageTempMax: '',
};

/** '' → undefined; número válido → número; en otro caso undefined. Para el
 * payload de conservación de la etiqueta (todos los campos opcionales). */
const numOrUndef = (s: string): number | undefined => {
  if (s.trim() === '') return undefined;
  const n = parseFloat(s.replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
};

// Rendimiento de receta. Invariante: pesoTotalElaborado (g) = raciones × pesoRación (g).
const parsePositive = (s: string): number => {
  const n = parseFloat(String(s).replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
// Redondeo a 2 decimales: evita arrastre de coma flotante al recalcular campos.
const round2 = (n: number): number => Math.round(n * 100) / 100;
// Peso en g hasta 1 kg; a partir de ahí en kg con hasta 2 decimales (1,25 kg).
const formatIngredientsWeight = (grams: number): string =>
  grams >= 1000
    ? `${(grams / 1000).toLocaleString('es-ES', { maximumFractionDigits: 2 })} kg`
    : `${grams.toLocaleString('es-ES', { maximumFractionDigits: 2 })} g`;
// Raciones / gramos con hasta 2 decimales y sin ceros de relleno.
const fmtYield = (n: number | null | undefined): string =>
  n == null ? '—' : String(Number(n.toFixed(2)));
const sanitizeDecimal = (v: string): string =>
  v.replace(',', '.').replace(/[^\d.]/g, '');

/**
 * Unidad del desplegable de ingredientes (kg, g, l, ml, units) que corresponde a
 * la unidad de referencia del artículo («kilo», «litro», «unidad»…).
 */
function ingredientUnitFor(referenceUnit?: string): string | undefined {
  const u = (referenceUnit ?? '').trim().toLowerCase();
  if (['kg', 'kilo', 'kilos', 'kilogramo', 'kilogramos'].includes(u)) return 'kg';
  if (['g', 'gr', 'gramo', 'gramos'].includes(u)) return 'g';
  if (['l', 'lt', 'litro', 'litros'].includes(u)) return 'l';
  if (['ml', 'mililitro', 'mililitros'].includes(u)) return 'ml';
  if (['units', 'ud', 'uds', 'u', 'unidad', 'unidades'].includes(u)) return 'units';
  return undefined;
}

export default function RecipesPage() {
  const { isLoading, isAuthenticated, user } = useAuth();
  const router = useRouter();
  const addNotification = useNotification();
  const confirm = useConfirm();

  const { data: categoriesData } = useCategories("recipes");
  const categories: Category[] = Array.isArray(categoriesData) ? categoriesData : [];

  // Catálogo de alérgenos para resolver ids → {nombre, icono} en la tabla.
  const { allergens: allergenCatalog } = useAllergens();
  const allergenById = useMemo(
    () => new Map(allergenCatalog.map((a) => [a.id, a] as const)),
    [allergenCatalog],
  );

  const createRecipeMutation = useCreateRecipe();
  const updateRecipeMutation = useUpdateRecipe();
  const deleteRecipeMutation = useDeleteRecipe();
  const dismissDuplicateMutation = useDismissRecipeDuplicate();
  const uploadRecipeImageMutation = useUploadRecipeImage();
  const invalidateQueries = useInvalidateQueries();
  const [isUploadingRecipeImage, setIsUploadingRecipeImage] = useState(false);

  // Per-role Recetas sub-capabilities. Absence ⇒ allowed (ADMIN+ always true).
  const { canSee } = useSectionAccess();
  const { isEnabled } = useModules();
  const canViewCost = canSee('recipes.cost');
  const canViewFicha = canSee('recipes.ficha');
  const canEditRecipes = canSee('recipes.edit');
  const canViewDrinks = canSee('recipes.drinks');
  const canLabel = isEnabled('etiquetado') && canSee('etiquetado.emit');
  // Chivato «enlazada a Cuiner» junto al Estado: solo si el local usa Cuiner.
  const showCuinerLink = isEnabled('cuiner');
  const canOpenCuiner = !!user && CUINER_ROLES.includes(user.role);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [showCostModal, setShowCostModal] = useState(false);
  const [showCategoriesModal, setShowCategoriesModal] = useState(false);
  const [visualViewRecipe, setVisualViewRecipe] = useState<Recipe | null>(null);
  const [activeTab, setActiveTab] = useState<'general' | 'elaboracion' | 'clasificacion'>('general');
  // Formulario tal como estaba al abrirlo (ver requestCloseForm)
  const [formBaseline, setFormBaseline] = useState<string | null>(null);

  // Deep link ?recipe=<id> (p.ej. botón "Abrir receta" del asistente IA):
  // fetchea la receta y abre su vista visual. Derivado en render (sin efecto):
  // el param manda mientras esté en la URL y se limpia al cerrar la vista.
  const searchParams = useSearchParams();
  const deepLinkRecipeId = searchParams.get('recipe');
  const { data: deepLinkRecipe, error: deepLinkError } = useApiQuery<Recipe>(
    ['recipes', deepLinkRecipeId ?? 'deep-link'],
    `/v1/recipes/${deepLinkRecipeId ?? ''}`,
    { enabled: !!deepLinkRecipeId },
  );
  const deepLinkViewRecipe =
    deepLinkRecipeId && deepLinkRecipe?.id === deepLinkRecipeId
      ? deepLinkRecipe
      : null;
  // ?recipe=<id>&edit=1 (p.ej. tras pasar una captura a Recetas): en vez de
  // la vista visual abre el modal de edición, una sola vez por receta.
  const wantsEditLink = searchParams.get('edit') === '1' && canEditRecipes;
  const [openedEditLinkId, setOpenedEditLinkId] = useState<string | null>(null);
  const clearEditLink = () => {
    if (wantsEditLink) router.replace('/dashboard/recipes');
  };
  // ?recipe=<id>&view=cost (p.ej. Gestión › Menú engineering): abre el modal
  // «Costo» de la receta en vez de la vista visual. Sin permiso de costes,
  // cae en la vista visual normal.
  const wantsCostLink = searchParams.get('view') === 'cost' && canViewCost;
  const closeCostLink = () => router.replace('/dashboard/recipes');
  // Vista activa: deep link si lo hay, si no la abierta con un click en la tabla
  const activeVisualRecipe = (wantsEditLink || wantsCostLink ? null : deepLinkViewRecipe) ?? visualViewRecipe;
  const closeVisualView = () => {
    setVisualViewRecipe(null);
    if (deepLinkViewRecipe) router.replace('/dashboard/recipes');
  };

  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [selectedCategory, setSelectedCategory] = useState('');
  // Abecedario táctil (monitor de cocina sin teclado): primera letra del nombre.
  const [selectedLetter, setSelectedLetter] = useState('');
  // Pestañas Comida / Bebidas. Sin permiso de bebidas siempre es comida.
  const [kind, setKind] = useState<'food' | 'drink'>('food');
  const [isDrink, setIsDrink] = useState(false);
  const [sortField, setSortField] = useState<'name' | 'category' | 'costPerUnit'>('name');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [selectedAllergenIds, setSelectedAllergenIds] = useState<number[]>([]);
  // Artículos que han pasado por el formulario, para avisar si se quita uno
  // cuyo alérgeno sigue marcado.
  const [knownIngredientAllergens, setKnownIngredientAllergens] = useState<Map<string, KnownIngredientAllergens>>(new Map());
  const [recipeToDuplicate, setRecipeToDuplicate] = useState<Recipe | null>(null);
  const [generatingSheetId, setGeneratingSheetId] = useState<string | null>(null);

  // Paginación server-side
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const handleSearchChange = (value: string) => {
    setSearchTerm(value);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      setDebouncedSearch(value);
      setPage(1);
    }, 300);
  };

  // "category"/"costPerUnit" son calculados en cliente (primera categoría
  // alfabética, coste en vivo) — el backend solo ordena por columnas reales
  // (name/createdAt). Para esos dos, se pide la página en orden base por
  // nombre y se reordena en cliente SOLO dentro de la página visible.
  const { data: recipesData, error: recipesError, refetch } = useRecipes({
    search: debouncedSearch || undefined,
    category: selectedCategory || undefined,
    kind: canViewDrinks ? kind : 'food',
    letter: selectedLetter || undefined,
    sortBy: 'name',
    sortOrder: sortField === 'name' ? sortDirection : 'asc',
    page,
    pageSize,
  });
  // Mismos filtros que el listado salvo la letra: qué letras tienen recetas.
  const { data: availableLetters } = useRecipeInitials({
    search: debouncedSearch || undefined,
    category: selectedCategory || undefined,
    kind: canViewDrinks ? kind : 'food',
  });
  const recipes: Recipe[] = useMemo(() => recipesData?.data ?? [], [recipesData]);
  const totalItems = recipesData?.total ?? 0;
  const totalPages = recipesData?.totalPages ?? 1;

  // Picker de sub-recetas: necesita TODAS las recetas activas, no solo la
  // página visible del listado principal (ya paginado).
  const { data: recipeOptions } = useRecipeOptions();
  const allActiveRecipeOptions = recipeOptions ?? [];

  // Clave de ordenación por categoría: la primera alfabéticamente; sin categoría queda vacía
  const firstCategoryName = (recipe: Recipe): string =>
    recipe.categories
      ?.map((c) => c.categoryName)
      .sort((a, b) => a.localeCompare(b, 'es'))[0] ?? '';

  const costPerPortionOf = (recipe: Recipe): number =>
    recipe.costBreakdown?.costPerPortion ??
    (recipe.portions > 0 ? recipe.totalCost / recipe.portions : recipe.totalCost);

  // "name" ya viene ordenado del servidor (todo el dataset). "category" y
  // "costPerUnit" son calculados, así que solo reordenan la página visible
  // — limitación conocida y aceptada (ver plan de paginación de recetas).
  const sortedRecipes = useMemo(() => {
    if (sortField === 'name') return recipes;
    const dir = sortDirection === 'asc' ? 1 : -1;
    return [...recipes].sort((a, b) => {
      if (sortField === 'category') {
        const catA = firstCategoryName(a);
        const catB = firstCategoryName(b);
        // Las recetas sin categoría van siempre al final; empates se resuelven por nombre
        if (!catA && !catB) return a.name.localeCompare(b.name, 'es');
        if (!catA) return 1;
        if (!catB) return -1;
        return (catA.localeCompare(catB, 'es') || a.name.localeCompare(b.name, 'es')) * dir;
      }
      return (costPerPortionOf(a) - costPerPortionOf(b)) * dir;
    });
  }, [recipes, sortField, sortDirection]);

  // Vista móvil (< md): solo lectura, sin recetas desactivadas — el toggle
  // de estado y las demás acciones quedan reservadas a iPad/desktop.
  const mobileVisibleRecipes = useMemo(
    () => sortedRecipes.filter((recipe) => recipe.isActive !== false),
    [sortedRecipes],
  );

  const [formData, setFormData] = useState(EMPTY_RECIPE_FORM);

  // Aviso advisory de duplicados por nombre (no bloquea). Al editar excluye la propia receta.
  const { matches: rawDuplicateRecipeNameMatches } = useRecipeNameCheck(formData.name, selectedRecipe?.id);
  // Descartes locales inmediatos: el backend ya no volverá a devolver estos
  // ids (persistido vía dismissDuplicateMutation), pero el hook de arriba no
  // refetchea solo al pulsar la X, así que se filtran aquí también.
  const [dismissedRecipeMatchIds, setDismissedRecipeMatchIds] = useState<Set<string>>(new Set());
  const duplicateRecipeNameMatches = rawDuplicateRecipeNameMatches.filter((m) => !dismissedRecipeMatchIds.has(m.id));

  const handleDismissRecipeDuplicate = (matchId: string) => {
    setDismissedRecipeMatchIds((prev) => new Set(prev).add(matchId));
    if (selectedRecipe?.id) {
      dismissDuplicateMutation.mutate({ recipeId: selectedRecipe.id, dismissedRecipeId: matchId });
    }
  };

  const [elaborationSteps, setElaborationSteps] = useState<ElaborationStep[]>(() => parseSteps(null));

  const [ingredients, setIngredients] = useState<RecipeIngredient[]>([
    { productId: '', productName: '', quantity: 0, unit: 'kg' },
  ]);

  const [subRecipes, setSubRecipes] = useState<SubRecipeRow[]>([]);
  const [recipeImageUrl, setRecipeImageUrl] = useState('');

  // Peso total de los ingredientes en kg. Solo suma unidades de masa (kg/g);
  // l/ml y "unidades" no tienen un peso definido y se excluyen del total.
  const totalIngredientsWeightKg = useMemo(() => {
    return ingredients.reduce((total, ingredient) => {
      if (ingredient.unit === 'kg') return total + (ingredient.quantity || 0);
      if (ingredient.unit === 'g') return total + (ingredient.quantity || 0) / 1000;
      return total;
    }, 0);
  }, [ingredients]);

  // Estimación del peso total elaborado (g) a partir de ingredientes y
  // sub-recetas con unidad de peso/volumen conocida (kg/l ×1000, cl ×10,
  // g/ml ×1, densidad=1 — misma convención que calculateSubRecipeCost en
  // backend). Ingredientes/sub-recetas en "unidades" o "raciones" no tienen
  // un peso conocido en el sistema y quedan fuera (se avisa con
  // hasUnknownWeightItems). Se usa como sugerencia/fallback de "Peso total
  // elaborado" cuando el usuario no ha puesto un valor a mano.
  const estimatedYieldWeight = useMemo(() => {
    let grams = 0;
    let hasUnknownWeightItems = false;
    [...ingredients, ...subRecipes].forEach((row) => {
      if (!row.quantity) return;
      const factor = KNOWN_WEIGHT_UNIT_FACTORS[row.unit];
      if (factor != null) {
        grams += row.quantity * factor;
      } else {
        hasUnknownWeightItems = true;
      }
    });
    return { grams: Math.round(grams * 100) / 100, hasUnknownWeightItems };
  }, [ingredients, subRecipes]);

  // Los 3 campos de rendimiento se mantienen coherentes (T = R × P):
  // - Editar peso ración → raciones = redondeo(pesoTotal / pesoRación) a entero
  //   (no hay medias raciones al partir un peso); el peso total se reajusta al
  //   entero de raciones y el peso ración se respeta tal cual se escribió.
  // - Editar raciones → recalcula peso ración, peso total fijo. Admite decimales
  //   cuando el usuario los teclea directamente.
  // - Editar peso total → recalcula peso ración, raciones fijas.
  const handleYieldChange = (
    field: 'totalYieldWeight' | 'portions' | 'portionSize',
    raw: string,
  ) => {
    const v = sanitizeDecimal(raw);
    setFormData((f) => {
      const next = { ...f, [field]: v };
      const typedT = parsePositive(field === 'totalYieldWeight' ? v : f.totalYieldWeight);
      // Peso total vacío → se usa el estimado por ingredientes (el que se ve en
      // gris) como peso total real, para que raciones/peso ración se calculen ya.
      const T = typedT || (field === 'totalYieldWeight' ? 0 : estimatedYieldWeight.grams);
      const R = parsePositive(field === 'portions' ? v : f.portions);
      const P = parsePositive(field === 'portionSize' ? v : f.portionSize);
      if (field === 'portionSize') {
        if (T > 0 && P > 0) {
          const raciones = Math.max(1, Math.round(T / P));
          next.portions = String(raciones);
          next.totalYieldWeight = String(round2(raciones * P));
        }
      } else if (T > 0 && R > 0) {
        // field === 'portions' o 'totalYieldWeight'
        next.portionSize = String(round2(T / R));
        if (!typedT) next.totalYieldWeight = String(T);
      }
      return next;
    });
  };

  // Peso total elaborado (g) que se guardará con el formulario tal como está.
  // Rendimiento: trío coherente (T = R × P); si el usuario no ha puesto peso
  // ni peso/ración a mano, se usa el estimado por ingredientes como último
  // recurso antes de dejarlo en 0 ("sin especificar").
  const formYieldWeight = useMemo(() => {
    const raciones = parsePositive(formData.portions) || 1;
    const pesoRacion = parsePositive(formData.portionSize);
    return (
      parsePositive(formData.totalYieldWeight) ||
      (pesoRacion > 0 ? round2(raciones * pesoRacion) : 0) ||
      estimatedYieldWeight.grams
    );
  }, [formData.portions, formData.portionSize, formData.totalYieldWeight, estimatedYieldWeight.grams]);

  // Precio de referencia €/kg-L, para que al usar la receta como sub-receta
  // se vea de un vistazo: coste total guardado ÷ peso del formulario × 1000.
  // El peso sigue lo que se escribe; el coste se recalcula al guardar (los
  // precios de los artículos viven en el backend). Solo para una receta ya
  // guardada (selectedRecipe); sin peso no hay €/kg que mostrar.
  const referencePricePerKgOrL = useMemo(() => {
    if (!selectedRecipe || formYieldWeight <= 0) return null;
    const totalCost = selectedRecipe.costBreakdown?.totalCost ?? selectedRecipe.totalCost;
    if (!totalCost) return null;
    return (totalCost / formYieldWeight) * 1000;
  }, [selectedRecipe, formYieldWeight]);

  // Handle authentication redirect in useEffect, not in render
  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isLoading, isAuthenticated, router]);

  // Don't render anything if not authenticated or loading
  if (!isAuthenticated || isLoading) {
    return (
      <PageLoading label="Cargando recetas…" />
    );
  }

  if (recipesError) {
    return (
      <PageError title="No se pudieron cargar las recetas" detail={recipesError.message} onRetry={() => void refetch()} />
    );
  }

  const handleDelete = async (id: string, name: string) => {
    const ok = await confirm({
      title: 'Eliminar receta',
      description: `«${name}» irá a la Papelera, desde donde se puede recuperar.`,
      confirmText: 'Eliminar',
      variant: 'destructive',
    });
    if (!ok) return;
    try {
      await deleteRecipeMutation.mutateAsync(id);
      addNotification({
        type: 'success',
        title: 'Receta eliminada',
        message: `"${name}" se ha eliminado correctamente.`,
      });
      refetch();
    } catch (error: unknown) {
      addNotification({
        type: 'error',
        title: 'No se pudo eliminar',
        message: error instanceof Error ? error.message : 'Error al eliminar receta',
      });
    }
  };

  const handleToggleStatus = async (recipe: Recipe) => {
    try {
      await updateRecipeMutation.mutateAsync({ id: recipe.id, isActive: !recipe.isActive });
      addNotification({
        type: 'success',
        title: 'Estado actualizado',
        message: `La receta "${recipe.name}" ha sido ${!recipe.isActive ? 'activada' : 'desactivada'}`,
      });
      refetch();
    } catch (error: unknown) {
      addNotification({
        type: 'error',
        title: 'Error',
        message: error instanceof Error ? error.message : 'Error al cambiar el estado de la receta',
      });
    }
  };

  const handleViewCost = (recipe: Recipe) => {
    setSelectedRecipe(recipe);
    setShowCostModal(true);
  };

  // Genera un PDF de /v1/technical-sheets/generate y lo abre en pestaña nueva
  // con el visor nativo del navegador (zoom/imprimir/descargar sin UI propia).
  // La pestaña se abre SÍNCRONAMENTE dentro del gesto del usuario: iOS Safari
  // bloquea window.open llamado tras un await (el gesto ya se consumió) y el
  // bloqueo es silencioso. Se abre vacía, muestra "Generando…" y navega al
  // blob cuando la respuesta llega.
  const openGeneratedPdf = async (
    recipe: Recipe,
    extraOptions: Record<string, unknown>,
    errorMessage: string,
  ) => {
    const win = window.open('', '_blank');
    if (!win) {
      addNotification({
        type: 'error',
        title: 'Ventana bloqueada',
        message: 'El navegador bloqueó la ventana emergente. Permite popups para este sitio e inténtalo de nuevo.',
      });
      return;
    }
    win.document.write(
      '<!doctype html><html><head><title>Generando PDF…</title></head>'
      + '<body style="font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;color:#666">Generando PDF…</body></html>',
    );
    setGeneratingSheetId(recipe.id);
    try {
      const response = await apiClient.post(
        '/v1/technical-sheets/generate',
        { recipeId: recipe.id, ...extraOptions },
        { responseType: 'blob' },
      );
      const url = URL.createObjectURL(
        new Blob([response.data], { type: 'application/pdf' }),
      );
      win.location.href = url;
      // El visor ya cargó el blob; liberar la URL pasado un margen amplio
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      win.close();
      addNotification({ type: 'error', title: 'Error', message: errorMessage });
    } finally {
      setGeneratingSheetId(null);
    }
  };

  const handleViewSheet = (recipe: Recipe) =>
    openGeneratedPdf(
      recipe,
      { includeAllergens: true, includeCosts: true },
      'No se pudo generar la ficha técnica',
    );

  // "Receta" imprimible: solo nombre+descripción, ingredientes y elaboración
  // (utensilios/tiempo/temperatura) — sin costes ni alérgenos.
  const handleViewRecipeCard = (recipe: Recipe) =>
    openGeneratedPdf(
      recipe,
      { recipeCardOnly: true },
      'No se pudo generar la receta',
    );

  const handleAddIngredient = () => {
    setIngredients([...ingredients, { productId: '', productName: '', quantity: 0, unit: 'kg' }]);
  };

  const handleRemoveIngredient = (index: number) => {
    setIngredients(ingredients.filter((_, i) => i !== index));
  };

  const handleIngredientChange = (index: number, field: keyof RecipeIngredient, value: string | number | null | undefined) => {
    const newIngredients = [...ingredients];
    newIngredients[index] = { ...newIngredients[index], [field]: value };
    setIngredients(newIngredients);
  };

  // Selección de ingrediente desde el combobox (búsqueda server-side). Recibe el
  // producto completo para resolver nombre y alérgenos sin el listado en cliente.
  const handleProductSelect = (
    index: number,
    product: { id: string; name: string; referenceUnit?: string; allergens?: number[]; wastePercentage?: number },
  ) => {
    const hasArticleWaste = (product.wastePercentage ?? 0) > 0;
    const newIngredients = [...ingredients];
    newIngredients[index] = {
      ...newIngredients[index],
      productId: product.id,
      productName: product.name,
      // La línea toma la unidad en que se cuenta el artículo (leche → l), en vez
      // de quedarse en kg. Si no se reconoce, se deja la que hubiera.
      unit: ingredientUnitFor(product.referenceUnit) ?? newIngredients[index].unit,
      hasArticleWaste,
      wastePercentage: product.wastePercentage,
      // Con merma en el artículo el campo la muestra sin marcarla como cambio.
      // Si el artículo no trae ninguna, se deja lo que hubiera escrito el
      // usuario (al guardar se graba en el artículo).
      wastePercentageOverride: hasArticleWaste
        ? undefined
        : newIngredients[index].wastePercentageOverride,
    };
    setIngredients(newIngredients);
    setKnownIngredientAllergens((prev) =>
      new Map(prev).set(product.id, { name: product.name, allergens: product.allergens ?? [] }),
    );
    if (product.allergens?.length) {
      setSelectedAllergenIds((prev) => Array.from(new Set([...prev, ...product.allergens!])));
    }
  };

  const handleAddSubRecipe = () => {
    setSubRecipes([...subRecipes, { subRecipeId: '', quantity: 0, unit: 'raciones' }]);
  };

  const handleRemoveSubRecipe = (index: number) => {
    setSubRecipes(subRecipes.filter((_, i) => i !== index));
  };

  const handleSubRecipeChange = (index: number, field: keyof SubRecipeRow, value: string | number) => {
    const updated = [...subRecipes];
    updated[index] = { ...updated[index], [field]: value };
    setSubRecipes(updated);
  };

  const handleRecipeImageUpload = async (file: File) => {
    setIsUploadingRecipeImage(true);
    try {
      // 1600px: foto de plato a pantalla completa, no un avatar — necesita
      // más resolución que los 512px de processImageForUpload por defecto.
      const processed = await processImageForUpload(file, 1600);
      if (processed.size > 4 * 1024 * 1024) {
        addNotification({ type: 'error', title: 'Error', message: 'El archivo no puede superar los 4 MB' });
        return;
      }
      const form = new FormData();
      form.append('file', processed);
      const result = await uploadRecipeImageMutation.mutateAsync(form);
      setRecipeImageUrl(result.imageUrl);
    } catch (error) {
      addNotification({
        type: 'error',
        title: 'Error',
        message: error instanceof Error ? error.message : 'Error al subir la foto',
      });
    } finally {
      setIsUploadingRecipeImage(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    // El nombre es requerido: si se envía desde otra pestaña, volvemos a General
    // para que el navegador dispare la validación nativa del campo.
    if (!formData.name.trim()) {
      setActiveTab('general');
      return;
    }

    // Cambiar aquí la merma la cambia en el artículo y mueve el coste de todas
    // sus recetas: se pide confirmarlo con la lista delante.
    const wasteChanges = findArticleWasteChanges(ingredients);
    if (wasteChanges.length > 0) {
      const ok = await confirm({
        title: wasteChanges.length === 1 ? 'Cambiar la merma del artículo' : 'Cambiar la merma de los artículos',
        variant: 'warning',
        description: 'La merma es del artículo: el cambio vale para todas las recetas que lo usan y recalcula su coste.',
        confirmText: 'Guardar y cambiar la merma',
        cancelText: 'Volver a la receta',
        children: <ArticleWasteChangeList changes={wasteChanges} />,
      });
      if (!ok) return;
    }

    const filledSteps = elaborationSteps.filter((s) => s.description.trim());

    // Rendimiento: se envía el trío ya coherente (ver formYieldWeight). El
    // backend usa totalYieldWeight como ancla y deriva portionSize = T / portions.
    const raciones = parsePositive(formData.portions) || 1;
    const pesoRacion = parsePositive(formData.portionSize);
    const pesoTotal = formYieldWeight;

    const recipeData = {
      name: formData.name,
      description: formData.description || undefined,
      // Vacío en una receta que tenía pendientes = ya están completados → null
      // explícito para borrarlos (undefined = "no tocar", ver update()).
      notes: formData.notes.trim() || (selectedRecipe?.notes ? null : undefined),
      elaboration: filledSteps.length > 0 ? serializeSteps(filledSteps) : undefined,
      // '' + receta que ya tenía imagen = el usuario la quitó → null explícito
      // para que el backend la borre (undefined = "no tocar", ver update()).
      imageUrl: recipeImageUrl || (selectedRecipe?.imageUrl ? null : undefined),
      portions: raciones,
      portionSize: pesoRacion,
      totalYieldWeight: pesoTotal,
      preparationTimeMinutes: numOrUndef(formData.preparationTimeMinutes),
      cookingTimeMinutes: numOrUndef(formData.cookingTimeMinutes),
      ingredients: ingredients
        .filter((ing) => ing.productId && ing.quantity > 0)
        .map((ing) => ({
          productId: ing.productId,
          productName: ing.productName,
          quantity: ing.quantity,
          unit: ing.unit,
          wastePercentageOverride: ing.wastePercentageOverride ?? undefined,
          note: ing.note?.trim() || undefined,
        })),
      subRecipes: subRecipes
        .filter((s) => s.subRecipeId && s.quantity > 0)
        .map((s) => ({ ...s, note: s.note?.trim() || undefined })),
      categoryIds: selectedCategoryIds,
      allergens: selectedAllergenIds,
      isDrink,
      shelfLifeDays: numOrUndef(formData.shelfLifeDays),
      shelfLifeFrozenDays: numOrUndef(formData.shelfLifeFrozenDays),
      storageCondition: formData.storageCondition || undefined,
      storageTempMin: numOrUndef(formData.storageTempMin),
      storageTempMax: numOrUndef(formData.storageTempMax),
    };

    try {
      if (selectedRecipe) {
        await updateRecipeMutation.mutateAsync({ id: selectedRecipe.id, ...recipeData });
        // ['products']: la merma escrita en la receta se guarda en el artículo.
        invalidateQueries([['recipe-cost', selectedRecipe.id], ['recipe-options'], ['products']]);
        addNotification({
          type: 'success',
          title: 'Receta actualizada',
          message: 'Receta actualizada correctamente',
        });
      } else {
        const createdRecipe = await createRecipeMutation.mutateAsync(recipeData);
        invalidateQueries([['recipe-options'], ['products']]);
        revealCreatedRecipe(createdRecipe);
        addNotification({
          type: 'success',
          title: 'Receta creada',
          message: 'Receta creada correctamente',
        });
      }
      setShowCreateForm(false);
      clearEditLink();
      setSelectedRecipe(null);
      setFormData(EMPTY_RECIPE_FORM);
      setElaborationSteps(parseSteps(null));
      setIngredients([{ productId: '', productName: '', quantity: 0, unit: 'kg' }]);
      setSubRecipes([]);
      setSelectedCategoryIds([]);
      setSelectedAllergenIds([]);
      setRecipeImageUrl('');
      refetch();
    } catch (error: unknown) {
      addNotification({
        type: 'error',
        title: 'Error',
        message: error instanceof Error ? error.message : 'Error al guardar receta',
      });
    }
  };

  // Quita los filtros que ocultarían una receta recién creada o duplicada.
  const revealCreatedRecipe = (createdRecipe: Recipe) => {
    // Se pasa a la pestaña de la receta creada para que se vea al momento.
    if (canViewDrinks) setKind(createdRecipe.isDrink ? 'drink' : 'food');
    // Si el filtro de categoría activo excluiría la receta recién creada
    // (p.ej. creada sin categoría con un filtro puesto), se limpia para
    // que sea visible sin recargar: cambiar la key del query refetchea.
    if (selectedCategory && !createdRecipe.categories?.some((c) => c.categoryId === selectedCategory)) {
      setSelectedCategory('');
      setPage(1);
    }
    // Igual con la letra del abecedario.
    if (selectedLetter && !nameStartsWithLetter(createdRecipe.name, selectedLetter)) {
      setSelectedLetter('');
      setPage(1);
    }
    // Igual con la búsqueda activa: si el nombre o la descripción de la
    // receta no la matchean (mismo contains insensitive que el backend),
    // se limpia para que sea visible sin recargar.
    if (debouncedSearch) {
      const query = debouncedSearch.toLowerCase();
      const matchesSearch =
        createdRecipe.name.toLowerCase().includes(query) ||
        createdRecipe.description?.toLowerCase().includes(query);
      if (!matchesSearch) {
        if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
        setSearchTerm('');
        setDebouncedSearch('');
        setPage(1);
      }
    }
  };

  const handleRecipeDuplicated = (copy: Recipe) => {
    setRecipeToDuplicate(null);
    revealCreatedRecipe(copy);
    addNotification({
      type: 'success',
      title: 'Receta duplicada',
      message: `"${copy.name}" creada. Cambia lo que necesites y guarda.`,
    });
    handleEdit(copy);
  };

  const handleEdit = (recipe: Recipe) => {
    setSelectedRecipe(recipe);
    setKnownIngredientAllergens(
      new Map(
        recipe.ingredients.map((ing) => [
          ing.productId,
          { name: ing.productName ?? '', allergens: ing.allergens ?? [] },
        ]),
      ),
    );
    setDismissedRecipeMatchIds(new Set());
    setFormData({
      name: recipe.name,
      description: recipe.description || '',
      notes: recipe.notes || '',
      portions: recipe.portions.toString(),
      portionSize: recipe.portionSize ? recipe.portionSize.toString() : '',
      totalYieldWeight: (() => {
        const total =
          recipe.totalYieldWeight ??
          (recipe.portions || 1) * (recipe.portionSize ?? 0);
        return total > 0 ? total.toString() : '';
      })(),
      preparationTimeMinutes: recipe.preparationTimeMinutes?.toString() ?? '',
      cookingTimeMinutes: recipe.cookingTimeMinutes?.toString() ?? '',
      shelfLifeDays: recipe.shelfLifeDays?.toString() ?? '',
      shelfLifeFrozenDays: recipe.shelfLifeFrozenDays?.toString() ?? '',
      storageCondition: recipe.storageCondition ?? '',
      storageTempMin: recipe.storageTempMin?.toString() ?? '',
      storageTempMax: recipe.storageTempMax?.toString() ?? '',
    });
    setElaborationSteps(parseSteps(recipe.elaboration));
    // La merma es del artículo: se carga sin valor propio (undefined) y el
    // campo muestra la del artículo. Rellenarla aquí la reenviaba al guardar
    // y pisaba en el artículo cualquier cambio hecho desde entonces.
    setIngredients(
      recipe.ingredients.map((ing) => ({
        ...ing,
        wastePercentageOverride: ing.wastePercentageOverride ?? undefined,
      })),
    );
    setSubRecipes(
      recipe.subRecipes?.map((s) => ({
        subRecipeId: s.subRecipeId,
        quantity: s.quantity,
        unit: s.unit,
        note: s.note ?? undefined,
      })) || [],
    );
    setSelectedCategoryIds(recipe.categories?.map(cat => cat.categoryId) || []);
    setSelectedAllergenIds(recipe.allergens || []);
    setIsDrink(recipe.isDrink ?? false);
    setRecipeImageUrl(recipe.imageUrl || '');
    setActiveTab('general');
    setShowCreateForm(true);
  };

  /** Cierra el formulario y lo deja vacío para la próxima receta. */
  const closeForm = () => {
    setShowCreateForm(false);
    clearEditLink();
    setSelectedRecipe(null);
    setFormData(EMPTY_RECIPE_FORM);
    setElaborationSteps(parseSteps(null));
    setIngredients([{ productId: '', productName: '', quantity: 0, unit: 'kg' }]);
    setSubRecipes([]);
    setRecipeImageUrl('');
  };

  // «Foto» del formulario al abrirlo, para saber si hay cambios sin guardar.
  // Se toma durante el render (sin efecto) la primera vez que se ve abierto.
  const formSnapshot = JSON.stringify([
    formData,
    elaborationSteps,
    ingredients,
    subRecipes,
    recipeImageUrl,
    selectedCategoryIds,
    selectedAllergenIds,
    isDrink,
  ]);
  if (showCreateForm && formBaseline === null) setFormBaseline(formSnapshot);
  if (!showCreateForm && formBaseline !== null) setFormBaseline(null);

  /** Escape, clic fuera, la X o «Cancelar»: si hay cambios, pregunta antes de perderlos. */
  const requestCloseForm = async () => {
    if (formBaseline !== null && formSnapshot !== formBaseline) {
      const ok = await confirm({
        title: 'Descartar los cambios',
        description: 'Has cambiado la receta y no la has guardado. Si cierras, se pierden esos cambios.',
        confirmText: 'Descartar',
        cancelText: 'Seguir editando',
        variant: 'destructive',
      });
      if (!ok) return;
    }
    closeForm();
  };

  // Ajuste de estado durante el render (sin efecto): cuando llega la receta
  // del enlace de edición se abre su formulario. El id recordado evita
  // reabrirlo en cada render y tras cerrarlo.
  if (wantsEditLink && deepLinkViewRecipe && openedEditLinkId !== deepLinkViewRecipe.id) {
    setOpenedEditLinkId(deepLinkViewRecipe.id);
    handleEdit(deepLinkViewRecipe);
  }

  const handleSort = (field: typeof sortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
    setPage(1);
  };

  const renderSortableHeader = (label: string, field: typeof sortField) => {
    const isActive = sortField === field;
    return (
      <th
        onClick={() => handleSort(field)}
        className={thSortableClass}
      >
        <div className="flex items-center space-x-1">
          <span>{label}</span>
          {isActive ? (
            sortDirection === 'asc' ? (
              <ChevronUp className="h-3.5 w-3.5 text-primary" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-primary" />
            )
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-text-muted opacity-0 group-hover:opacity-100 transition-opacity" />
          )}
        </div>
      </th>
    );
  };

  const headerActions = canEditRecipes ? (
    <>
      <button
        onClick={() => setShowCategoriesModal(true)}
        className="px-4 py-2 bg-surface-raised text-text-default border border-line rounded-md hover:bg-surface-hover-faint transition-colors"
      >
        Gestionar categorías
      </button>
      <button
        onClick={() => { setActiveTab('general'); setDismissedRecipeMatchIds(new Set()); setKnownIngredientAllergens(new Map()); setIsDrink(canViewDrinks && kind === 'drink'); setShowCreateForm(true); }}
        className="px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors"
      >
        Crear Receta
      </button>
    </>
  ) : null;

  return (
    <div className="w-full">
      <PageContainer>
        <PageHeader title="Recetas" subtitle="Gestión de recetas y escandallos" actions={headerActions} />

        <CategoriesManagementModal
          isOpen={showCategoriesModal}
          onClose={() => setShowCategoriesModal(false)}
          context="recipes"
        />

        {canViewDrinks && (
          <div role="tablist" aria-label="Tipo de receta" className="mb-4 flex gap-2">
            {(['food', 'drink'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={kind === k}
                onClick={() => { setKind(k); setPage(1); }}
                className={`min-h-[44px] rounded-full px-4 text-sm font-medium ${
                  kind === k
                    ? 'bg-primary text-primary-foreground'
                    : 'border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] text-[var(--on-surface)]'
                }`}
              >
                {k === 'food' ? 'Comida' : 'Bebidas'}
              </button>
            ))}
          </div>
        )}

        {/* Filters */}
        <div className="bg-surface-raised border border-line-soft shadow rounded-lg p-4 mb-6">
          <div className="flex flex-col md:flex-row md:items-end gap-4">
            <div className="flex-1">
              <label className="block text-sm font-medium text-text-default mb-1">
                Buscar
              </label>
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Nombre o descripción"
                className="w-full px-3 py-2 bg-surface-raised text-text-strong border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring"
              />
            </div>
            <div className="flex-1">
              <label className="block text-sm font-medium text-text-default mb-1">
                Categoría
              </label>
              <select
                value={selectedCategory}
                onChange={(e) => { setSelectedCategory(e.target.value); setPage(1); }}
                className="w-full px-3 py-2 bg-surface-raised text-text-strong border border-line rounded-md focus:outline-none focus:ring-ring focus:border-ring"
              >
                <option value="">Todas</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.icon} {category.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={!searchTerm && !selectedCategory && !selectedLetter}
              onClick={() => {
                if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
                setSearchTerm('');
                setDebouncedSearch('');
                setSelectedCategory('');
                setSelectedLetter('');
                setPage(1);
              }}
              className="px-4 py-2 rounded-md border transition-all duration-200 flex items-center justify-center gap-2 h-[42px] mt-1 md:mt-0 font-medium text-sm select-none
                disabled:opacity-40 disabled:cursor-not-allowed disabled:bg-surface-sunken disabled:text-text-muted disabled:border-line-soft
                dark:disabled:bg-zinc-800/40 dark:disabled:text-zinc-600 dark:disabled:border-zinc-800/50
                enabled:bg-surface-raised enabled:hover:bg-surface-sunken enabled:text-text-default enabled:border-line
                dark:enabled:bg-zinc-900 dark:enabled:hover:bg-zinc-800 dark:enabled:text-gray-300 dark:enabled:border-zinc-700
                enabled:cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              Limpiar filtros
            </button>
          </div>
        </div>

        <AlphabetFilterBar
          selected={selectedLetter}
          available={availableLetters}
          onSelect={(letter) => { setSelectedLetter(letter); setPage(1); }}
        />

        <div className="mb-6">
          <PaginationControls
            variant="card"
            page={page}
            totalPages={totalPages}
            total={totalItems}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
            emptyLabel="Sin recetas"
          />
        </div>

        {/* Recipes Table */}
        <div className={tableCardClass}>
          {/* Vista móvil (< md): solo lectura — título, categoría e icono
              para ver/imprimir la receta. Sin ficha técnica, costo ni
              recetas desactivadas (eso queda para iPad/desktop). */}
          <div className="md:hidden divide-y divide-[var(--outline-variant)]">
            {mobileVisibleRecipes.length === 0 ? (
              <div className="px-4 py-6 text-center text-sm text-[var(--on-surface-variant)]">
                No hay recetas
              </div>
            ) : (
              mobileVisibleRecipes.map((recipe: Recipe) => (
                <button
                  key={recipe.id}
                  type="button"
                  onClick={() => setVisualViewRecipe(recipe)}
                  title="Ver receta"
                  aria-label={`Ver receta: ${recipe.name}`}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--surface-container)] active:bg-[var(--surface-container-high)]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[var(--on-surface)] break-words">
                      {recipe.name}
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {recipe.categories && recipe.categories.length > 0 ? (
                        recipe.categories.map((cat) => (
                          <span
                            key={cat.categoryId}
                            className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-secondary-container/50 text-primary "
                          >
                            {categories.find((c) => c.id === cat.categoryId)?.icon} {cat.categoryName}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-[var(--outline)]">Sin categorías</span>
                      )}
                    </div>
                  </div>
                  <Eye className="h-5 w-5 flex-shrink-0 text-primary" />
                </button>
              ))
            )}
          </div>

          {/* Vista tabla completa: iPad y desktop (>= md) */}
          <div className={`hidden md:block ${tableScrollClass}`}>
            <table className={tableClass}>
              <thead className={theadClass}>
                <tr>
                  {renderSortableHeader('Nombre', 'name')}
                  {renderSortableHeader('Categorías', 'category')}
                  <th className={thBaseClass}>Alérgenos</th>
                  <th className={thBaseClass}>Raciones</th>
                  {canViewCost && renderSortableHeader('Costo/Ración', 'costPerUnit')}
                  {canViewCost && <th className={thBaseClass}>PVP</th>}
                  <th className={thBaseClass}>Estado</th>
                  <th className={thActionsClass}>Acciones</th>
                </tr>
              </thead>
              <tbody className={tbodyClass}>
                {sortedRecipes.length === 0 ? (
                  <tr>
                    <td colSpan={canViewCost ? 8 : 6} className="px-6 py-4 text-center text-[var(--on-surface-variant)]">
                      No hay recetas
                    </td>
                  </tr>
                ) : (
                  sortedRecipes.map((recipe: Recipe) => {
                    const isOverTarget =
                      canViewCost &&
                      recipe.pricing?.costPercentage != null &&
                      recipe.pricing.costPercentage > recipe.pricing.targetCostPercentage;
                    return (
                    <tr key={recipe.id} className={trHoverClass}>
                      <td className="px-3 py-3 max-w-[210px]">
                        <div
                          className={`truncate text-sm font-medium ${
                            isOverTarget ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--on-surface)]'
                          }`}
                          title={
                            isOverTarget
                              ? `${recipe.name}: coste real ${recipe.pricing!.costPercentage!.toFixed(1)}% supera el objetivo ${recipe.pricing!.targetCostPercentage.toFixed(1)}%`
                              : recipe.name
                          }
                        >
                          {recipe.name}
                        </div>
                        {recipe.description && (
                          <div className="truncate text-sm text-[var(--on-surface-variant)]" title={recipe.description}>
                            {recipe.description}
                          </div>
                        )}
                      </td>
                      <td className={`${tdBaseClass} max-w-[160px]`}>
                        {recipe.categories && recipe.categories.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {recipe.categories.map((cat) => (
                              <span
                                key={cat.categoryId}
                                className="inline-flex items-center px-2 py-1 rounded-md text-xs font-medium bg-secondary-container/50 text-primary "
                              >
                                {categories.find((c) => c.id === cat.categoryId)?.icon} {cat.categoryName}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[var(--outline)]">Sin categorías</span>
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        {recipe.allergens && recipe.allergens.length > 0 ? (
                          <div className="flex flex-wrap gap-1 items-center">
                            {recipe.allergens.map((id) => (
                              <AllergenBadge key={id} id={id} allergen={allergenById.get(id)} />
                            ))}
                          </div>
                        ) : (
                          <span className="text-sm text-[var(--outline)]">Sin alérgenos</span>
                        )}
                      </td>
                      <td className={tdBaseClass}>
                        {fmtYield(recipe.portions)}
                        {recipe.portionSize ? ` (${fmtYield(recipe.portionSize)} g)` : ''}
                      </td>
                      {canViewCost && (
                        <td className={tdBaseClass}>
                          {formatEuro(costPerPortionOf(recipe))}
                        </td>
                      )}
                      {canViewCost && (
                        <td className={tdBaseClass}>
                          {recipe.sellingPriceWithVat != null ? formatEuro(recipe.sellingPriceWithVat) : '—'}
                        </td>
                      )}
                      <td className="px-3 py-3 whitespace-nowrap">
                        {/* Icono en vez de texto: "Activo"/"Desactivado" era una de
                            las columnas que más ensanchaba la fila y ocultaba la
                            papelera en el viewport de iPad (mismo criterio que en
                            líneas de albarán). */}
                        {canEditRecipes ? (
                          <button
                            onClick={() => handleToggleStatus(recipe)}
                            title={recipe.isActive ? 'Activo. Clic para desactivar' : 'Desactivado. Clic para activar'}
                            aria-label={recipe.isActive ? 'Activo. Clic para desactivar' : 'Desactivado. Clic para activar'}
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-full cursor-pointer hover:opacity-85 active:scale-95 transition-all duration-150 ${
                              recipe.isActive
                                ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400'
                                : 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400'
                            }`}
                          >
                            {recipe.isActive ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
                          </button>
                        ) : (
                          <span
                            title={recipe.isActive ? 'Activo' : 'Desactivado'}
                            aria-label={recipe.isActive ? 'Activo' : 'Desactivado'}
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-full ${
                              recipe.isActive
                                ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400'
                                : 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400'
                            }`}
                          >
                            {recipe.isActive ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
                          </span>
                        )}
                        {showCuinerLink && <CuinerLinkBadge recipeName={recipe.name} dishes={recipe.cuinerDishes} canOpenCuiner={canOpenCuiner} />}
                      </td>
                      <td className={tdActionsClass}>
                        <button
                          onClick={() => setVisualViewRecipe(recipe)}
                          title="Vista visual"
                          aria-label="Vista visual"
                          className={`${actionButtonClass} border border-primary/30 bg-secondary-container/50 text-primary hover:bg-secondary-container/70`}
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => handleViewRecipeCard(recipe)}
                          disabled={generatingSheetId === recipe.id}
                          title="Receta (imprimir)"
                          aria-label="Receta (imprimir)"
                          className={`${actionButtonClass} border border-primary/30 bg-secondary-container/50 text-primary hover:bg-secondary-container/70 disabled:opacity-50 disabled:cursor-wait`}
                        >
                          <BookOpen className="h-4 w-4" />
                        </button>
                        {canViewFicha && (
                          <button
                            onClick={() => handleViewSheet(recipe)}
                            disabled={generatingSheetId === recipe.id}
                            title="Ficha técnica"
                            aria-label="Ficha técnica"
                            className={`${actionButtonClass} border border-primary/30 bg-secondary-container/50 text-primary hover:bg-secondary-container/70 disabled:opacity-50 disabled:cursor-wait`}
                          >
                            <FileText className="h-4 w-4" />
                          </button>
                        )}
                        {canViewCost && (
                          <button
                            onClick={() => handleViewCost(recipe)}
                            title="Costo"
                            aria-label="Costo"
                            className={`${actionButtonClass} border border-primary/30 bg-secondary-container/50 text-primary hover:bg-secondary-container/70`}
                          >
                            <Calculator className="h-4 w-4" />
                          </button>
                        )}
                        {canLabel && (
                          <button
                            onClick={() => router.push(`/dashboard/etiquetado/nueva?recipeId=${recipe.id}`)}
                            title="Etiquetar"
                            aria-label="Etiquetar"
                            className={`${actionButtonClass} border border-primary/30 bg-secondary-container/50 text-primary hover:bg-secondary-container/70`}
                          >
                            <Tag className="h-4 w-4" />
                          </button>
                        )}
                        {canEditRecipes && (
                          <button
                            onClick={() => handleEdit(recipe)}
                            title="Editar receta"
                            aria-label="Editar receta"
                            className={`${actionButtonClass} border border-primary/30 bg-secondary-container/50 text-primary hover:bg-secondary-container/70`}
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                        )}
                        {canEditRecipes && (
                          <button
                            onClick={() => setRecipeToDuplicate(recipe)}
                            title="Duplicar receta"
                            aria-label="Duplicar receta"
                            className={`${actionButtonClass} border border-primary/30 bg-secondary-container/50 text-primary hover:bg-secondary-container/70`}
                          >
                            <Copy className="h-4 w-4" />
                          </button>
                        )}
                        {canEditRecipes && (
                          <button
                            onClick={() => handleDelete(recipe.id, recipe.name)}
                            title="Eliminar receta"
                            aria-label="Eliminar receta"
                            className={`${actionButtonClass} border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-[var(--error)]/30 dark:bg-[var(--error)]/10 dark:text-[var(--error)] dark:hover:bg-[var(--error)]/20`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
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
            emptyLabel="Sin recetas"
          />
        </div>

        {/* Create/Edit Modal */}
        {recipeToDuplicate && (
          <RecipeDuplicateDialog
            recipe={recipeToDuplicate}
            onClose={() => setRecipeToDuplicate(null)}
            onDuplicated={handleRecipeDuplicated}
          />
        )}

        {showCreateForm && canEditRecipes && (
          <Dialog open onOpenChange={(open) => { if (!open) void requestCloseForm(); }}>
            <DialogContent
              showCloseButton={false}
              className="max-h-[90vh] gap-0 overflow-y-auto rounded-[10px] border border-[var(--outline-variant)] bg-[var(--surface-container-high)] p-6 sm:max-w-3xl"
            >
                <div className="flex items-center justify-between mb-4">
                  <DialogTitle className="text-xl font-semibold tracking-tight text-[var(--on-surface)]">
                    {selectedRecipe ? 'Editar receta' : 'Crear receta'}
                  </DialogTitle>
                  <button
                    type="button"
                    onClick={() => void requestCloseForm()}
                    aria-label="Cerrar"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[var(--on-surface-variant)] transition-colors hover:bg-[var(--on-surface)]/10 hover:text-[var(--on-surface)]"
                  >
                    <X className="h-5 w-5" strokeWidth={1.5} aria-hidden="true" />
                  </button>
                </div>

                {/* Pestañas de sección */}
                <div
                  role="tablist"
                  aria-label="Secciones de la receta"
                  className="flex gap-1 border-b border-[var(--outline-variant)]"
                  onKeyDown={(e) => {
                    // Flechas, Inicio y Fin mueven entre pestañas (patrón de pestañas WAI-ARIA)
                    const i = RECIPE_TABS.findIndex((t) => t.id === activeTab);
                    const next =
                      e.key === 'ArrowRight' ? (i + 1) % RECIPE_TABS.length
                      : e.key === 'ArrowLeft' ? (i - 1 + RECIPE_TABS.length) % RECIPE_TABS.length
                      : e.key === 'Home' ? 0
                      : e.key === 'End' ? RECIPE_TABS.length - 1
                      : -1;
                    if (next < 0) return;
                    e.preventDefault();
                    setActiveTab(RECIPE_TABS[next].id);
                    document.getElementById(`receta-tab-${RECIPE_TABS[next].id}`)?.focus();
                  }}
                >
                  {RECIPE_TABS.map((tab) => (
                    <button
                      key={tab.id}
                      id={`receta-tab-${tab.id}`}
                      type="button"
                      role="tab"
                      aria-selected={activeTab === tab.id}
                      aria-controls="receta-panel"
                      tabIndex={activeTab === tab.id ? 0 : -1}
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex items-center px-3 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
                        activeTab === tab.id
                          ? 'border-[var(--primary)] text-[var(--primary)]'
                          : 'border-transparent text-[var(--on-surface-variant)] hover:text-[var(--on-surface)]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <form
                  id="receta-panel"
                  role="tabpanel"
                  aria-labelledby={`receta-tab-${activeTab}`}
                  onSubmit={handleSubmit}
                  className="space-y-4 mt-4"
                >
                  {/* ── General: identidad + composición (define la receta y su coste) ── */}
                  {activeTab === 'general' && (
                    <div className="space-y-4">
                      <div>
                        <label htmlFor="receta-nombre" className={m3Label}>Nombre *</label>
                        <input
                          id="receta-nombre"
                          type="text"
                          name="name"
                          required
                          value={formData.name}
                          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                          className={m3Field}
                        />
                        {duplicateRecipeNameMatches.length > 0 && (
                          <div role="status" className="mt-2 flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                            <svg className="mt-0.5 h-4 w-4 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
                            </svg>
                            <div>
                              <span className="font-medium">Posible duplicado.</span> Ya existe una receta con nombre similar:{' '}
                              {duplicateRecipeNameMatches.slice(0, 3).map((m, idx) => (
                                <span key={m.id}>
                                  <span className="font-semibold">«{m.name}»</span>
                                  {!m.isActive && <span className="font-normal italic"> (inactivo)</span>}
                                  {idx < Math.min(duplicateRecipeNameMatches.length, 3) - 1 ? ', ' : ''}
                                </span>
                              ))}
                              {duplicateRecipeNameMatches.length > 3 ? ` y ${duplicateRecipeNameMatches.length - 3} más.` : '.'}{' '}
                              Puedes continuar si es una receta distinta.
                              <div className="mt-2 flex flex-wrap gap-2">
                                {duplicateRecipeNameMatches.slice(0, 3).map((m) => (
                                  <button
                                    key={m.id}
                                    type="button"
                                    onClick={() => handleDismissRecipeDuplicate(m.id)}
                                    title="No es la misma receta: descartar este aviso"
                                    aria-label={`No es la misma receta que «${m.name}»: descartar aviso`}
                                    className="inline-flex items-center gap-1 rounded border border-amber-400 px-1.5 py-1 text-xs font-medium text-amber-700 hover:bg-amber-200 dark:border-amber-700 dark:text-amber-400 dark:hover:bg-amber-900/60 transition-colors"
                                  >
                                    <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                                    No es duplicado de «{m.name}»
                                  </button>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      <div>
                        <span className={m3Label}>Foto</span>
                        <div className="mt-1">
                          <ImagePicker
                            imageUrl={recipeImageUrl}
                            onChange={setRecipeImageUrl}
                            defaultQuery={formData.name}
                            onUploadFile={handleRecipeImageUpload}
                            uploading={isUploadingRecipeImage}
                            maxSizeMB={10}
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="receta-notas" className={m3Label}>Notas</label>
                        <textarea
                          id="receta-notas"
                          name="description"
                          value={formData.description}
                          onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                          rows={3}
                          className={m3Field}
                        />
                      </div>

                      {(selectedRecipe?.notes || selectedRecipe?.sourceUrl) && (
                        <RecipeCaptureNotes
                          notes={formData.notes}
                          sourceUrl={selectedRecipe.sourceUrl}
                          onChange={
                            selectedRecipe.notes
                              ? (notes) => setFormData({ ...formData, notes })
                              : undefined
                          }
                        />
                      )}

                      <div className="grid grid-cols-3 gap-4">
                        <div>
                          <label htmlFor="receta-peso-total" className={m3Label}>Peso total elaborado (g)</label>
                          <input
                          id="receta-peso-total"
                            type="text"
                            inputMode="decimal"
                            name="totalYieldWeight"
                            value={formData.totalYieldWeight}
                            onChange={(e) => handleYieldChange('totalYieldWeight', e.target.value)}
                            placeholder={
                              estimatedYieldWeight.grams > 0 ? String(estimatedYieldWeight.grams) : undefined
                            }
                            className={m3Field}
                          />
                          {estimatedYieldWeight.grams > 0 && (
                            <button
                              type="button"
                              onClick={() => handleYieldChange('totalYieldWeight', String(estimatedYieldWeight.grams))}
                              className="mt-1 text-xs font-medium text-[var(--primary)] hover:underline"
                            >
                              Usar estimado por ingredientes ({estimatedYieldWeight.grams} g)
                              {estimatedYieldWeight.hasUnknownWeightItems ? '*' : ''}
                            </button>
                          )}
                        </div>
                        <div>
                          <label htmlFor="receta-raciones" className={m3Label}>Raciones *</label>
                          <input
                          id="receta-raciones"
                            type="text"
                            inputMode="decimal"
                            name="portions"
                            required
                            value={formData.portions}
                            onChange={(e) => handleYieldChange('portions', e.target.value)}
                            className={m3Field}
                          />
                        </div>
                        <div>
                          <label htmlFor="receta-peso-racion" className={m3Label}>Peso por ración (g)</label>
                          <input
                          id="receta-peso-racion"
                            type="text"
                            inputMode="decimal"
                            name="portionSize"
                            value={formData.portionSize}
                            onChange={(e) => handleYieldChange('portionSize', e.target.value)}
                            className={m3Field}
                          />
                        </div>
                      </div>
                      <p className="mt-1 text-xs text-[var(--on-surface-variant)]">
                        Peso total = raciones × peso ración. Al cambiar el peso ración,
                        las raciones se redondean al entero más cercano y el peso total
                        se ajusta. Si lo dejas en blanco, se usa el estimado por
                        ingredientes al guardar.
                      </p>
                      {estimatedYieldWeight.hasUnknownWeightItems && (
                        <p className="mt-1 text-xs text-[var(--on-surface-variant)]">
                          * El estimado no incluye ingredientes o sub-recetas en
                          unidades/raciones (sin peso conocido en el sistema). Ajusta a
                          mano si hace falta.
                        </p>
                      )}

                      {(estimatedYieldWeight.grams > 0 ||
                        (canViewCost && referencePricePerKgOrL != null)) && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {/* Suma en vivo de lo que llevan los ingredientes: sirve de
                              aproximado del peso total cuando no se ha pesado. */}
                          {estimatedYieldWeight.grams > 0 && (
                            <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container)] px-3 py-1.5 text-sm">
                              <span className="text-[var(--on-surface-variant)]">Peso de ingredientes:</span>
                              <span className="font-semibold text-[var(--on-surface)]">
                                {formatIngredientsWeight(estimatedYieldWeight.grams)}
                                {estimatedYieldWeight.hasUnknownWeightItems ? '*' : ''}
                              </span>
                            </div>
                          )}
                          {canViewCost && referencePricePerKgOrL != null && (
                            <div className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container)] px-3 py-1.5 text-sm">
                              <span className="text-[var(--on-surface-variant)]">Precio de referencia:</span>
                              <span className="font-semibold text-[var(--on-surface)]">
                                {formatEuro(referencePricePerKgOrL)}/kg-L
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="receta-tiempo-prep" className={m3Label}>Tiempo preparación (min)</label>
                          <input
                          id="receta-tiempo-prep"
                            type="number"
                            inputMode="numeric"
                            min="0"
                            name="preparationTimeMinutes"
                            value={formData.preparationTimeMinutes}
                            onChange={(e) => setFormData({ ...formData, preparationTimeMinutes: e.target.value })}
                            className={m3Field}
                          />
                        </div>
                        <div>
                          <label htmlFor="receta-tiempo-coccion" className={m3Label}>Tiempo cocción (min)</label>
                          <input
                          id="receta-tiempo-coccion"
                            type="number"
                            inputMode="numeric"
                            min="0"
                            name="cookingTimeMinutes"
                            value={formData.cookingTimeMinutes}
                            onChange={(e) => setFormData({ ...formData, cookingTimeMinutes: e.target.value })}
                            className={m3Field}
                          />
                        </div>
                      </div>

                      <ConservationFieldset
                        value={{
                          shelfLifeDays: formData.shelfLifeDays,
                          shelfLifeFrozenDays: formData.shelfLifeFrozenDays,
                          storageCondition: formData.storageCondition,
                          storageTempMin: formData.storageTempMin,
                          storageTempMax: formData.storageTempMax,
                        }}
                        onChange={(patch) => setFormData((f) => ({ ...f, ...patch }))}
                        shelfLifeLabel="Vida útil tras elaboración (días)"
                      />

                      {/* Ingredientes */}
                      <div className="rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container)] p-3">
                        <div className="flex justify-between items-center mb-2">
                          <div className="flex items-center gap-1.5">
                            <ListChecks className="h-4 w-4 text-[var(--primary)]" />
                            <span className="text-sm font-semibold text-[var(--on-surface)]">
                              Ingredientes
                              {ingredients.length > 0 && (
                                <span className="ml-1 font-normal text-[var(--on-surface-variant)]">({ingredients.length})</span>
                              )}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={handleAddIngredient}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--primary)]/30 bg-[var(--primary)]/10 px-2.5 py-1.5 text-sm font-medium text-[var(--primary)] transition-colors hover:bg-[var(--primary)]/20"
                          >
                            <Plus className="h-4 w-4" />
                            Agregar ingrediente
                          </button>
                        </div>
                        {totalIngredientsWeightKg > 0 && (
                          <p className="text-xs text-[var(--muted-foreground)] mb-2">
                            Peso total: {totalIngredientsWeightKg.toFixed(3)} kg
                          </p>
                        )}
                        {/* Cabecera fija dentro del propio scroll: con muchas líneas, las
                            columnas nunca se pierden de vista al bajar. max-h relativo al
                            viewport (no un px fijo) para aprovechar pantallas grandes. */}
                        <div className="rounded-lg border border-[var(--outline-variant)] overflow-hidden">
                          <div className="max-h-[48vh] overflow-y-auto bg-[var(--surface-container-lowest)]">
                            <div className="sticky top-0 z-10 grid grid-cols-[1fr_5.5rem_4.5rem_5rem_1.75rem] gap-x-2 border-b border-[var(--outline-variant)] bg-[var(--surface-container-high)] px-2 py-1.5 text-xs font-medium text-[var(--on-surface-variant)]">
                              <span>Artículo</span>
                              <span>Cantidad</span>
                              <span>Unidad</span>
                              <span>Merma %</span>
                              <span />
                            </div>
                            <div className="divide-y divide-[var(--outline-variant)]/60">
                              {ingredients.map((ingredient, index) => (
                                <div
                                  key={index}
                                  className={`grid grid-cols-[1fr_5.5rem_4.5rem_5rem_1.75rem] gap-x-2 items-center px-2 py-1.5 transition-colors hover:bg-[var(--primary)]/5 ${
                                    index % 2 === 1 ? 'bg-[var(--surface-container)]/50' : ''
                                  }`}
                                >
                                  <div className="min-w-0">
                                    <ProductCombobox
                                      value={ingredient.productId}
                                      label={ingredient.productName}
                                      onSelect={(product) => handleProductSelect(index, product)}
                                    />
                                    <input
                                      type="text"
                                      placeholder="Nota opcional (ej. para el mascarpone)"
                                      value={ingredient.note ?? ''}
                                      onChange={(e) => handleIngredientChange(index, 'note', e.target.value)}
                                      className="mt-1 w-full rounded-md border-0 bg-transparent px-0 text-xs text-[var(--on-surface-variant)] placeholder:text-[var(--outline)] focus:outline-none focus:ring-0"
                                    />
                                  </div>
                                  <input
                                    type="number"
                                    step="any"
                                    min="0"
                                    placeholder="Cant."
                                    value={ingredient.quantity}
                                    onChange={(e) => handleIngredientChange(index, 'quantity', parseFloat(e.target.value))}
                                    className={`w-full text-sm ${m3InputBase}`}
                                  />
                                  <select
                                    value={ingredient.unit}
                                    onChange={(e) => handleIngredientChange(index, 'unit', e.target.value)}
                                    className={`w-full text-sm ${m3InputBase}`}
                                  >
                                    <option value="kg">kg</option>
                                    <option value="g">g</option>
                                    <option value="l">l</option>
                                    <option value="ml">ml</option>
                                    <option value="units">ud</option>
                                  </select>
                                  <input
                                    type="number"
                                    step="any"
                                    min="0"
                                    max="100"
                                    title={
                                      ingredient.hasArticleWaste
                                        ? 'Merma % del artículo. Si la cambias aquí, se guarda en el artículo para todas sus recetas'
                                        : 'El artículo no tiene merma. La que pongas aquí se guarda en el artículo'
                                    }
                                    placeholder="Merma %"
                                    // Una sola merma por artículo: undefined = sin tocar (se
                                    // muestra la del artículo); un número se guarda en el
                                    // artículo al guardar la receta; null = el usuario vació
                                    // el campo (no cambia el artículo, deja escribir otra).
                                    value={
                                      ingredient.wastePercentageOverride === undefined && ingredient.hasArticleWaste
                                        ? (ingredient.wastePercentage ?? '')
                                        : (ingredient.wastePercentageOverride ?? '')
                                    }
                                    onChange={(e) =>
                                      handleIngredientChange(
                                        index,
                                        'wastePercentageOverride',
                                        e.target.value === '' ? null : parseFloat(e.target.value),
                                      )
                                    }
                                    className={`w-full text-sm ${m3InputBase}`}
                                  />
                                  {ingredients.length > 1 ? (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveIngredient(index)}
                                      title="Quitar ingrediente"
                                      className="justify-self-center rounded-lg p-1 font-bold text-[var(--error)] hover:bg-[var(--error)]/10"
                                    >
                                      ✕
                                    </button>
                                  ) : (
                                    <span />
                                  )}
                                </div>
                              ))}
                            </div>
                            {/* Añadir al final de la lista: con muchos ingredientes evita
                                volver a subir hasta el botón de arriba. */}
                            <button
                              type="button"
                              onClick={handleAddIngredient}
                              className="flex w-full items-center justify-center gap-1.5 border-t border-[var(--outline-variant)] px-2 py-2 text-sm font-medium text-[var(--primary)] transition-colors hover:bg-[var(--primary)]/10"
                            >
                              <Plus className="h-4 w-4" />
                              Agregar ingrediente
                            </button>
                          </div>
                        </div>
                      </div>

                      <RecipeArticleWasteNotice changes={findArticleWasteChanges(ingredients)} />

                      <RecipeRemovedAllergensNotice
                        items={findRemovedIngredientAllergens(
                          knownIngredientAllergens,
                          ingredients.map((ing) => ing.productId).filter(Boolean),
                          selectedAllergenIds,
                        )}
                        allergenName={(id) => allergenById.get(id)?.name ?? 'alérgeno'}
                        onUncheck={(id) => setSelectedAllergenIds((prev) => prev.filter((a) => a !== id))}
                      />

                      {/* Sub-recetas */}
                      <div className="rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container)] p-3">
                        <div className="flex justify-between items-center mb-2">
                          <div className="flex items-center gap-1.5">
                            <Layers className="h-4 w-4 text-[var(--primary)]" />
                            <span className="text-sm font-semibold text-[var(--on-surface)]">Sub-recetas</span>
                          </div>
                          <button
                            type="button"
                            onClick={handleAddSubRecipe}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--primary)]/30 bg-[var(--primary)]/10 px-2.5 py-1.5 text-sm font-medium text-[var(--primary)] transition-colors hover:bg-[var(--primary)]/20"
                          >
                            <Plus className="h-4 w-4" />
                            Agregar sub-receta
                          </button>
                        </div>
                        {subRecipes.length > 0 && (
                          <div className="max-h-60 overflow-y-auto pr-1 space-y-2">
                            {subRecipes.map((sub, index) => (
                              <div key={index} className="flex gap-2 items-center">
                                <div className="min-w-0 flex-1">
                                  <SubRecipeCombobox
                                    items={allActiveRecipeOptions.filter((r) => r.id !== selectedRecipe?.id)}
                                    value={sub.subRecipeId}
                                    label={allActiveRecipeOptions.find((r) => r.id === sub.subRecipeId)?.name}
                                    selectedPricePerKgOrL={
                                      allActiveRecipeOptions.find((r) => r.id === sub.subRecipeId)?.pricePerKgOrL
                                    }
                                    onSelect={(item) => handleSubRecipeChange(index, 'subRecipeId', item.id)}
                                  />
                                  <input
                                    type="text"
                                    placeholder="Nota opcional"
                                    value={sub.note ?? ''}
                                    onChange={(e) => handleSubRecipeChange(index, 'note', e.target.value)}
                                    className="mt-1 w-full rounded-md border-0 bg-transparent px-0 text-xs text-[var(--on-surface-variant)] placeholder:text-[var(--outline)] focus:outline-none focus:ring-0"
                                  />
                                </div>
                                <input
                                  type="number"
                                  step="any"
                                  min="0"
                                  placeholder="Cantidad"
                                  value={sub.quantity}
                                  onChange={(e) => handleSubRecipeChange(index, 'quantity', parseFloat(e.target.value))}
                                  className={`w-24 text-sm ${m3InputBase}`}
                                />
                                <select
                                  value={sub.unit}
                                  onChange={(e) => handleSubRecipeChange(index, 'unit', e.target.value)}
                                  className={`w-28 text-sm ${m3InputBase}`}
                                >
                                  <option value="raciones">raciones</option>
                                  <option value="kg">kg</option>
                                  <option value="g">g</option>
                                  <option value="l">l</option>
                                  <option value="ml">ml</option>
                                  <option value="units">ud</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSubRecipe(index)}
                                  className="rounded-lg p-1 font-bold text-[var(--error)] hover:bg-[var(--error)]/10"
                                >
                                  ✕
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* ── Elaboración: pasos de la receta ── */}
                  {activeTab === 'elaboracion' && (
                    <ElaborationStepEditor steps={elaborationSteps} onStepsChange={setElaborationSteps} />
                  )}

                  {/* ── Clasificación: categorías y alérgenos (metadatos, no afectan al coste) ── */}
                  {activeTab === 'clasificacion' && (
                    <div className="space-y-4">
                      {canViewDrinks && (
                        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-3">
                          <input
                            type="checkbox"
                            className="mt-1 h-4 w-4"
                            checked={isDrink}
                            onChange={(e) => setIsDrink(e.target.checked)}
                          />
                          <span>
                            <span className="block font-medium">Es bebida</span>
                            <span className="block text-sm text-[var(--on-surface-variant)]">
                              Se lista en la pestaña Bebidas y solo la ven los roles con «Ver recetas de bebida».
                            </span>
                          </span>
                        </label>
                      )}
                      <div>
                        <p id="receta-categorias" className={`${m3Label} mb-2`}>Categorías</p>
                        <div role="group" aria-labelledby="receta-categorias" className="flex flex-wrap gap-4 p-3 rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)]">
                          {categories.map((category) => (
                            <label key={category.id} className="flex items-center space-x-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={selectedCategoryIds.includes(category.id)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedCategoryIds([...selectedCategoryIds, category.id]);
                                  } else {
                                    setSelectedCategoryIds(selectedCategoryIds.filter(id => id !== category.id));
                                  }
                                }}
                                className="rounded border-[var(--outline-variant)] text-[var(--primary)] focus:ring-[var(--primary)]/40 bg-[var(--surface-container-lowest)]"
                              />
                              <span className="text-sm text-[var(--on-surface)]">
                                {category.icon} {category.name}
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>

                      <div>
                        <p id="receta-alergenos" className={`${m3Label} mb-2`}>Alérgenos</p>
                        <div role="group" aria-labelledby="receta-alergenos" className="flex flex-wrap gap-4 p-3 rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)]">
                          {allergenCatalog.map((allergen) => (
                            <label key={allergen.id} className="flex items-center space-x-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={selectedAllergenIds.includes(allergen.id)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedAllergenIds([...selectedAllergenIds, allergen.id]);
                                  } else {
                                    setSelectedAllergenIds(selectedAllergenIds.filter(id => id !== allergen.id));
                                  }
                                }}
                                className="rounded border-[var(--outline-variant)] text-[var(--primary)] focus:ring-[var(--primary)]/40 bg-[var(--surface-container-lowest)]"
                              />
                              <span className="inline-flex items-center gap-1.5 text-sm text-[var(--on-surface)]">
                                <AllergenIcon id={allergen.id} name={allergen.name} icon={allergen.icon} size={18} />
                                {allergen.name}
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-4 border-t border-[var(--outline-variant)]">
                    <button
                      type="button"
                      onClick={() => void requestCloseForm()}
                      className="min-h-11 rounded-lg px-5 py-2 text-sm font-medium text-[var(--primary)] hover:bg-[var(--on-surface)]/10 transition-colors"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={
                        createRecipeMutation.isPending ||
                        updateRecipeMutation.isPending
                      }
                      className="min-h-11 rounded-lg px-5 py-2 text-sm font-medium bg-[var(--primary)] text-[var(--primary-foreground)] hover:brightness-110 active:scale-[0.98] disabled:opacity-50 transition"
                    >
                      {createRecipeMutation.isPending ||
                      updateRecipeMutation.isPending
                        ? 'Guardando…'
                        : selectedRecipe
                        ? 'Actualizar'
                        : 'Crear'}
                    </button>
                  </div>
                </form>
            </DialogContent>
          </Dialog>
        )}

        {/* Cost Modal */}
        {showCostModal && canViewCost && selectedRecipe && (
          <RecipeCostModal
            recipe={selectedRecipe}
            onClose={() => {
              setShowCostModal(false);
              setSelectedRecipe(null);
            }}
          />
        )}

        {wantsCostLink && deepLinkViewRecipe && !showCostModal && (
          <RecipeCostModal recipe={deepLinkViewRecipe} onClose={closeCostLink} />
        )}

        {/* Enlace del asistente apuntando a una receta que ya no existe */}
        {deepLinkError && deepLinkRecipeId && !activeVisualRecipe && (
          <p className="text-sm text-[var(--error)]">
            La receta enlazada ya no existe o no es accesible.
          </p>
        )}

        {/* Vista visual (imagen, ingredientes, pasos) */}
        {activeVisualRecipe && (
          <RecipeVisualView
            recipe={activeVisualRecipe}
            allergenById={allergenById}
            isPrinting={generatingSheetId === activeVisualRecipe.id}
            onPrint={() => handleViewRecipeCard(activeVisualRecipe)}
            onClose={closeVisualView}
          />
        )}
      </PageContainer>
    </div>
  );
}

/**
 * Chivato de enlace con Cuiner (TPV): enlazada = el plato descuenta esta receta
 * al venderse. Los nombres de los platos van en el tooltip. Sin enlazar, quien
 * tiene acceso a Cuiner puede pulsarlo para ir a Platos y enlazarla.
 */
function CuinerLinkBadge({
  recipeName,
  dishes,
  canOpenCuiner,
}: {
  recipeName: string;
  dishes?: string[];
  canOpenCuiner: boolean;
}) {
  const linked = (dishes?.length ?? 0) > 0;
  if (!linked && canOpenCuiner) {
    const linkLabel = 'Sin enlazar a Cuiner. Clic para enlazar en Platos';
    return (
      <Link
        href={`/dashboard/cuiner?tab=platos&search=${encodeURIComponent(recipeName)}`}
        title={linkLabel}
        aria-label={linkLabel}
        className="ml-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-surface-subtle align-middle text-gray-400 transition-all duration-150 hover:bg-secondary-container/60 hover:text-primary active:scale-95 dark:text-zinc-500 "
      >
        <Link2Off className="h-3.5 w-3.5" />
      </Link>
    );
  }
  const label = linked ? `Enlazada a Cuiner: ${dishes!.join(', ')}` : 'Sin enlazar a Cuiner';
  return (
    <span
      title={label}
      aria-label={label}
      className={`ml-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full align-middle ${
        linked
          ? 'bg-secondary-container/50 text-primary '
          : 'bg-surface-subtle text-gray-400 dark:text-zinc-500'
      }`}
    >
      {linked ? <Link2 className="h-3.5 w-3.5" /> : <Link2Off className="h-3.5 w-3.5" />}
    </span>
  );
}
