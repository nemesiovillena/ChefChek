'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { KeyRound, Loader2, LockKeyhole } from 'lucide-react';
import { useConfirm } from '@/contexts/confirm.context';
import { useNotification } from '@/components/notification-system';
import { useInvalidateQueries } from '@/hooks/use-api';
import { isFilesArchiveName, restoreFromEncryptedFile } from '@/hooks/use-backup-destinations';

interface Props {
  baseUrl: string;
  onRestoreStarted: (jobId: string) => void;
}

const inputCls =
  'w-full rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-sm text-[var(--on-surface)] outline-none focus:border-[var(--primary)]';
const buttonCls =
  'inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--outline-variant)] px-4 py-2 text-sm font-medium text-[var(--on-surface)] hover:bg-[var(--surface-container-low)] disabled:opacity-50';

/**
 * Restaura una copia cifrada (.age) descargada de la cuenta de Bunny o del
 * Google Drive, Dropbox o almacenamiento S3 del restaurante. La clave solo viaja en esta petición: ChefChek no la guarda.
 */
export function BackupRestoreEncrypted({ baseUrl, onRestoreStarted }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const keyFileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [recoveryKey, setRecoveryKey] = useState('');
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const confirm = useConfirm();
  const notify = useNotification();
  const invalidate = useInvalidateQueries();

  const filesOnly = file ? isFilesArchiveName(file.name) : false;

  const start = () =>
    confirm({
      title: filesOnly ? 'Recuperar imágenes y adjuntos' : 'Restaurar copia cifrada',
      description: filesOnly
        ? 'Se devolverán a ChefChek las imágenes y adjuntos que falten. Los que ya están no se tocan y los datos no cambian.'
        : 'Se reemplazarán TODOS los datos actuales por los de la copia. Antes se crea automáticamente una copia previa por si necesitas deshacer.',
      confirmText: filesOnly ? 'Recuperar' : 'Restaurar',
      variant: filesOnly ? 'info' : 'destructive',
      onConfirm: async () => {
        if (!file) return;
        setUploadPct(0);
        try {
          const res = await restoreFromEncryptedFile(file, recoveryKey, setUploadPct);
          setFile(null);
          setRecoveryKey('');
          if (res.files) {
            const { restored, alreadyPresent, skipped } = res.files;
            notify({
              type: 'success',
              title: 'Imágenes y adjuntos recuperados',
              message: `Recuperados: ${restored}. Ya estaban: ${alreadyPresent}.${skipped ? ` Descartados por no ser de este restaurante o estar dañados: ${skipped}.` : ''}`,
            });
            return;
          }
          invalidate([['backups', baseUrl]]);
          onRestoreStarted(res.id);
        } catch (e) {
          notify({ type: 'error', title: 'No se pudo restaurar', message: (e as Error).message });
          throw e;
        } finally {
          setUploadPct(null);
        }
      },
    });

  return (
    <div className="rounded-2xl border border-dashed border-[var(--outline-variant)] bg-[var(--surface-container-low)] p-4">
      <p className="flex items-center gap-2 text-sm font-medium text-[var(--on-surface)]">
        <LockKeyhole aria-hidden className="h-4 w-4 text-[var(--primary)]" />
        Restaurar una copia de tu Bunny, Google Drive, Dropbox o S3
      </p>
      <p className="mt-1 text-xs text-[var(--on-surface-variant)]">
        Descarga el archivo .age de tu Bunny, de la carpeta de ChefChek con el nombre del restaurante en tu Google Drive, de la carpeta de ChefChek en «Aplicaciones» de tu Dropbox o de la carpeta «chefchek-copias» de tu bucket S3, y usa tu clave de recuperación. Los que terminan en «_archivos» traen las imágenes y adjuntos: solo se recuperan los que falten. El sitio donde se guardan se elige más arriba, en{' '}
        <Link href="#copias-propias" className="font-medium text-[var(--primary)] underline-offset-4 hover:underline">
          Dónde guardar tus copias
        </Link>
        .
      </p>
      <input
        ref={fileRef}
        type="file"
        accept=".age"
        className="hidden"
        onChange={(e) => {
          setFile(e.target.files?.[0] ?? null);
          e.target.value = '';
        }}
      />
      <input
        ref={keyFileRef}
        type="file"
        accept=".txt,text/plain"
        className="hidden"
        onChange={async (e) => {
          const keyFile = e.target.files?.[0];
          if (keyFile) setRecoveryKey(await keyFile.text());
          e.target.value = '';
        }}
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => fileRef.current?.click()} className={buttonCls}>
          {file ? file.name : 'Elegir copia .age'}
        </button>
        <button type="button" onClick={() => keyFileRef.current?.click()} className={buttonCls}>
          <KeyRound aria-hidden className="h-4 w-4" />
          Cargar la clave desde archivo
        </button>
      </div>
      <label className="mt-3 block">
        <span className="mb-1 block text-xs font-medium text-[var(--on-surface-variant)]">
          O pega la clave de recuperación
        </span>
        <textarea
          value={recoveryKey}
          onChange={(e) => setRecoveryKey(e.target.value)}
          rows={2}
          spellCheck={false}
          autoComplete="off"
          placeholder="AGE-SECRET-KEY-1…"
          className={`${inputCls} font-mono text-xs`}
        />
      </label>
      <button
        type="button"
        disabled={!file || !recoveryKey.trim() || uploadPct !== null}
        onClick={() => void start()}
        className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
      >
        {uploadPct !== null && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
        {uploadPct !== null ? `Subiendo… ${uploadPct}%` : 'Restaurar'}
      </button>
    </div>
  );
}
