'use client';

import { useServerBackupStatus } from '@/hooks/use-backups';
import { formatBytes } from '@/lib/utils';
import { ServerBackupStatusView, formatBackupDate } from './server-backup-status';

/** Copia automática del servidor, cada 6 h. El historial solo llega por la ruta de SUPERADMIN. */
export function ServerBackupPanel({ baseUrl }: { baseUrl: string }) {
  const { data, isError } = useServerBackupStatus(baseUrl, true);
  const copies = isError ? [] : (data?.copies ?? []);

  return (
    <section className="mb-6 rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-5">
      <h2 className="mb-3 text-lg font-semibold text-[var(--on-surface)]">Copia del servidor, cada 6 horas</h2>
      <ServerBackupStatusView status={data} isError={isError} />
      {copies.length > 0 && (
        <details className="mt-4 text-sm text-[var(--on-surface)]">
          <summary className="cursor-pointer py-2 font-medium">Ver las últimas copias ({copies.length})</summary>
          <ul className="mt-1 divide-y divide-[var(--outline-variant)]">
            {copies.map((copy) => (
              <li key={copy.createdAt} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2">
                <span>{formatBackupDate(copy.createdAt)}</span>
                <span className="tabular-nums">
                  {formatBytes(copy.sizeBytes)}
                  {!copy.normalSize && <strong className="ml-2 text-error">Tamaño anómalo</strong>}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
