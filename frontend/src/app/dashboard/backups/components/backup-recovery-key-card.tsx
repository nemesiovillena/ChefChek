'use client';

import { useState } from 'react';
import { Download, KeyRound, Loader2 } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { useConfirm } from '@/contexts/confirm.context';
import {
  type BackupDestinationsOverview,
  type CreatedBackupKey,
  useConfirmBackupKey,
  useCreateBackupKey,
} from '@/hooks/use-backup-destinations';
import { downloadBlob } from '@/lib/utils';

const buttonCls =
  'inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium disabled:opacity-50';

/**
 * Clave de recuperación de las copias del restaurante. ChefChek solo guarda la
 * parte pública: la privada se enseña una vez y no se puede volver a ver.
 */
export function BackupRecoveryKeyCard({ overview }: { overview: BackupDestinationsOverview }) {
  const notify = useNotification();
  const confirm = useConfirm();
  const createKey = useCreateBackupKey();
  const confirmKey = useConfirmBackupKey();
  const [created, setCreated] = useState<CreatedBackupKey | null>(null);
  const [saved, setSaved] = useState(false);
  const hasKey = Boolean(overview.key.confirmedAt);

  const generate = async (replace: boolean) => {
    try {
      setSaved(false);
      setCreated(await createKey.mutateAsync({ replace }));
    } catch (e) {
      notify({ type: 'error', title: 'No se pudo crear la clave', message: (e as Error).message });
    }
  };

  const askReplace = () =>
    confirm({
      title: '¿Cambiar la clave?',
      description:
        'Las copias nuevas usarán la clave nueva. Guarda también la actual: sin ella no podrás leer las copias que ya están en tu cuenta.',
      confirmText: 'Crear otra clave',
      variant: 'destructive',
      onConfirm: () => generate(true),
    });

  const finish = async () => {
    if (!created) return;
    try {
      await confirmKey.mutateAsync({ recipient: created.recipient });
      setCreated(null);
      notify({ type: 'success', title: 'Clave guardada', message: 'Ya puedes conectar Bunny, Google Drive, Dropbox o S3.' });
    } catch (e) {
      notify({ type: 'error', title: 'No se pudo confirmar', message: (e as Error).message });
    }
  };

  return (
    <div className="rounded-xl border border-[var(--outline-variant)] p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--on-surface)]">
        <KeyRound aria-hidden className="h-4 w-4 text-[var(--primary)]" />
        1. Clave de recuperación
      </h3>

      {!created && (
        <>
          <p className="mt-1 text-sm text-[var(--on-surface-variant)]">
            {hasKey
              ? `Creada el ${new Date(overview.key.confirmedAt!).toLocaleDateString('es-ES')}. Las copias de tu cuenta solo se pueden leer con ella.`
              : 'Las copias se guardan cifradas en tu cuenta. Para leerlas hace falta esta clave, que solo tendrás tú: ChefChek no la guarda y no puede recuperarla.'}
          </p>
          <button
            type="button"
            onClick={() => (hasKey ? void askReplace() : void generate(false))}
            disabled={createKey.isPending}
            className={`${buttonCls} mt-3 ${hasKey ? 'border border-[var(--outline-variant)] text-[var(--on-surface)]' : 'bg-[var(--primary)] text-primary-foreground'}`}
          >
            {createKey.isPending && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
            {hasKey ? 'Cambiar la clave' : 'Crear la clave'}
          </button>
        </>
      )}

      {created && (
        <div className="mt-3 space-y-3">
          <p className="text-sm text-[var(--on-surface)]">
            Descárgala y guárdala fuera de ChefChek (por ejemplo, en un gestor de contraseñas). <strong>No se volverá a mostrar.</strong>
          </p>
          <code className="block break-all rounded-lg bg-[var(--surface-container-high)] p-3 font-mono text-xs text-[var(--on-surface)]">
            {created.recoveryKey}
          </code>
          <button
            type="button"
            onClick={() =>
              downloadBlob('clave-recuperacion-copias-chefchek.txt', new Blob([created.fileContent], { type: 'text/plain' }))
            }
            className={`${buttonCls} border border-[var(--outline-variant)] text-[var(--on-surface)]`}
          >
            <Download aria-hidden className="h-4 w-4" />
            Descargar la clave
          </button>
          <label className="flex min-h-11 items-center gap-3 text-sm text-[var(--on-surface)]">
            <input
              type="checkbox"
              checked={saved}
              onChange={(e) => setSaved(e.target.checked)}
              className="h-5 w-5 accent-[var(--primary)]"
            />
            He guardado la clave en un lugar seguro
          </label>
          <button
            type="button"
            onClick={() => void finish()}
            disabled={!saved || confirmKey.isPending}
            className={`${buttonCls} bg-[var(--primary)] text-primary-foreground`}
          >
            {confirmKey.isPending && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
            Continuar
          </button>
        </div>
      )}
    </div>
  );
}
