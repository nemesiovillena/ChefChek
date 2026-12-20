'use client';

import { useCompleteGoogleDrive } from '@/hooks/use-backup-destinations';
import { BackupAccountReturn } from '../components/backup-account-return';

/** Vuelta de Google tras dar permiso a Drive. */
export default function GoogleDriveReturnPage() {
  const complete = useCompleteGoogleDrive();
  return <BackupAccountReturn name="Google Drive" provider="Google" complete={complete} />;
}
