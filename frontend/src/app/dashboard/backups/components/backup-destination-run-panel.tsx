'use client';

import { Loader2 } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import {
  type BackupDestinationProvider,
  type BackupDestinationsOverview,
  useRunDestinationBackup,
} from '@/hooks/use-backup-destinations';
import { BackupDestinationUploads } from './backup-destination-uploads';

const runBtn =
  'inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--outline-variant)] px-4 py-2 text-sm font-medium text-[var(--on-surface)] hover:bg-[var(--surface-container-low)] disabled:cursor-not-allowed disabled:opacity-50';

/** «Copiar ahora» en el destino que se elija y últimas copias enviadas. */
export function BackupDestinationRunPanel({ overview }: { overview: BackupDestinationsOverview }) {
  const notify = useNotification();
  const runNow = useRunDestinationBackup();
  const connected: { provider: BackupDestinationProvider; name: string; running: boolean }[] = [
    { provider: 'BUNNY' as const, name: 'Bunny', status: overview.bunny },
    { provider: 'GOOGLE_DRIVE' as const, name: 'Google Drive', status: overview.googleDrive },
    { provider: 'DROPBOX' as const, name: 'Dropbox', status: overview.dropbox },
    { provider: 'S3' as const, name: 'S3', status: overview.s3 },
  ].flatMap(({ status, ...d }) => (status ? [{ ...d, running: status.running }] : []));
  if (connected.length === 0) return null;

  const start = async (provider: BackupDestinationProvider, name: string) => {
    try {
      await runNow.mutateAsync({ provider });
      notify({ type: 'success', title: `Copiando en ${name}`, message: '' });
    } catch (e) {
      notify({ type: 'error', title: `No se pudo empezar la copia en ${name}`, message: (e as Error).message });
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-[var(--outline-variant)] p-4">
      <h3 className="text-sm font-semibold text-[var(--on-surface)]">3. Copias enviadas a tu cuenta</h3>
      <p className="text-sm text-[var(--on-surface-variant)]">
        Cada noche se hace sola una copia en todos tus destinos. Para probar uno, cópialo ahora solo ahí:
      </p>
      <div className="flex flex-wrap gap-2">
        {connected.map(({ provider, name, running }) => {
          const pending = runNow.isPending && runNow.variables?.provider === provider;
          return (
            <button
              key={provider}
              type="button"
              disabled={running || pending}
              onClick={() => void start(provider, name)}
              className={runBtn}
            >
              {(running || pending) && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
              {running ? `Copiando en ${name}…` : `Copiar ahora en ${name}`}
            </button>
          );
        })}
      </div>
      <BackupDestinationUploads uploads={overview.uploads} />
    </div>
  );
}
