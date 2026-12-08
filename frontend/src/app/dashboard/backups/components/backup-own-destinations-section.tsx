'use client';

import { useState } from 'react';
import { CloudUpload, HardDrive } from 'lucide-react';
import { useAuth } from '@/contexts/auth.context';
import { type BackupDestinationProvider, useBackupDestinations } from '@/hooks/use-backup-destinations';
import { BackupRecoveryKeyCard } from './backup-recovery-key-card';
import { BackupBunnyDestinationCard } from './backup-bunny-destination-card';
import { BackupGoogleDriveDestinationCard } from './backup-google-drive-destination-card';
import { BackupDestinationRunPanel } from './backup-destination-run-panel';

const MANAGER_ROLES = ['OWNER', 'ADMIN'];
export const OWN_DESTINATIONS_ANCHOR = 'copias-propias';

const OPTIONS: { id: BackupDestinationProvider; label: string; icon: typeof CloudUpload }[] = [
  { id: 'BUNNY', label: 'Bunny', icon: CloudUpload },
  { id: 'GOOGLE_DRIVE', label: 'Google Drive', icon: HardDrive },
];

/**
 * Dónde guarda el restaurante su copia cifrada: en un solo sitio, Bunny o
 * Google Drive. Para cambiar, antes se desconecta el que está conectado.
 */
export function BackupOwnDestinationsSection() {
  const { user } = useAuth();
  const isManager = MANAGER_ROLES.includes(user?.role ?? '');
  const destinations = useBackupDestinations(isManager);
  const [choice, setChoice] = useState<BackupDestinationProvider | null>(null);
  if (!isManager) return null;

  const overview = destinations.data;
  const both = Boolean(overview?.bunny && overview.googleDrive);
  const connected: BackupDestinationProvider | null = overview?.bunny
    ? 'BUNNY'
    : overview?.googleDrive
      ? 'GOOGLE_DRIVE'
      : null;
  const selected = connected ?? choice;
  const connectedName = OPTIONS.find((o) => o.id === connected)?.label;

  return (
    <section
      id={OWN_DESTINATIONS_ANCHOR}
      className="mb-6 scroll-mt-24 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-5"
    >
      <h2 className="text-lg font-semibold text-[var(--on-surface)]">Dónde guardar tus copias</h2>
      <p className="mb-4 mt-1 text-sm text-[var(--on-surface-variant)]">
        Además de las copias de ChefChek, cada noche se guarda una copia cifrada de tus datos, imágenes y adjuntos en
        tu cuenta de Bunny o en tu Google Drive. Así los tienes aunque ChefChek no esté disponible. El espacio corre de
        tu cuenta.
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
            <div className="mt-1 grid gap-2 sm:grid-cols-2">
              {OPTIONS.map(({ id, label, icon: Icon }) => (
                <label
                  key={id}
                  className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60 ${
                    selected === id
                      ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--on-surface)]'
                      : 'border-[var(--outline-variant)] text-[var(--on-surface)]'
                  }`}
                >
                  <input
                    type="radio"
                    name="backup-destination"
                    value={id}
                    checked={selected === id}
                    disabled={connected !== null && connected !== id}
                    onChange={() => setChoice(id)}
                    className="h-4 w-4 accent-[var(--primary)]"
                  />
                  <Icon aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                  {label}
                </label>
              ))}
            </div>
            {connected && !both && (
              <p className="mt-2 text-xs text-[var(--on-surface-variant)]">
                Tus copias van a {connectedName}. Para cambiar de sitio, desconéctalo antes; las copias ya subidas se
                quedan en tu cuenta.
              </p>
            )}
            {both && (
              <p role="alert" className="mt-2 text-xs text-[var(--error)]">
                Tienes conectados los dos. Desconecta el que ya no quieras usar.
              </p>
            )}
          </fieldset>
          {(selected === 'BUNNY' || both) && <BackupBunnyDestinationCard overview={overview} />}
          {(selected === 'GOOGLE_DRIVE' || both) && <BackupGoogleDriveDestinationCard overview={overview} />}
          <BackupDestinationRunPanel overview={overview} />
        </div>
      )}
    </section>
  );
}
