'use client';

import { HardDrive } from 'lucide-react';
import {
  type BackupDestinationsOverview,
  useDisconnectGoogleDrive,
  useStartGoogleDrive,
  useTestGoogleDrive,
} from '@/hooks/use-backup-destinations';
import { BackupAccountDestinationCard } from './backup-account-destination-card';

/** Conexión con el Google Drive del restaurante y estado de sus copias. */
export function BackupGoogleDriveDestinationCard({ overview }: { overview: BackupDestinationsOverview }) {
  const start = useStartGoogleDrive();
  const test = useTestGoogleDrive();
  const disconnect = useDisconnectGoogleDrive();
  return (
    <BackupAccountDestinationCard
      name="Google Drive"
      icon={<HardDrive aria-hidden className="h-4 w-4 text-[var(--primary)]" />}
      status={overview.googleDrive}
      available={overview.googleDriveAvailable}
      keyReady={Boolean(overview.key.confirmedAt)}
      folder={overview.googleDriveFolder}
      permissionNote="Google te pedirá permiso: ChefChek solo podrá ver los archivos que cree él, no el resto de tu Drive."
      start={start}
      test={test}
      disconnect={disconnect}
    />
  );
}
