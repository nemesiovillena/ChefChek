'use client';

import { HardDrive, Loader2 } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { useConfirm } from '@/contexts/confirm.context';
import {
  type BackupDestinationsOverview,
  useDisconnectGoogleDrive,
  useStartGoogleDrive,
  useTestGoogleDrive,
} from '@/hooks/use-backup-destinations';

const primaryBtn =
  'inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50';
const secondaryBtn =
  'inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--outline-variant)] px-4 py-2 text-sm font-medium text-[var(--on-surface)] hover:bg-[var(--surface-container-low)] disabled:opacity-50';

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca';

/** Conexión con el Google Drive del restaurante y estado de sus copias. */
export function BackupGoogleDriveDestinationCard({ overview }: { overview: BackupDestinationsOverview }) {
  const notify = useNotification();
  const confirm = useConfirm();
  const start = useStartGoogleDrive();
  const test = useTestGoogleDrive();
  const disconnect = useDisconnectGoogleDrive();
  const drive = overview.googleDrive;
  const keyReady = Boolean(overview.key.confirmedAt);

  const goToGoogle = async () => {
    try {
      const { url } = await start.mutateAsync();
      window.location.assign(url);
    } catch (e) {
      notify({ type: 'error', title: 'No se pudo abrir Google', message: (e as Error).message });
    }
  };

  const run = async (action: () => Promise<unknown>, success: string, failure: string) => {
    try {
      await action();
      notify({ type: 'success', title: success, message: '' });
    } catch (e) {
      notify({ type: 'error', title: failure, message: (e as Error).message });
    }
  };

  const askDisconnect = () =>
    confirm({
      title: '¿Desconectar Google Drive?',
      description:
        'ChefChek dejará de guardar copias en tu Drive y retirará su permiso. Las copias que ya están en la carpeta «ChefChek copias» no se borran.',
      confirmText: 'Desconectar',
      variant: 'destructive',
      onConfirm: async () => {
        await run(() => disconnect.mutateAsync(), 'Google Drive desconectado', 'No se pudo desconectar');
      },
    });

  const connectButton = (label: string) => (
    <button type="button" onClick={() => void goToGoogle()} disabled={start.isPending} className={primaryBtn}>
      {start.isPending && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
      {label}
    </button>
  );

  return (
    <div className="rounded-xl border border-[var(--outline-variant)] p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--on-surface)]">
        <HardDrive aria-hidden className="h-4 w-4 text-[var(--primary)]" />
        Tu Google Drive
      </h3>

      {!overview.googleDriveAvailable && !drive && (
        <p className="mt-1 text-sm text-[var(--on-surface-variant)]">
          Todavía no está disponible en este servidor. Mientras tanto, puedes usar Bunny.
        </p>
      )}

      {overview.googleDriveAvailable && !keyReady && (
        <p className="mt-1 text-sm text-[var(--on-surface-variant)]">Primero crea y guarda la clave de recuperación.</p>
      )}

      {overview.googleDriveAvailable && keyReady && !drive && (
        <div className="mt-1 space-y-3 text-sm text-[var(--on-surface-variant)]">
          <p>
            Cada noche, ChefChek guardará una copia cifrada en la carpeta «ChefChek copias» de tu Google Drive. Google te
            pedirá permiso: ChefChek solo podrá ver los archivos que cree él, no el resto de tu Drive.
          </p>
          {connectButton('Conectar Google Drive')}
        </div>
      )}

      {drive && (
        <div className="mt-2 space-y-3 text-sm">
          <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Cuenta</dt>
              <dd className="break-all text-[var(--on-surface)]">{drive.zoneName}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Última copia correcta</dt>
              <dd className="text-[var(--on-surface)]">{formatDate(drive.lastSuccessAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Subidas a tu Drive</dt>
              <dd className="text-[var(--on-surface)]">
                {drive.uploadedTotal.count} copias · {(Number(drive.uploadedTotal.bytes) / 1024 / 1024).toFixed(1)} MB
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Carpeta</dt>
              <dd className="text-[var(--on-surface)]">ChefChek copias</dd>
            </div>
          </dl>
          {drive.lastError && (
            <p role="alert" className="rounded-lg bg-[var(--error-container)] p-3 text-[var(--on-error-container)]">
              La última copia en tu Drive falló: {drive.lastError}
            </p>
          )}
          <p className="text-xs text-[var(--on-surface-variant)]">
            ChefChek no borra copias antiguas. Cada copia ocupa espacio de tu Google Drive.
          </p>
          <div className="flex flex-wrap gap-2">
            {overview.googleDriveAvailable && (
              <button
                type="button"
                disabled={test.isPending}
                onClick={() => void run(() => test.mutateAsync(), 'La conexión funciona', 'La prueba ha fallado')}
                className={secondaryBtn}
              >
                {test.isPending && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
                Probar conexión
              </button>
            )}
            {overview.googleDriveAvailable && keyReady && drive.lastError && connectButton('Volver a conectar')}
            <button type="button" onClick={() => void askDisconnect()} className={secondaryBtn}>
              Desconectar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
