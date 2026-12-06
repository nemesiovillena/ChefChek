import { useMutation, useQueryClient } from '@tanstack/react-query';
import apiClient from '@/lib/api-client';
import { useApiQuery } from './use-api';

export type SalaTaskStatus = 'PENDIENTE' | 'EN_CURSO' | 'COMPLETADO';

/** Servicio del evento. Obligatorio al crear; las notificaciones antiguas no lo tienen. */
export type SalaMealService = 'MEDIODIA' | 'NOCHE';

export const SALA_MEAL_SERVICE_LABELS: Record<SalaMealService, string> = {
  MEDIODIA: 'Mediodía',
  NOCHE: 'Noche',
};

export interface SalaTask {
  id: string;
  title: string;
  eventDate: string;
  mealService: SalaMealService | null;
  guestCount: string | null;
  customerName: string | null;
  customerPhone: string | null;
  customerEmail: string | null;
  menuNotes: string | null;
  observations: string | null;
  allergies: string | null;
  status: SalaTaskStatus;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface SalaTaskInput {
  title: string;
  eventDate: string;
  mealService: SalaMealService | null;
  guestCount?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  menuNotes?: string | null;
  observations?: string | null;
  allergies?: string | null;
  status?: SalaTaskStatus;
}

const QUERY_KEY = ['sala-tasks'];

// Orden por cercanía a hoy: primero los eventos de hoy en adelante (el más
// próximo arriba) y después los ya pasados (el más reciente arriba), para que
// un evento antiguo sin cerrar no tape lo que viene. Dentro del mismo día va
// primero el mediodía y después la noche (las antiguas sin servicio, entre
// medias); también en los pasados. Empates por orden de creación. Rige en la
// card del dashboard y en las columnas del Kanban.
const MEAL_SERVICE_RANK: Record<SalaMealService, number> = { MEDIODIA: 0, NOCHE: 2 };
const mealServiceRank = (task: SalaTask): number =>
  task.mealService ? MEAL_SERVICE_RANK[task.mealService] : 1;

export function compareSalaTasksByEventDate(a: SalaTask, b: SalaTask): number {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const today = startOfToday.getTime();
  const aTime = new Date(a.eventDate).getTime();
  const bTime = new Date(b.eventDate).getTime();
  const aPast = aTime < today;
  const bPast = bTime < today;

  if (aPast !== bPast) return aPast ? 1 : -1;
  const byDate = aPast ? bTime - aTime : aTime - bTime;
  if (byDate !== 0) return byDate;
  const byService = mealServiceRank(a) - mealServiceRank(b);
  return byService !== 0
    ? byService
    : new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
}

// «Esta semana» = hoy y los 6 días siguientes (no de lunes a domingo: un
// sábado se sigue viendo hasta el viernes siguiente).
const WEEK_DAYS = 7;
const WEEKDAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/** Días entre hoy y el día del evento (negativo = pasado), en hora local. */
function daysFromToday(eventDate: string): number {
  const event = new Date(eventDate);
  event.setHours(0, 0, 0, 0);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((event.getTime() - today.getTime()) / 86_400_000);
}

/** «Hoy», «Mañana» o el día de la semana si cae en los próximos 7 días; si no, null. */
export function salaTaskDayLabel(task: SalaTask): string | null {
  const days = daysFromToday(task.eventDate);
  if (days < 0 || days >= WEEK_DAYS) return null;
  if (days === 0) return 'Hoy';
  if (days === 1) return 'Mañana';
  return WEEKDAY_NAMES[new Date(task.eventDate).getDay()];
}

export interface SalaTaskSection {
  key: 'week' | 'later' | 'past';
  label: string;
  tasks: SalaTask[];
}

/**
 * Parte una lista ya ordenada (compareSalaTasksByEventDate) en bloques
 * «Esta semana», «Más adelante» y «Pasadas», sin los vacíos. El orden de la
 * lista ya los deja seguidos, así que cada bloque conserva su orden.
 */
export function groupSalaTasksByWeek(tasks: SalaTask[]): SalaTaskSection[] {
  const sections: SalaTaskSection[] = [
    { key: 'week', label: 'Esta semana', tasks: [] },
    { key: 'later', label: 'Más adelante', tasks: [] },
    { key: 'past', label: 'Pasadas', tasks: [] },
  ];
  for (const task of tasks) {
    const days = daysFromToday(task.eventDate);
    sections[days < 0 ? 2 : days < WEEK_DAYS ? 0 : 1].tasks.push(task);
  }
  return sections.filter((section) => section.tasks.length > 0);
}

export function useSalaTasks(enabled: boolean = true) {
  return useApiQuery<SalaTask[]>(QUERY_KEY, '/v1/sala-tasks', { enabled });
}

export function useCreateSalaTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (input: SalaTaskInput) => {
      const response = await apiClient.post<SalaTask>('/v1/sala-tasks', input);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });
}

export function useUpdateSalaTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ id, ...input }: SalaTaskInput & { id: string }) => {
      const response = await apiClient.patch<SalaTask>(`/v1/sala-tasks/${id}`, input);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });
}

export function useDeleteSalaTask() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (id: string) => {
      const response = await apiClient.delete(`/v1/sala-tasks/${id}`);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });
}

export function useReorderSalaTasks() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (items: { id: string; status: SalaTaskStatus; sortOrder: number }[]) => {
      const response = await apiClient.patch('/v1/sala-tasks/reorder', { items });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    },
  });
}
