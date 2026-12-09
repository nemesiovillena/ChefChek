'use client';

import type { ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { useConfirm } from '@/contexts/confirm.context';
import type { BackupDestinationStatus } from '@/hooks/use-backup-destinations';

const primaryBtn =
  'inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50';
const secondaryBtn =
  'inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--outline-variant)] px-4 py-2 text-sm font-medium text-[var(--on-surface)] hover:bg-[var(--surface-container-low)] disabled:opacity-50';

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca';

interface Mutation<T> {
  mutateAsync: () => Promise<T>;
  isPending: boolean;
}

export interface BackupAccountDestinationCardProps {
  /** «Google Drive», «Dropbox». */
  name: string;
  icon: ReactNode;
  status: BackupDestinationStatus | null;
  /** El servidor tiene configurada la app del proveedor. */
  available: boolean;
  keyReady: boolean;
  /** Dónde quedan las copias en su cuenta, para enseñarlo. */
  folder: string;
  /** Qué podrá ver ChefChek en su cuenta, dicho al pedir permiso. */
  permissionNote: string;
  start: Mutation<{ url: string }>;
  test: Mutation<void>;
  disconnect: Mutation<void>;
}

/**
 * Conexión con una cuenta del restaurante que se autoriza en la web del
 * proveedor (Google Drive, Dropbox) y estado de sus copias.
 */
export function BackupAccountDestinationCard(props: BackupAccountDestinationCardProps) {
  const { name, icon, status, available, keyReady, folder, start, test, disconnect } = props;
  const notify = useNotification();
  const confirm = useConfirm();

  const goToProvider = async () => {
    try {
      const { url } = await start.mutateAsync();
      window.location.assign(url);
    } catch (e) {
      notify({ type: 'error', title: `No se pudo abrir ${name}`, message: (e as Error).message });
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
      title: `¿Desconectar ${name}?`,
      description: `ChefChek dejará de guardar copias en tu ${name} y retirará su permiso. Las copias que ya están en «${folder}» no se borran.`,
      confirmText: 'Desconectar',
      variant: 'destructive',
      onConfirm: async () => {
        await run(() => disconnect.mutateAsync(), `${name} desconectado`, 'No se pudo desconectar');
      },
    });

  const connectButton = (label: string) => (
    <button type="button" onClick={() => void goToProvider()} disabled={start.isPending} className={primaryBtn}>
      {start.isPending && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
      {label}
    </button>
  );

  return (
    <div className="rounded-xl border border-[var(--outline-variant)] p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--on-surface)]">
        {icon}
        Tu {name}
      </h3>

      {!available && !status && (
        <p className="mt-1 text-sm text-[var(--on-surface-variant)]">Todavía no está disponible en este servidor.</p>
      )}

      {available && !keyReady && (
        <p className="mt-1 text-sm text-[var(--on-surface-variant)]">Primero crea y guarda la clave de recuperación.</p>
      )}

      {available && keyReady && !status && (
        <div className="mt-1 space-y-3 text-sm text-[var(--on-surface-variant)]">
          <p>
            Cada noche, ChefChek guardará una copia cifrada en «{folder}» de tu {name}. {props.permissionNote}
          </p>
          {connectButton(`Conectar ${name}`)}
        </div>
      )}

      {status && (
        <div className="mt-2 space-y-3 text-sm">
          <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Cuenta</dt>
              <dd className="break-all text-[var(--on-surface)]">{status.zoneName}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Última copia correcta</dt>
              <dd className="text-[var(--on-surface)]">{formatDate(status.lastSuccessAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Subidas a tu {name}</dt>
              <dd className="text-[var(--on-surface)]">
                {status.uploadedTotal.count} copias · {(Number(status.uploadedTotal.bytes) / 1024 / 1024).toFixed(1)} MB
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Carpeta</dt>
              <dd className="text-[var(--on-surface)]">{folder}</dd>
            </div>
          </dl>
          {status.lastError && (
            <p role="alert" className="rounded-lg bg-[var(--error-container)] p-3 text-[var(--on-error-container)]">
              La última copia en tu {name} falló: {status.lastError}
            </p>
          )}
          <p className="text-xs text-[var(--on-surface-variant)]">
            ChefChek no borra copias antiguas. Cada copia ocupa espacio de tu {name}.
          </p>
          <div className="flex flex-wrap gap-2">
            {available && (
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
            {available && keyReady && status.lastError && connectButton('Volver a conectar')}
            <button type="button" onClick={() => void askDisconnect()} className={secondaryBtn}>
              Desconectar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
