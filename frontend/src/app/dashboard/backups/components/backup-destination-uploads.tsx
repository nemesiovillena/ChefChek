'use client';

import type { BackupDestinationProvider, BackupDestinationUpload } from '@/hooks/use-backup-destinations';

const PROVIDER_LABEL: Record<BackupDestinationProvider, string> = {
  BUNNY: 'Bunny',
  GOOGLE_DRIVE: 'Google Drive',
  DROPBOX: 'Dropbox',
  S3: 'S3',
};

const STATUS_LABEL: Record<BackupDestinationUpload['status'], string> = {
  RUNNING: 'En curso',
  COMPLETED: 'Correcta',
  FAILED: 'Fallida',
};

/** Últimas copias enviadas a la cuenta del restaurante. */
export function BackupDestinationUploads({ uploads }: { uploads: BackupDestinationUpload[] }) {
  if (uploads.length === 0) {
    return <p className="text-xs text-[var(--on-surface-variant)]">Todavía no se ha enviado ninguna copia.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[38rem] text-left text-xs">
        <caption className="sr-only">Últimas copias enviadas a tu cuenta</caption>
        <thead className="text-[var(--on-surface-variant)]">
          <tr>
            <th className="py-1 pr-3 font-medium">Fecha</th>
            <th className="py-1 pr-3 font-medium">Destino</th>
            <th className="py-1 pr-3 font-medium">Tipo</th>
            <th className="py-1 pr-3 font-medium">Estado</th>
            <th className="py-1 pr-3 text-right font-medium">Tamaño</th>
          </tr>
        </thead>
        <tbody className="text-[var(--on-surface)]">
          {uploads.map((u) => (
            <tr key={u.id} className="border-t border-[var(--outline-variant)] align-top">
              <td className="py-1.5 pr-3 tabular-nums">
                {new Date(u.createdAt).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}
              </td>
              <td className="py-1.5 pr-3">{PROVIDER_LABEL[u.provider]}</td>
              <td className="py-1.5 pr-3">{u.trigger === 'MANUAL' ? 'Manual' : 'Diaria'}</td>
              <td className="py-1.5 pr-3">
                {STATUS_LABEL[u.status]}
                {u.errorMessage && <span className="block text-[var(--on-surface-variant)]">{u.errorMessage}</span>}
              </td>
              <td className="py-1.5 pr-3 text-right tabular-nums">
                {u.sizeBytes ? `${(Number(u.sizeBytes) / 1024 / 1024).toFixed(1)} MB` : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
