'use client';

import { useApiMutation, useApiQuery, useInvalidateQueries } from './use-api';
import { apiClient } from '@/lib/api-client';

const BASE = '/v1/backup-destinations';
const KEY = ['backup-destinations'];

export type BackupDestinationProvider = 'BUNNY' | 'GOOGLE_DRIVE' | 'DROPBOX' | 'S3';

export interface BackupDestinationStatus {
  region: string;
  /** Bunny: nombre de la zona. S3: bucket. Google Drive y Dropbox: correo de la cuenta. */
  zoneName: string;
  /** Solo S3: host del proveedor. */
  endpoint: string | null;
  alertEmail: string | null;
  running: boolean;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  connectedAt: string;
  uploadedTotal: { count: number; bytes: string };
}

export interface BackupDestinationUpload {
  id: string;
  provider: BackupDestinationProvider;
  status: 'RUNNING' | 'COMPLETED' | 'FAILED';
  trigger: 'SCHEDULED' | 'MANUAL';
  sizeBytes: string | null;
  fileName: string | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface BackupDestinationsOverview {
  regions: { id: string; label: string }[];
  /** Proveedores compatibles con S3 admitidos. */
  s3Services: { id: string; label: string; regionHint: string }[];
  key: { recipient: string | null; confirmedAt: string | null; pending: boolean };
  bunny: BackupDestinationStatus | null;
  googleDrive: BackupDestinationStatus | null;
  /** El servidor tiene configurada la app de Google. */
  googleDriveAvailable: boolean;
  /** Carpeta de su Drive donde se guardan las copias. */
  googleDriveFolder: string;
  dropbox: BackupDestinationStatus | null;
  /** El servidor tiene configurada la app de Dropbox. */
  dropboxAvailable: boolean;
  s3: BackupDestinationStatus | null;
  running: boolean;
  uploads: BackupDestinationUpload[];
}

export interface CreatedBackupKey {
  recipient: string;
  recoveryKey: string;
  fileContent: string;
}

export interface ConnectBunnyInput {
  region: string;
  zoneName: string;
  password?: string;
  alertEmail?: string;
}

export interface ConnectS3Input {
  service: string;
  region: string;
  accountId?: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey?: string;
  alertEmail?: string;
}

/** Copias en la cuenta del propio restaurante (OWNER/ADMIN). */
export function useBackupDestinations(enabled: boolean) {
  return useApiQuery<BackupDestinationsOverview>(KEY, BASE, {
    enabled,
    // Mientras sube una copia, el estado cambia solo.
    refetchInterval: (query) => (query.state.data?.running ? 5000 : false),
  });
}

function useDestinationMutation<TData, TVars>(path: string, method: 'POST' | 'DELETE') {
  const invalidate = useInvalidateQueries();
  return useApiMutation<TData, TVars>(`${BASE}${path}`, method, {
    onSuccess: () => invalidate([KEY]),
  });
}

export const useCreateBackupKey = () =>
  useDestinationMutation<CreatedBackupKey, { replace?: boolean }>('/key', 'POST');
export const useConfirmBackupKey = () =>
  useDestinationMutation<void, { recipient: string }>('/key/confirm', 'POST');
export const useConnectBunny = () => useDestinationMutation<BackupDestinationsOverview, ConnectBunnyInput>('/bunny', 'POST');
export const useTestBunny = () => useDestinationMutation<void, void>('/bunny/test', 'POST');
export const useDisconnectBunny = () => useDestinationMutation<void, void>('/bunny', 'DELETE');
export const useStartGoogleDrive = () =>
  useDestinationMutation<{ url: string }, void>('/google-drive/start', 'POST');
export const useCompleteGoogleDrive = () =>
  useDestinationMutation<BackupDestinationsOverview, { code: string; state: string }>(
    '/google-drive/callback',
    'POST',
  );
export const useTestGoogleDrive = () => useDestinationMutation<void, void>('/google-drive/test', 'POST');
export const useDisconnectGoogleDrive = () => useDestinationMutation<void, void>('/google-drive', 'DELETE');
export const useStartDropbox = () => useDestinationMutation<{ url: string }, void>('/dropbox/start', 'POST');
export const useCompleteDropbox = () =>
  useDestinationMutation<BackupDestinationsOverview, { code: string; state: string }>('/dropbox/callback', 'POST');
export const useTestDropbox = () => useDestinationMutation<void, void>('/dropbox/test', 'POST');
export const useDisconnectDropbox = () => useDestinationMutation<void, void>('/dropbox', 'DELETE');
export const useConnectS3 = () => useDestinationMutation<BackupDestinationsOverview, ConnectS3Input>('/s3', 'POST');
export const useTestS3 = () => useDestinationMutation<void, void>('/s3/test', 'POST');
export const useDisconnectS3 = () => useDestinationMutation<void, void>('/s3', 'DELETE');
/** «Copiar ahora» en un solo destino; la copia de cada noche va a todos. */
export const useRunDestinationBackup = () =>
  useDestinationMutation<void, { provider: BackupDestinationProvider }>('/run', 'POST');

/** Restaura una copia cifrada (.age) descargada de la cuenta del restaurante. */
/** Resultado del paquete de imágenes y adjuntos: solo se devuelven los que faltan. */
export interface FilesRestoreSummary {
  restored: number;
  alreadyPresent: number;
  skipped: number;
}

export type EncryptedRestoreResult =
  | { id: string; preBackupId: string; files?: undefined }
  | { files: FilesRestoreSummary };

/** Los paquetes de imágenes se llaman `…_archivos.json.gz.age`. */
export function isFilesArchiveName(name: string): boolean {
  return /_archivos\.json\.gz\.age$/i.test(name);
}

export function restoreFromEncryptedFile(
  file: File,
  recoveryKey: string,
  onProgress: (pct: number) => void,
): Promise<EncryptedRestoreResult> {
  const form = new FormData();
  form.append('file', file);
  form.append('recoveryKey', recoveryKey);
  return apiClient
    .post<EncryptedRestoreResult>(`${BASE}/restore`, form, {
      onUploadProgress: (e) => onProgress(e.total ? Math.round((e.loaded / e.total) * 100) : 0),
    })
    .then((res) => res.data);
}
