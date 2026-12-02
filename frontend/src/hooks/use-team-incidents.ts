'use client';

import { canManageCheckIn } from '@/app/dashboard/check-in/components/check-in-form-styles';
import { useAuth } from '@/contexts/auth.context';
import { useModules } from '@/features/modules/hooks/use-modules';
import { useSectionAccess } from '@/features/modules/hooks/use-section-access';
import type { TeamIncidents } from '@/lib/check-in-types';
import { useQueryClient } from '@tanstack/react-query';
import { useApiMutation, useApiQuery } from './use-api';

/** Cambia con los fichajes, las correcciones, los turnos y las ausencias. */
export const TEAM_INCIDENTS_KEY = ['check-in', 'incidents'];

/**
 * Incidencias del personal. Solo se piden si esta persona puede verlas: la
 * misma consulta alimenta Fichar, Inicio y el número del menú.
 */
export function useTeamIncidents() {
  const { user } = useAuth();
  const { modules, isEnabled } = useModules();
  const { canSee } = useSectionAccess();
  const allowed = canManageCheckIn(user) && modules !== null && isEnabled('check-in') && canSee('check-in');
  const query = useApiQuery<TeamIncidents>([...TEAM_INCIDENTS_KEY, user?.id ?? 'none'], '/v1/check-in/incidents', {
    enabled: allowed,
    refetchInterval: 60_000,
  });
  return { ...query, allowed };
}

/** Da por buena una incidencia de «Por corregir»: sale de la lista y del número. */
export function useReviewIncident() {
  const queryClient = useQueryClient();
  return useApiMutation<void, { employeeId: string; key: string }>('/v1/check-in/incidents/reviews', 'POST', {
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TEAM_INCIDENTS_KEY }),
  });
}
