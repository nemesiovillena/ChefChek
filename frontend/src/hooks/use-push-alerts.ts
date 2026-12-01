'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/auth.context';
import apiClient from '@/lib/api-client';
import {
  activatePush,
  getPushDeviceState,
  unsubscribeThisBrowser,
  type PushPlatform,
} from '@/lib/push-device';
import { resolveErrorMessage, useApiQuery } from './use-api';

const BASE = '/v1/push';
const KEY = ['push-alerts'];

export interface PushDevice {
  id: string;
  endpointHash: string;
  platform: PushPlatform;
  name: string;
  createdAt: string;
  /** Último envío aceptado por el servicio push; no prueba que llegara al móvil. */
  lastAcceptedAt: string | null;
}

export type PushPreferences = Record<'entry' | 'exit' | 'approvals' | 'schedule', boolean>;

export type PushState =
  | { allowed: false }
  | {
      allowed: true;
      /** null = el servidor todavía no tiene configurados los avisos. */
      publicKey: string | null;
      /** Interruptor general de los avisos automáticos. */
      alertsEnabled: boolean;
      devices: PushDevice[];
      preferences: PushPreferences;
    };

export type PushTestStatus = 'SENT' | 'GONE' | 'RETRY' | 'FAILED' | 'UNKNOWN';

/** Avisos de la cuenta que ha iniciado sesión: si puede recibirlos, sus dispositivos y sus preferencias. */
export function usePushState() {
  const { user } = useAuth();
  const enabled = !!user && !user.isSharedAccount && ['OWNER', 'ADMIN'].includes(user.role);
  return useApiQuery<PushState>([...KEY, 'state', user?.id ?? 'none'], BASE, { enabled });
}

/** Qué admite este navegador y si ya está activado. Se revisa al volver a la app. */
export function usePushDeviceState() {
  return useQuery({
    queryKey: [...KEY, 'device'],
    queryFn: getPushDeviceState,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  });
}

function usePushMutation<TInput, TResult = void>(mutationFn: (input: TInput) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation<TResult, Error, TInput>({
    mutationFn: async (input) => {
      try {
        return await mutationFn(input);
      } catch (error) {
        throw new Error(resolveErrorMessage(error, 'No se ha podido completar. Inténtalo de nuevo.'));
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

export const useActivatePush = () => usePushMutation((publicKey: string) => activatePush(publicKey));

export const useRemovePushDevice = () =>
  usePushMutation(async ({ id, isThisDevice }: { id: string; isThisDevice: boolean }) => {
    await apiClient.delete(`${BASE}/devices/${id}`);
    if (isThisDevice) await unsubscribeThisBrowser();
  });

export const useRenamePushDevice = () =>
  usePushMutation(async ({ id, name }: { id: string; name: string }) => {
    await apiClient.patch(`${BASE}/devices/${id}`, { name });
  });

export const useTestPush = () =>
  usePushMutation(
    async (id: string) => (await apiClient.post<{ status: PushTestStatus }>(`${BASE}/devices/${id}/test`)).data.status,
  );

export const useSavePushPreferences = () =>
  usePushMutation(async (preferences: PushPreferences) => {
    await apiClient.put(`${BASE}/preferences`, preferences);
  });
