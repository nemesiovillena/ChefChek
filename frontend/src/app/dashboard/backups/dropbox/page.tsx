'use client';

import { useCompleteDropbox } from '@/hooks/use-backup-destinations';
import { BackupAccountReturn } from '../components/backup-account-return';

/** Vuelta de Dropbox tras dar permiso. */
export default function DropboxReturnPage() {
  const complete = useCompleteDropbox();
  return <BackupAccountReturn name="Dropbox" provider="Dropbox" complete={complete} />;
}
