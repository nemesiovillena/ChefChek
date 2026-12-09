'use client';

import { Box } from 'lucide-react';
import {
  type BackupDestinationsOverview,
  useDisconnectDropbox,
  useStartDropbox,
  useTestDropbox,
} from '@/hooks/use-backup-destinations';
import { BackupAccountDestinationCard } from './backup-account-destination-card';

/** Conexión con el Dropbox del restaurante y estado de sus copias. */
export function BackupDropboxDestinationCard({ overview }: { overview: BackupDestinationsOverview }) {
  const start = useStartDropbox();
  const test = useTestDropbox();
  const disconnect = useDisconnectDropbox();
  return (
    <BackupAccountDestinationCard
      name="Dropbox"
      icon={<Box aria-hidden className="h-4 w-4 text-[var(--primary)]" strokeWidth={1.5} />}
      status={overview.dropbox}
      available={overview.dropboxAvailable}
      keyReady={Boolean(overview.key.confirmedAt)}
      folder="Aplicaciones › Chefchek copias"
      permissionNote="Dropbox te pedirá permiso: ChefChek solo tendrá acceso a su carpeta dentro de «Aplicaciones», no al resto de tu Dropbox."
      start={start}
      test={test}
      disconnect={disconnect}
    />
  );
}
