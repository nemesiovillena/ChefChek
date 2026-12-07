'use client';

import { useRef, useState } from 'react';
import { useNotification } from '@/components/notification-system';
import type { UpcomingProductionTask } from '@/hooks/use-dashboard-kpis';

/** Tiempo para deshacer «Hecho» antes de guardarlo. */
export const TASK_UNDO_MS = 5000;

/**
 * Marcar una tarea de preparación como hecha con margen para deshacer: la
 * tarea queda «hecha» en pantalla TASK_UNDO_MS y solo entonces se guarda. Si
 * el guardado falla, avisa y la tarea vuelve a estar pendiente. El temporizador
 * sigue aunque se cambie de página: lo pulsado se guarda igual.
 */
export function useDelayedTaskComplete(onComplete: (task: UpcomingProductionTask) => Promise<unknown>) {
  const notify = useNotification();
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const forget = (id: string) => {
    timers.current.delete(id);
    setPendingIds((ids) => ids.filter((x) => x !== id));
  };

  const markDone = (task: UpcomingProductionTask) => {
    if (timers.current.has(task.id)) return;
    setPendingIds((ids) => [...ids, task.id]);
    timers.current.set(
      task.id,
      setTimeout(() => {
        onComplete(task)
          .catch(() =>
            notify({
              type: 'error',
              title: `No se pudo marcar «${task.title}»`,
              message: 'Sigue pendiente. Vuelve a pulsar Hecho.',
            }),
          )
          .finally(() => forget(task.id));
      }, TASK_UNDO_MS),
    );
  };

  const undo = (id: string) => {
    clearTimeout(timers.current.get(id));
    forget(id);
  };

  return { isPending: (id: string) => pendingIds.includes(id), markDone, undo };
}
