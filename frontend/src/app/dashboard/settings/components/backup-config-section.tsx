'use client';

import Link from 'next/link';
import { DatabaseBackup } from 'lucide-react';
import { useAuth } from '@/contexts/auth.context';
import { backupBaseUrl, useServerBackupStatus } from '@/hooks/use-backups';
import { ServerBackupStatusView } from '@/app/dashboard/backups/components/server-backup-status';
import { useBackupDestinations } from '@/hooks/use-backup-destinations';
import { BackupRecoveryKeyCard } from './backup-recovery-key-card';
import { BackupBunnyDestinationCard } from './backup-bunny-destination-card';
import { BackupGoogleDriveDestinationCard } from './backup-google-drive-destination-card';
import { BackupDestinationRunPanel } from './backup-destination-run-panel';

const MANAGER_ROLES = ['OWNER', 'ADMIN'];

/** Configuración → Copias de seguridad. Crear y restaurar sigue en su página. */
export function BackupConfigSection() {
  const { user } = useAuth();
  const isManager = MANAGER_ROLES.includes(user?.role ?? '');
  const { data, isError } = useServerBackupStatus(backupBaseUrl(false), isManager);
  const destinations = useBackupDestinations(isManager);
  if (!isManager) return null;

  return (
    <section className="rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--on-surface)]">
        <DatabaseBackup aria-hidden className="h-5 w-5 text-[var(--primary)]" />
        Copias de seguridad
      </h2>
      <p className="mb-4 mt-1 text-sm text-[var(--on-surface-variant)]">
        ChefChek guarda cada día una copia de la base de datos fuera del servidor. No incluye las imágenes ni los
        archivos adjuntos. Si falla, aparecerá un aviso en la campana, solo para propietarios y administradores.
      </p>
      <ServerBackupStatusView status={data} isError={isError} />
      <h3 className="mt-6 text-base font-semibold text-[var(--on-surface)]">Copia en tu propia cuenta</h3>
      <p className="mb-3 mt-1 text-sm text-[var(--on-surface-variant)]">
        Además de las copias de ChefChek, puedes guardar cada noche una copia cifrada en tu cuenta de Bunny, en tu
        Google Drive o en los dos. Así tienes tus datos aunque ChefChek no esté disponible. El espacio corre de tu cuenta.
      </p>
      {destinations.isError && (
        <p role="alert" className="text-sm text-[var(--error)]">
          No se pudo cargar la configuración de tus copias.
        </p>
      )}
      {destinations.data && (
        <div className="space-y-3">
          <BackupRecoveryKeyCard overview={destinations.data} />
          <h4 className="pt-2 text-sm font-semibold text-[var(--on-surface)]">
            2. Dónde guardarlas: Bunny, Google Drive o los dos
          </h4>
          <BackupBunnyDestinationCard overview={destinations.data} />
          <BackupGoogleDriveDestinationCard overview={destinations.data} />
          <BackupDestinationRunPanel overview={destinations.data} />
        </div>
      )}
      <Link
        href="/dashboard/backups"
        className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-[var(--primary)] underline-offset-4 hover:underline"
      >
        Crear, descargar o restaurar copias
      </Link>
    </section>
  );
}
