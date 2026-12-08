'use client';

import { Loader2 } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { type BackupDestinationsOverview, useRunDestinationBackup } from '@/hooks/use-backup-destinations';
import { BackupDestinationUploads } from './backup-destination-uploads';

/** «Copiar ahora» a todos los destinos conectados y últimas copias enviadas. */
export function BackupDestinationRunPanel({ overview }: { overview: BackupDestinationsOverview }) {
  const notify = useNotification();
  const runNow = useRunDestinationBackup();
  if (!overview.bunny && !overview.googleDrive) return null;
  const busy = overview.running || runNow.isPending;

  const start = async () => {
    try {
      await runNow.mutateAsync();
      notify({ type: 'success', title: 'Copia en marcha', message: '' });
    } catch (e) {
      notify({ type: 'error', title: 'No se pudo empezar la copia', message: (e as Error).message });
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-[var(--outline-variant)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--on-surface)]">3. Copias enviadas a tu cuenta</h3>
        <button
          type="button"
          disabled={busy}
          onClick={() => void start()}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
        >
          {busy && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
          {overview.running ? 'Copiando…' : 'Copiar ahora'}
        </button>
      </div>
      <BackupDestinationUploads uploads={overview.uploads} />
    </div>
  );
}
