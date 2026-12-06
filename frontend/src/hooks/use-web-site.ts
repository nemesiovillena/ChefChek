'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';
import { useApiQuery } from './use-api';

/** Configuración de la web pública del restaurante (módulo Web). */
export interface WebSiteSettings {
  customDomain: string | null;
  templateKey: string;
  published: boolean;
  sections: Record<string, boolean>;
  defaultLocale: string;
  locales: string[];
  updatedAt: string;
  options: {
    templates: { key: string; name: string; description: string; available: boolean }[];
    sections: { key: string; label: string }[];
    locales: { code: string; name: string }[];
  };
}

export type WebSiteUpdate = Partial<
  Pick<WebSiteSettings, 'templateKey' | 'published' | 'sections' | 'locales'> & { customDomain: string | null }
>;

const BASE = '/v1/web/site';
const KEY = ['web-site'];

export function useWebSite() {
  return useApiQuery<WebSiteSettings>(KEY, BASE);
}

export function useUpdateWebSite() {
  const qc = useQueryClient();
  return useMutation<WebSiteSettings, Error, WebSiteUpdate>({
    mutationFn: async (data) => (await apiClient.patch(BASE, data)).data,
    onSuccess: (site) => qc.setQueryData(KEY, site),
  });
}

/** Enlace firmado para ver la web en borrador (caduca a las 24 h). */
export function useWebSitePreview() {
  return useMutation<{ url: string; expiresAt: string }, Error, void>({
    mutationFn: async () => (await apiClient.post(`${BASE}/preview`)).data,
  });
}
