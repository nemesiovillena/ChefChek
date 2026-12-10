'use client';

import { useState } from 'react';
import { Box, CloudUpload, Database, HardDrive } from 'lucide-react';
import { useAuth } from '@/contexts/auth.context';
import { type BackupDestinationProvider, useBackupDestinations } from '@/hooks/use-backup-destinations';
import { BackupRecoveryKeyCard } from './backup-recovery-key-card';
import { BackupBunnyDestinationCard } from './backup-bunny-destination-card';
import { BackupGoogleDriveDestinationCard } from './backup-google-drive-destination-card';
import { BackupDropboxDestinationCard } from './backup-dropbox-destination-card';
import { BackupS3DestinationCard } from './backup-s3-destination-card';
import { BackupDestinationRunPanel } from './backup-destination-run-panel';

const MANAGER_ROLES = ['OWNER', 'ADMIN'];
export const OWN_DESTINATIONS_ANCHOR = 'copias-propias';

const OPTIONS: { id: BackupDestinationProvider; label: string; icon: typeof CloudUpload }[] = [
  { id: 'BUNNY', label: 'Bunny', icon: CloudUpload },
  { id: 'GOOGLE_DRIVE', label: 'Google Drive', icon: HardDrive },
  { id: 'DROPBOX', label: 'Dropbox', icon: Box },
  { id: 'S3', label: 'S3 (R2, Backblaze…)', icon: Database },
];

/**
 * Dónde guarda el restaurante su copia cifrada: en uno o en varios sitios a la
 * vez. Cada sitio recibe la misma copia y un fallo en uno no afecta a los demás.
 * Un sitio conectado sigue marcado; para quitarlo se desconecta en su tarjeta.
 */
export function BackupOwnDestinationsSection() {
  const { user } = useAuth();
  const isManager = MANAGER_ROLES.includes(user?.role ?? '');
  const destinations = useBackupDestinations(isManager);
  const [chosen, setChosen] = useState<BackupDestinationProvider[]>([]);
  if (!isManager) return null;

  const overview = destinations.data;
  const statusOf = { BUNNY: overview?.bunny, GOOGLE_DRIVE: overview?.googleDrive, DROPBOX: overview?.dropbox, S3: overview?.s3 };
  const isConnected = (id: BackupDestinationProvider) => Boolean(statusOf[id]);
  const isSelected = (id: BackupDestinationProvider) => isConnected(id) || chosen.includes(id);
  const toggle = (id: BackupDestinationProvider) =>
    setChosen((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  return (
    <section
      id={OWN_DESTINATIONS_ANCHOR}
      className="mb-6 scroll-mt-24 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-5"
    >
      <h2 className="text-lg font-semibold text-[var(--on-surface)]">Dónde guardar tus copias</h2>
      <p className="mb-4 mt-1 text-sm text-[var(--on-surface-variant)]">
        Además de las copias de ChefChek, cada noche se guarda una copia cifrada de tus datos, imágenes y adjuntos en
        tu propia cuenta. Así los tienes aunque ChefChek no esté disponible. El espacio corre de tu cuenta.
      </p>
      {destinations.isError && (
        <p role="alert" className="text-sm text-[var(--error)]">
          No se pudo cargar la configuración de tus copias.
        </p>
      )}
      {overview && (
        <div className="space-y-3">
          <BackupRecoveryKeyCard overview={overview} />
          <fieldset className="rounded-xl border border-[var(--outline-variant)] p-4">
            <legend className="px-1 text-sm font-semibold text-[var(--on-surface)]">
              2. Elige dónde guardarlas
            </legend>
            <p className="mb-2 text-xs text-[var(--on-surface-variant)]">
              Puedes marcar varios: cada uno recibe la misma copia y, si uno falla, los demás la guardan igual.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {OPTIONS.map(({ id, label, icon: Icon }) => (
                <label
                  key={id}
                  className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm has-[:disabled]:cursor-default ${
                    isSelected(id)
                      ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--on-surface)]'
                      : 'border-[var(--outline-variant)] text-[var(--on-surface)]'
                  }`}
                >
                  <input
                    type="checkbox"
                    value={id}
                    checked={isSelected(id)}
                    disabled={isConnected(id)}
                    onChange={() => toggle(id)}
                    className="h-4 w-4 accent-[var(--primary)]"
                  />
                  <Icon aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                  {label}
                  {isConnected(id) && <span className="ml-auto text-xs text-[var(--on-surface-variant)]">Conectado</span>}
                </label>
              ))}
            </div>
          </fieldset>
          {isSelected('BUNNY') && <BackupBunnyDestinationCard overview={overview} />}
          {isSelected('GOOGLE_DRIVE') && <BackupGoogleDriveDestinationCard overview={overview} />}
          {isSelected('DROPBOX') && <BackupDropboxDestinationCard overview={overview} />}
          {isSelected('S3') && <BackupS3DestinationCard overview={overview} />}
          <BackupDestinationRunPanel overview={overview} />
        </div>
      )}
    </section>
  );
}
