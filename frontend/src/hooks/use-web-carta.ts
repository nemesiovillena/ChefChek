'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';
import { useApiQuery } from './use-api';

/** Carta de la web pública (módulo Web): categorías, platos y catálogo del TPV. */

export interface WebCategory {
  id: string;
  parentId: string | null;
  name: string;
  order: number;
  visible: boolean;
}

export interface WebDishPriceView {
  id: string;
  label: string | null;
  manualPrice: number | null;
  posProduct: { id: string; code: string; name: string; family: string | null } | null;
  resolved: {
    amount: number | null;
    source: 'chefchek' | 'tpv' | null;
    posAmount: number | null;
    byWeight: boolean;
    available: boolean;
  };
  differsFromPos: boolean;
}

/** Textos en otro idioma: { en: { name, description, labels: { Ración: 'Portion' } } }. */
export type WebTranslations = Record<string, { name?: string; description?: string; labels?: Record<string, string> }>;

export interface WebDish {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  photoUrl: string | null;
  visible: boolean;
  order: number;
  recipeId: string | null;
  manualAllergens: number[];
  allergensReviewed: boolean;
  translations: WebTranslations;
  allergens: { ids: number[]; source: 'receta' | 'tpv' | 'manual' | null; known: boolean };
  prices: WebDishPriceView[];
  published: boolean;
}

export interface WebDishPriceInput {
  label: string | null;
  posProductId: string | null;
  manualPrice: number | null;
}

export interface WebDishInput {
  name?: string;
  description?: string | null;
  photoUrl?: string | null;
  categoryId?: string;
  visible?: boolean;
  recipeId?: string | null;
  manualAllergens?: number[];
  allergensReviewed?: boolean;
  prices?: WebDishPriceInput[];
  translations?: WebTranslations;
}

export interface PosCatalogItem {
  id: string;
  type: string;
  code: string;
  name: string;
  family: string | null;
  price: number | null;
  byWeight: boolean;
  hidden: boolean;
  inCatalog: boolean;
  lastSoldAt: string | null;
  inWeb: boolean;
  familyExcluded: boolean;
}

export interface PosFamily {
  source: string;
  family: string;
  count: number;
  excluded: boolean;
}

export interface PosCatalogFilter {
  q?: string;
  /** P = plato, M = menú. */
  type?: 'P' | 'M';
  soldWithinDays?: number;
  unsoldForDays?: number;
  includeExcludedFamilies?: boolean;
  includeInWeb?: boolean;
  includeRetired?: boolean;
}

const BASE = '/v1/web/carta';
const KEYS = {
  categories: ['web-carta', 'categories'],
  dishes: ['web-carta', 'dishes'],
  pos: (qs: string) => ['web-carta', 'pos', qs],
  families: ['web-carta', 'families'],
};

export function useWebCategories() {
  return useApiQuery<WebCategory[]>(KEYS.categories, `${BASE}/categories`);
}

export function useWebDishes() {
  return useApiQuery<WebDish[]>(KEYS.dishes, `${BASE}/dishes`);
}

export function usePosCatalog(f: PosCatalogFilter, enabled = true) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) {
    if (v !== undefined && v !== '' && v !== false) qs.set(k, String(v));
  }
  return useApiQuery<PosCatalogItem[]>(KEYS.pos(qs.toString()), `${BASE}/pos-catalog?${qs}`, { enabled });
}

export function usePosFamilies(enabled = true) {
  return useApiQuery<PosFamily[]>(KEYS.families, `${BASE}/pos-catalog/families`, { enabled });
}

/** Tras cualquier cambio se vuelven a pedir carta y catálogo (el «ya en la web» cambia). */
function useInvalidateCarta() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['web-carta'] });
}

export function useSaveWebCategory() {
  const invalidate = useInvalidateCarta();
  return useMutation<WebCategory, Error, { id?: string; name?: string; parentId?: string | null; visible?: boolean }>({
    mutationFn: async ({ id, ...data }) =>
      (id ? await apiClient.patch(`${BASE}/categories/${id}`, data) : await apiClient.post(`${BASE}/categories`, data)).data,
    onSuccess: invalidate,
  });
}

export function useDeleteWebCategory() {
  const invalidate = useInvalidateCarta();
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.delete(`${BASE}/categories/${id}`);
    },
    onSuccess: invalidate,
  });
}

export function useReorderWebCategories() {
  const invalidate = useInvalidateCarta();
  return useMutation<void, Error, string[]>({
    mutationFn: async (ids) => {
      await apiClient.put(`${BASE}/categories/order`, { ids });
    },
    onSettled: invalidate,
  });
}

export function useReorderWebDishes() {
  const qc = useQueryClient();
  return useMutation<void, Error, { categoryId: string; ids: string[] }>({
    mutationFn: async ({ categoryId, ids }) => {
      await apiClient.put(`${BASE}/categories/${categoryId}/dishes/order`, { ids });
    },
    // Orden optimista: el plato no «salta» de vuelta mientras se guarda.
    onMutate: ({ ids }) => {
      qc.setQueryData<WebDish[]>(KEYS.dishes, (list) =>
        list?.map((d) => (ids.includes(d.id) ? { ...d, order: ids.indexOf(d.id) } : d)),
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: KEYS.dishes }),
  });
}

export function useSaveWebDish() {
  const invalidate = useInvalidateCarta();
  return useMutation<WebDish, Error, { id?: string; data: WebDishInput }>({
    mutationFn: async ({ id, data }) =>
      (id ? await apiClient.patch(`${BASE}/dishes/${id}`, data) : await apiClient.post(`${BASE}/dishes`, data)).data,
    onSuccess: invalidate,
  });
}

export function useDeleteWebDish() {
  const invalidate = useInvalidateCarta();
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.delete(`${BASE}/dishes/${id}`);
    },
    onSuccess: invalidate,
  });
}

export function useAddDishesFromPos() {
  const invalidate = useInvalidateCarta();
  return useMutation<WebDish[], Error, { categoryId: string; posProductIds: string[] }>({
    mutationFn: async (data) => (await apiClient.post(`${BASE}/dishes/from-pos`, data)).data,
    onSuccess: invalidate,
  });
}

export function useSetFamilyExcluded() {
  const invalidate = useInvalidateCarta();
  return useMutation<PosFamily[], Error, { source: string; family: string; excluded: boolean }>({
    mutationFn: async (data) => (await apiClient.put(`${BASE}/pos-catalog/families`, data)).data,
    onSuccess: invalidate,
  });
}

export function useUploadWebPhoto() {
  return useMutation<{ photoUrl: string }, Error, File>({
    mutationFn: async (file) => {
      const form = new FormData();
      form.append('file', file);
      return (await apiClient.post(`${BASE}/photos`, form)).data;
    },
  });
}

export const DESCRIPTION_TONES = [
  { value: 'cercano', label: 'Cercano' },
  { value: 'elegante', label: 'Elegante' },
  { value: 'informal', label: 'Informal' },
] as const;
export type DescriptionTone = (typeof DESCRIPTION_TONES)[number]['value'];

/** Propuesta de descripción desde la ficha técnica del plato (no guarda). */
export function useSuggestWebDishDescription() {
  return useMutation<{ description: string | null; rejected: string | null }, Error, { id: string; tone: DescriptionTone }>({
    mutationFn: async ({ id, tone }) =>
      (await apiClient.post(`${BASE}/dishes/${id}/description-suggestion`, { tone })).data,
  });
}

/** Propuesta de traducción de un plato a los idiomas de la web (no guarda). */
export function useTranslateWebText() {
  return useMutation<WebTranslations, Error, { name: string; description: string | null; labels: string[] }>({
    mutationFn: async (data) => (await apiClient.post(`${BASE}/translate`, data)).data,
  });
}

/** Traduce y guarda lo que falta de toda la carta (sin pisar lo escrito a mano). */
/** Traduce lo que falta en la carta y en los menús de la web. */
export function useTranslateMissing() {
  const qc = useQueryClient();
  return useMutation<{ translated: number; remaining: number }, Error, void>({
    mutationFn: async () => (await apiClient.post(`${BASE}/translate-missing`)).data,
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['web-carta'] }),
        qc.invalidateQueries({ queryKey: ['web-menus'] }),
      ]),
  });
}

/** «12,50 €» o «200,00 €/kg»; sin precio, «Sin precio». */
export function formatWebPrice(amount: number | null, byWeight = false): string {
  if (amount === null) return 'Sin precio';
  const text = amount.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
  return byWeight ? `${text}/kg` : text;
}
