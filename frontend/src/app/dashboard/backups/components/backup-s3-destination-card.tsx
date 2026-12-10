'use client';

import { useState } from 'react';
import { Database, Loader2 } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { useConfirm } from '@/contexts/confirm.context';
import {
  type BackupDestinationsOverview,
  useConnectS3,
  useDisconnectS3,
  useTestS3,
} from '@/hooks/use-backup-destinations';

const inputCls =
  'w-full min-h-11 rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-sm text-[var(--on-surface)] outline-none focus:border-[var(--primary)]';
const labelCls = 'mb-1 block text-xs font-medium text-[var(--on-surface-variant)]';
const primaryBtn =
  'inline-flex min-h-11 items-center gap-2 rounded-xl bg-[var(--primary)] px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50';
const secondaryBtn =
  'inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--outline-variant)] px-4 py-2 text-sm font-medium text-[var(--on-surface)] hover:bg-[var(--surface-container-low)] disabled:opacity-50';

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca';

const emptyForm = {
  service: 'r2',
  region: 'auto',
  accountId: '',
  bucket: '',
  accessKeyId: '',
  secretAccessKey: '',
  alertEmail: '',
};

/** De un host guardado, el proveedor y (en R2) el ID de la cuenta. */
function parseEndpoint(endpoint: string | null) {
  if (!endpoint) return { service: null, accountId: '' };
  if (endpoint.endsWith('.r2.cloudflarestorage.com')) return { service: 'r2', accountId: endpoint.split('.')[0] };
  const suffixes: [string, string][] = [
    ['.amazonaws.com', 'aws'],
    ['.backblazeb2.com', 'backblaze'],
    ['.wasabisys.com', 'wasabi'],
    ['.your-objectstorage.com', 'hetzner'],
    ['.scw.cloud', 'scaleway'],
    ['.digitaloceanspaces.com', 'digitalocean'],
  ];
  return { service: suffixes.find(([s]) => endpoint.endsWith(s))?.[1] ?? null, accountId: '' };
}

/**
 * Conexión con un almacenamiento compatible con S3 del restaurante (Cloudflare
 * R2, Backblaze, Amazon…) y estado de sus copias.
 */
export function BackupS3DestinationCard({ overview }: { overview: BackupDestinationsOverview }) {
  const notify = useNotification();
  const confirm = useConfirm();
  const connect = useConnectS3();
  const test = useTestS3();
  const disconnect = useDisconnectS3();
  const s3 = overview.s3;
  const keyReady = Boolean(overview.key.confirmedAt);
  const [editing, setEditing] = useState(false);
  const [privateBucket, setPrivateBucket] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const saved = parseEndpoint(s3?.endpoint ?? null);
  const serviceLabel = (id: string | null) => overview.s3Services.find((s) => s.id === id)?.label ?? 'S3';
  const hintFor = (id: string) => overview.s3Services.find((s) => s.id === id)?.regionHint ?? '';

  const startEditing = () => {
    setForm(
      s3
        ? {
            ...emptyForm,
            service: saved.service ?? 'r2',
            region: s3.region,
            accountId: saved.accountId,
            bucket: s3.zoneName,
            alertEmail: s3.alertEmail ?? '',
          }
        : emptyForm,
    );
    setPrivateBucket(Boolean(s3));
    setEditing(true);
  };

  const changeService = (service: string) =>
    setForm({ ...form, service, region: service === 'r2' ? 'auto' : '', accountId: '' });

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
          service: form.service,
          region: form.region.trim(),
          accountId: form.service === 'r2' ? form.accountId.trim() : undefined,
          bucket: form.bucket.trim(),
          accessKeyId: form.accessKeyId.trim(),
          secretAccessKey: form.secretAccessKey || undefined,
          alertEmail: form.alertEmail.trim() || undefined,
        }),
      'Almacenamiento conectado: la prueba ha funcionado',
      'No se pudo conectar',
    );
    if (ok) setEditing(false);
  };

  const askDisconnect = () =>
    confirm({
      title: '¿Desconectar el almacenamiento S3?',
      description:
        'ChefChek dejará de guardar copias en tu bucket y borrará las claves guardadas. Las copias que ya están allí no se borran. Para anular del todo el acceso, borra la clave en tu proveedor.',
      confirmText: 'Desconectar',
      variant: 'destructive',
      onConfirm: async () => {
        await run(() => disconnect.mutateAsync(), 'Almacenamiento desconectado', 'No se pudo desconectar');
      },
    });

  const total = Number(s3?.uploadedTotal.bytes ?? 0);

  return (
    <div className="rounded-xl border border-[var(--outline-variant)] p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--on-surface)]">
        <Database aria-hidden className="h-4 w-4 text-[var(--primary)]" strokeWidth={1.5} />
        Tu almacenamiento S3
      </h3>

      {!keyReady && (
        <p className="mt-1 text-sm text-[var(--on-surface-variant)]">Primero crea y guarda la clave de recuperación.</p>
      )}

      {keyReady && !editing && !s3 && (
        <>
          <p className="mt-1 text-sm text-[var(--on-surface-variant)]">
            Cada noche, ChefChek guardará una copia cifrada en un bucket tuyo de Cloudflare R2, Backblaze, Amazon S3 u
            otro proveedor compatible de la lista. Es una copia más: las de ChefChek se siguen haciendo.
          </p>
          <button type="button" onClick={startEditing} className={`${primaryBtn} mt-3`}>
            Conectar almacenamiento
          </button>
        </>
      )}

      {keyReady && !editing && s3 && (
        <div className="mt-2 space-y-3 text-sm">
          <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Bucket</dt>
              <dd className="text-[var(--on-surface)]">
                {s3.zoneName} · {serviceLabel(saved.service)} ({s3.region})
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Última copia correcta</dt>
              <dd className="text-[var(--on-surface)]">{formatDate(s3.lastSuccessAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Subidas a tu bucket</dt>
              <dd className="text-[var(--on-surface)]">
                {s3.uploadedTotal.count} copias · {(total / 1024 / 1024).toFixed(1)} MB
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--on-surface-variant)]">Avisos por correo</dt>
              <dd className="text-[var(--on-surface)]">{s3.alertEmail ?? 'Solo en la campana'}</dd>
            </div>
          </dl>
          {s3.lastError && (
            <p role="alert" className="rounded-lg bg-[var(--error-container)] p-3 text-[var(--on-error-container)]">
              La última copia en tu bucket falló: {s3.lastError}
            </p>
          )}
          <p className="text-xs text-[var(--on-surface-variant)]">
            Las copias van a la carpeta «chefchek-copias». ChefChek no borra copias antiguas: revisa de vez en cuando el
            espacio en tu proveedor.
          </p>
          <div className="flex flex-wrap gap-2">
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
            <li>En tu proveedor, crea un bucket privado solo para estas copias.</li>
            <li>
              Crea una clave de acceso que solo pueda leer y escribir en ese bucket. Si tu proveedor lo permite, sin
              permiso para borrar: así nadie puede borrar las copias con ella.
            </li>
            <li>Copia el ID de la clave y la clave secreta (solo se ve una vez).</li>
          </ol>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              <span className={labelCls}>Proveedor</span>
              <select value={form.service} onChange={(e) => changeService(e.target.value)} className={inputCls}>
                {overview.s3Services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            {form.service === 'r2' ? (
              <label>
                <span className={labelCls}>ID de la cuenta de Cloudflare</span>
                <input
                  required
                  value={form.accountId}
                  onChange={(e) => setForm({ ...form, accountId: e.target.value })}
                  placeholder="32 letras y números"
                  autoComplete="off"
                  spellCheck={false}
                  className={inputCls}
                />
              </label>
            ) : (
              <label>
                <span className={labelCls}>Región del bucket</span>
                <input
                  required
                  value={form.region}
                  onChange={(e) => setForm({ ...form, region: e.target.value })}
                  placeholder={`Por ejemplo, ${hintFor(form.service)}`}
                  autoComplete="off"
                  spellCheck={false}
                  className={inputCls}
                />
              </label>
            )}
            <label>
              <span className={labelCls}>Nombre del bucket</span>
              <input
                required
                value={form.bucket}
                onChange={(e) => setForm({ ...form, bucket: e.target.value })}
                autoComplete="off"
                spellCheck={false}
                className={inputCls}
              />
            </label>
            <label>
              <span className={labelCls}>ID de la clave de acceso</span>
              <input
                required
                value={form.accessKeyId}
                onChange={(e) => setForm({ ...form, accessKeyId: e.target.value })}
                autoComplete="off"
                spellCheck={false}
                className={inputCls}
              />
            </label>
            <label>
              <span className={labelCls}>Clave secreta</span>
              <input
                type="password"
                required={!s3}
                value={form.secretAccessKey}
                onChange={(e) => setForm({ ...form, secretAccessKey: e.target.value })}
                placeholder={s3 ? 'Déjala vacía para conservar la guardada' : ''}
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
            Si cambias el bucket o el ID de la clave, hay que volver a escribir la clave secreta. El correo se envía con
            el servidor de correo configurado en ChefChek; sin él, los avisos llegan solo a la campana.
          </p>
          <label className="flex min-h-11 items-center gap-3 text-sm text-[var(--on-surface)]">
            <input
              type="checkbox"
              checked={privateBucket}
              onChange={(e) => setPrivateBucket(e.target.checked)}
              className="h-5 w-5 accent-[var(--primary)]"
            />
            El bucket es privado y solo para estas copias
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={!privateBucket || connect.isPending} className={primaryBtn}>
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
