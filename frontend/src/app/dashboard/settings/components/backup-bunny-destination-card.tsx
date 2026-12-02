'use client';

import { useState } from 'react';
import { CloudUpload, Loader2 } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { useConfirm } from '@/contexts/confirm.context';
import {
  type BackupDestinationsOverview,
  useConnectBunny,
  useDisconnectBunny,
  useRunDestinationBackup,
  useTestBunny,
} from '@/hooks/use-backup-destinations';
import { BackupDestinationUploads } from './backup-destination-uploads';

const inputCls =
  'w-full min-h-11 rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-sm text-[var(--on-surface)] outline-none focus:border-[var(--primary)]';
const labelCls = 'mb-1 block text-xs font-medium text-[var(--on-surface-variant)]';
const primaryBtn =
  'inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50';
const secondaryBtn =
  'inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--outline-variant)] px-4 py-2 text-sm font-medium text-[var(--on-surface)] hover:bg-[var(--surface-container-low)] disabled:opacity-50';

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca';

/** Conexión con la zona de Bunny del restaurante y estado de sus copias. */
export function BackupBunnyDestinationCard({ overview }: { overview: BackupDestinationsOverview }) {
  const notify = useNotification();
  const confirm = useConfirm();
  const connect = useConnectBunny();
  const test = useTestBunny();
  const disconnect = useDisconnectBunny();
  const runNow = useRunDestinationBackup();
  const bunny = overview.bunny;
  const keyReady = Boolean(overview.key.confirmedAt);
  const [editing, setEditing] = useState(false);
  const [exclusiveZone, setExclusiveZone] = useState(false);
  const [form, setForm] = useState({ region: 'de', zoneName: '', password: '', alertEmail: '' });

  const startEditing = () => {
    setForm({
      region: bunny?.region ?? 'de',
      zoneName: bunny?.zoneName ?? '',
      password: '',
      alertEmail: bunny?.alertEmail ?? '',
    });
    setExclusiveZone(Boolean(bunny));
    setEditing(true);
  };

  const run = async (action: () => Promise<unknown>, success: string, failure: string) => {
    try {
      await action();
      notify({ type: 'success', title: success, message: '' });
      return true;
    } catch (e) {
      notify({ type: 'error', title: failure, message: (e as Error).message });
      return false;
    }
  };

  const save = async () => {
    const ok = await run(
      () =>
        connect.mutateAsync({
          region: form.region,
          zoneName: form.zoneName.trim(),
          password: form.password || undefined,
          alertEmail: form.alertEmail.trim() || undefined,
        }),
      'Bunny conectado: la prueba ha funcionado',
      'No se pudo conectar',
    );
    if (ok) setEditing(false);
  };

  const askDisconnect = () =>
    confirm({
      title: '¿Desconectar Bunny?',
      description:
        'ChefChek dejará de guardar copias en tu zona y borrará la contraseña guardada. Las copias que ya están en Bunny no se borran. Para anular del todo el acceso, cambia la contraseña en Bunny.',
      confirmText: 'Desconectar',
      variant: 'destructive',
      onConfirm: async () => {
        await run(() => disconnect.mutateAsync(), 'Bunny desconectado', 'No se pudo desconectar');
      },
    });

  const total = Number(overview.uploadedTotal.bytes);

  return (
    <div className="rounded-xl border border-[var(--outline-variant)] p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--on-surface)]">
        <CloudUpload aria-hidden className="h-4 w-4 text-[var(--primary)]" />
        2. Tu cuenta de Bunny
      </h3>

      {!keyReady && (
        <p className="mt-1 text-sm text-[var(--on-surface-variant)]">Primero crea y guarda la clave de recuperación.</p>
      )}

      {keyReady && !editing && !bunny && (
        <>
          <p className="mt-1 text-sm text-[var(--on-surface-variant)]">
            Cada noche, ChefChek guardará una copia cifrada en una zona de almacenamiento de tu cuenta de Bunny. Es una copia
            más: las de ChefChek se siguen haciendo.
          </p>
          <button type="button" onClick={startEditing} className={`${primaryBtn} mt-3`}>
            Conectar Bunny
          </button>
        </>
      )}

      {keyReady && !editing && bunny && (
        <div className="mt-2 space-y-3 text-sm">
          <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Zona</dt>
              <dd className="text-[var(--on-surface)]">
                {bunny.zoneName} · {overview.regions.find((r) => r.id === bunny.region)?.label ?? bunny.region}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Última copia correcta</dt>
              <dd className="text-[var(--on-surface)]">{formatDate(bunny.lastSuccessAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Subidas a tu cuenta</dt>
              <dd className="text-[var(--on-surface)]">
                {overview.uploadedTotal.count} copias · {(total / 1024 / 1024).toFixed(1)} MB
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Avisos por correo</dt>
              <dd className="text-[var(--on-surface)]">{bunny.alertEmail ?? 'Solo en la campana'}</dd>
            </div>
          </dl>
          {bunny.lastError && (
            <p role="alert" className="rounded-lg bg-[var(--error-container)] p-3 text-[var(--on-error-container)]">
              La última copia en tu cuenta falló: {bunny.lastError}
            </p>
          )}
          <p className="text-xs text-[var(--on-surface-variant)]">
            ChefChek no borra copias antiguas de tu zona. Revisa de vez en cuando el espacio en Bunny.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={bunny.running || runNow.isPending}
              onClick={() => void run(() => runNow.mutateAsync(), 'Copia en marcha', 'No se pudo empezar la copia')}
              className={primaryBtn}
            >
              {(bunny.running || runNow.isPending) && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
              {bunny.running ? 'Copiando…' : 'Copiar ahora'}
            </button>
            <button
              type="button"
              disabled={test.isPending}
              onClick={() => void run(() => test.mutateAsync(), 'La conexión funciona', 'La prueba ha fallado')}
              className={secondaryBtn}
            >
              {test.isPending && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
              Probar conexión
            </button>
            <button type="button" onClick={startEditing} className={secondaryBtn}>
              Cambiar
            </button>
            <button type="button" onClick={() => void askDisconnect()} className={secondaryBtn}>
              Desconectar
            </button>
          </div>
          <BackupDestinationUploads uploads={overview.uploads} />
        </div>
      )}

      {keyReady && editing && (
        <form
          className="mt-3 space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <ol className="list-decimal space-y-1 pl-5 text-sm text-[var(--on-surface-variant)]">
            <li>En Bunny, abre Storage y crea una zona nueva solo para estas copias.</li>
            <li>No le conectes ninguna Pull Zone: así los archivos no son accesibles desde Internet.</li>
            <li>En la zona, abre «FTP & API Access» y copia la contraseña principal (no la de solo lectura).</li>
          </ol>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              <span className={labelCls}>Región de la zona</span>
              <select
                value={form.region}
                onChange={(e) => setForm({ ...form, region: e.target.value })}
                className={inputCls}
              >
                {overview.regions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className={labelCls}>Nombre de la zona</span>
              <input
                required
                value={form.zoneName}
                onChange={(e) => setForm({ ...form, zoneName: e.target.value })}
                autoComplete="off"
                className={inputCls}
              />
            </label>
            <label>
              <span className={labelCls}>Contraseña de la zona</span>
              <input
                type="password"
                required={!bunny}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder={bunny ? 'Déjala vacía para conservar la guardada' : ''}
                autoComplete="new-password"
                className={inputCls}
              />
            </label>
            <label>
              <span className={labelCls}>Correo para avisos (opcional)</span>
              <input
                type="email"
                value={form.alertEmail}
                onChange={(e) => setForm({ ...form, alertEmail: e.target.value })}
                className={inputCls}
              />
            </label>
          </div>
          <p className="text-xs text-[var(--on-surface-variant)]">
            El correo se envía con el servidor de correo configurado en ChefChek. Sin él, los avisos llegan solo a la campana.
          </p>
          <label className="flex min-h-11 items-center gap-3 text-sm text-[var(--on-surface)]">
            <input
              type="checkbox"
              checked={exclusiveZone}
              onChange={(e) => setExclusiveZone(e.target.checked)}
              className="h-5 w-5 accent-[var(--primary)]"
            />
            La zona es solo para estas copias y no tiene ninguna Pull Zone
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={!exclusiveZone || connect.isPending} className={primaryBtn}>
              {connect.isPending && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
              Probar y guardar
            </button>
            <button type="button" onClick={() => setEditing(false)} className={secondaryBtn}>
              Cancelar
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
