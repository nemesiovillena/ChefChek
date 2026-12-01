'use client';

import { useState, type FormEvent } from 'react';
import { Monitor, Pencil, Send, Smartphone, Trash2 } from 'lucide-react';
import { useConfirm } from '@/contexts/confirm.context';
import { useNotification } from '@/components/notification-system';
import {
  errorMessage,
  inputCls,
  primaryBtnCls,
  secondaryBtnCls,
} from '@/app/dashboard/check-in/components/check-in-form-styles';
import {
  useRemovePushDevice,
  useRenamePushDevice,
  useTestPush,
  type PushDevice,
  type PushTestStatus,
} from '@/hooks/use-push-alerts';

const NAME_MAX_LENGTH = 40;

const TEST_RESULT: Record<PushTestStatus, { type: 'success' | 'error'; title: string; message: string }> = {
  SENT: { type: 'success', title: 'Prueba enviada', message: 'Debería llegar en unos segundos.' },
  GONE: {
    type: 'error',
    title: 'Este dispositivo ya no recibe avisos',
    message: 'Se ha quitado de la lista. Actívalo otra vez desde él.',
  },
  RETRY: { type: 'error', title: 'No se ha enviado', message: 'El servicio de avisos está ocupado. Prueba más tarde.' },
  FAILED: {
    type: 'error',
    title: 'No se ha enviado',
    message: 'El servicio de avisos lo ha rechazado. Quita el dispositivo y vuelve a activarlo.',
  },
  UNKNOWN: {
    type: 'error',
    title: 'Sin confirmación',
    message: 'El servicio de avisos no ha respondido. Es posible que la prueba llegue.',
  },
};

const formatDate = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Un dispositivo activado: cambiarle el nombre, enviarle una prueba o quitarlo. */
export function PushDeviceRow({ device, isThisDevice }: { device: PushDevice; isThisDevice: boolean }) {
  const notify = useNotification();
  const confirm = useConfirm();
  const rename = useRenamePushDevice();
  const remove = useRemovePushDevice();
  const test = useTestPush();
  const [draft, setDraft] = useState<string | null>(null);
  const Icon = device.platform === 'DESKTOP' ? Monitor : Smartphone;
  const fail = (error: unknown) => notify({ type: 'error', title: 'Error', message: errorMessage(error) });

  async function handleRename(event: FormEvent) {
    event.preventDefault();
    if (!draft?.trim()) return;
    try {
      await rename.mutateAsync({ id: device.id, name: draft.trim() });
      setDraft(null);
    } catch (error) {
      fail(error);
    }
  }

  async function handleTest() {
    try {
      notify(TEST_RESULT[await test.mutateAsync(device.id)]);
    } catch (error) {
      fail(error);
    }
  }

  async function handleRemove() {
    const accepted = await confirm({
      title: `¿Quitar «${device.name}»?`,
      description: 'Dejará de recibir avisos. Para volver a recibirlos, tendrás que activarlos desde ese dispositivo.',
      confirmText: 'Quitar',
    });
    if (!accepted) return;
    try {
      await remove.mutateAsync({ id: device.id, isThisDevice });
    } catch (error) {
      fail(error);
    }
  }

  return (
    <li className="space-y-3 px-3 py-3">
      <div className="flex items-start gap-3">
        <Icon aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-[var(--on-surface-variant)]" />
        <div className="min-w-0 flex-1">
          {draft === null ? (
            <p className="break-words font-medium text-[var(--on-surface)]">
              {device.name}
              {isThisDevice && (
                <span className="ml-2 text-sm font-normal text-[var(--on-surface-variant)]">Este dispositivo</span>
              )}
            </p>
          ) : (
            <form onSubmit={handleRename} className="flex flex-wrap gap-2">
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={NAME_MAX_LENGTH}
                placeholder="Ej.: iPhone 16 Pro"
                aria-label="Nombre del dispositivo"
                className={`${inputCls} max-w-xs`}
              />
              <button type="submit" disabled={!draft.trim() || rename.isPending} className={primaryBtnCls}>
                Guardar
              </button>
              <button type="button" onClick={() => setDraft(null)} className={secondaryBtnCls}>
                Cancelar
              </button>
            </form>
          )}
          <p className="text-sm text-[var(--on-surface-variant)]">
            Activado el {formatDate(device.createdAt)}
            {' · '}
            {device.lastAcceptedAt ? `último envío: ${formatDate(device.lastAcceptedAt)}` : 'aún sin envíos'}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={handleTest} disabled={test.isPending} className={secondaryBtnCls}>
          <Send aria-hidden className="h-4 w-4" /> {test.isPending ? 'Enviando…' : 'Enviar prueba'}
        </button>
        {draft === null && (
          <button type="button" onClick={() => setDraft(device.name)} className={secondaryBtnCls}>
            <Pencil aria-hidden className="h-4 w-4" /> Cambiar nombre
          </button>
        )}
        <button type="button" onClick={handleRemove} disabled={remove.isPending} className={secondaryBtnCls}>
          <Trash2 aria-hidden className="h-4 w-4" /> {isThisDevice ? 'Desactivar' : 'Quitar'}
        </button>
      </div>
    </li>
  );
}
