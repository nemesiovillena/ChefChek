'use client';

import Link from 'next/link';
import { DatabaseBackup } from 'lucide-react';
import { useAuth } from '@/contexts/auth.context';
import { backupBaseUrl, useServerBackupStatus } from '@/hooks/use-backups';
import { ServerBackupStatusView } from '@/app/dashboard/backups/components/server-backup-status';

const MANAGER_ROLES = ['OWNER', 'ADMIN'];

/** Configuración → Copias de seguridad: solo el estado; todo lo demás está en Herramientas. */
export function BackupConfigSection() {
  const { user } = useAuth();
  const isManager = MANAGER_ROLES.includes(user?.role ?? '');
  const { data, isError } = useServerBackupStatus(backupBaseUrl(false), isManager);
  if (!isManager) return null;

  return (
    <section className="rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--on-surface)]">
        <DatabaseBackup aria-hidden className="h-5 w-5 text-[var(--primary)]" />
        Copias de seguridad
      </h2>
      <p className="mb-4 mt-1 text-sm text-[var(--on-surface-variant)]">
        ChefChek guarda cada día una copia de la base de datos fuera del servidor. Si falla, aparecerá un aviso en la
        campana, solo para propietarios y administradores.
      </p>
      <ServerBackupStatusView status={data} isError={isError} />
      <Link
        href="/dashboard/backups#copias-propias"
        className="mt-4 inline-flex min-h-11 items-center text-sm font-medium text-[var(--primary)] underline-offset-4 hover:underline"
      >
        Elegir dónde guardar tus copias, crearlas o restaurarlas (Herramientas → Copias de Seguridad)
      </Link>
    </section>
  );
}
