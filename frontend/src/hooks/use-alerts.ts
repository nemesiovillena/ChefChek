'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';
import { useApiQuery } from './use-api';

const BASE_URL = '/v1/alerts';

export interface AlertItem {
  id: string;
  type: 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';
  title: string;
  message: string;
  createdAt: string;
  tenantId: string;
  read: boolean;
  entityType?: string;
  entityId?: string;
}

/** Histórico de alertas de negocio (cambios de precio, etc.) para hidratar la campana de Notificaciones al cargar. */
export function useAlerts(limit = 50, { unreadOnly = false, enabled = true }: { unreadOnly?: boolean; enabled?: boolean } = {}) {
  const queryClient = useQueryClient();

  // unreadOnly: solo los no leídos (la lista de gerencia los cuenta y agrupa todos).
  const query = useApiQuery<AlertItem[]>(
    ['alerts', String(limit), unreadOnly ? 'unread' : 'all'],
    `${BASE_URL}?limit=${limit}${unreadOnly ? '&unread=true' : ''}`,
    { enabled },
  );

  const markAsReadMutation = useMutation<AlertItem, Error, string>({
    mutationFn: async (id) => (await apiClient.patch<AlertItem>(`${BASE_URL}/${id}/read`, {})).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['alerts'] }),
  });

  // Varios de una vez: una petición y una recarga, aunque sean cientos.
  const markManyAsReadMutation = useMutation<unknown, Error, string[]>({
    mutationFn: async (ids) => (await apiClient.patch(`${BASE_URL}/read`, { ids })).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['alerts'] }),
  });

  return {
    alerts: query.data ?? [],
    isLoading: query.isLoading,
    markAsRead: markAsReadMutation.mutateAsync,
    markManyAsRead: markManyAsReadMutation.mutateAsync,
  };
}
