'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';
import { useApiQuery } from './use-api';

/** Menús de la web pública (módulo Web) y sus grupos. */

export type MenuTranslations = Record<string, Record<string, string | undefined>>;

export interface WebMenuGroup {
  id: string;
  name: string;
  description: string | null;
  hasPassword: boolean;
  visible: boolean;
  order: number;
  translations: MenuTranslations;
}

export interface WebMenu {
  id: string;
  groupId: string | null;
  name: string;
  slug: string;
  label: string | null;
  photoUrl: string | null;
  posProduct: { id: string; code: string; name: string } | null;
  manualPrice: number | null;
  price: {
    amount: number | null;
    source: 'chefchek' | 'tpv' | null;
    posAmount: number | null;
    available: boolean;
  };
  differsFromPos: boolean;
  availabilityTag: string | null;
  info: string | null;
  schedule: string | null;
  weekDays: number[];
  startDate: string | null;
  endDate: string | null;
  descriptionHtml: string | null;
  pdfUrl: string | null;
  visible: boolean;
  order: number;
  translations: MenuTranslations;
  published: boolean;
}

export type WebMenuInput = Partial<
  Omit<WebMenu, 'id' | 'posProduct' | 'price' | 'differsFromPos' | 'published' | 'order'> & {
    posProductId: string | null;
  }
>;

export interface WebMenuGroupInput {
  name?: string;
  description?: string | null;
  visible?: boolean;
  /** Nueva contraseña; null la quita. */
  password?: string | null;
  translations?: MenuTranslations;
}

const BASE = '/v1/web/menus';
const KEYS = { menus: ['web-menus', 'list'], groups: ['web-menus', 'groups'] };

export function useWebMenus() {
  return useApiQuery<WebMenu[]>(KEYS.menus, BASE);
}

export function useWebMenuGroups() {
  return useApiQuery<WebMenuGroup[]>(KEYS.groups, `${BASE}/groups`);
}

function useInvalidateMenus() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['web-menus'] });
}

export function useSaveWebMenu() {
  const invalidate = useInvalidateMenus();
  return useMutation<WebMenu, Error, { id?: string; data: WebMenuInput }>({
    mutationFn: async ({ id, data }) =>
      (id ? await apiClient.patch(`${BASE}/${id}`, data) : await apiClient.post(BASE, data)).data,
    onSuccess: invalidate,
  });
}

export function useDeleteWebMenu() {
  const invalidate = useInvalidateMenus();
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.delete(`${BASE}/${id}`);
    },
    onSuccess: invalidate,
  });
}

export function useReorderWebMenus() {
  const qc = useQueryClient();
  return useMutation<void, Error, { groupId: string | null; ids: string[] }>({
    mutationFn: async (data) => {
      await apiClient.put(`${BASE}/order`, data);
    },
    // Orden optimista: el menú no «salta» de vuelta mientras se guarda.
    onMutate: ({ ids }) => {
      qc.setQueryData<WebMenu[]>(KEYS.menus, (list) =>
        list?.map((m) => (ids.includes(m.id) ? { ...m, order: ids.indexOf(m.id) } : m)),
      );
    },
    onSettled: () => qc.invalidateQueries({ queryKey: KEYS.menus }),
  });
}

export function useSaveWebMenuGroup() {
  const invalidate = useInvalidateMenus();
  return useMutation<WebMenuGroup, Error, { id?: string; data: WebMenuGroupInput }>({
    mutationFn: async ({ id, data }) =>
      (id ? await apiClient.patch(`${BASE}/groups/${id}`, data) : await apiClient.post(`${BASE}/groups`, data)).data,
    onSuccess: invalidate,
  });
}

export function useDeleteWebMenuGroup() {
  const invalidate = useInvalidateMenus();
  return useMutation<void, Error, string>({
    mutationFn: async (id) => {
      await apiClient.delete(`${BASE}/groups/${id}`);
    },
    onSuccess: invalidate,
  });
}

export function useReorderWebMenuGroups() {
  const invalidate = useInvalidateMenus();
  return useMutation<void, Error, string[]>({
    mutationFn: async (ids) => {
      await apiClient.put(`${BASE}/groups/order`, { ids });
    },
    onSettled: invalidate,
  });
}

/** Sube una foto o un PDF y devuelve su URL. */
export function useUploadWebMenuFile() {
  return useMutation<{ url: string }, Error, File>({
    mutationFn: async (file) => {
      const form = new FormData();
      form.append('file', file);
      return (await apiClient.post(`${BASE}/files`, form)).data;
    },
  });
}

/** Propuesta de traducción de un menú a los idiomas de la web (no guarda). */
export function useTranslateWebMenu() {
  return useMutation<MenuTranslations, Error, Record<string, string | null>>({
    mutationFn: async (fields) => (await apiClient.post(`${BASE}/translate`, { fields })).data,
  });
}

export const WEEK_DAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
export const WEEK_DAY_NAMES = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
