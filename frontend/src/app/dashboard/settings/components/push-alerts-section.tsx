'use client';

import { BellRing, CircleAlert } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { errorMessage, primaryBtnCls } from '@/app/dashboard/check-in/components/check-in-form-styles';
import {
  useActivatePush,
  usePushDeviceState,
  usePushState,
  useSavePushPreferences,
  type PushPreferences,
  type PushState,
} from '@/hooks/use-push-alerts';
import type { PushPlatform } from '@/lib/push-device';
import { PushDeviceRow } from './push-device-row';

const CATEGORIES: { key: keyof PushPreferences; label: string; help: string }[] = [
  { key: 'entry', label: 'Entradas sin fichar', help: '15 minutos después de empezar cada tramo del turno.' },
  {
    key: 'exit',
    label: 'Salidas sin fichar',
    help: 'Cuando la jornada sigue abierta pasado el margen de Ajustes de fichaje. Sin turno publicado, a las 14 horas.',
  },
  { key: 'approvals', label: 'Solicitudes y fichajes por revisar', help: 'Cuando hay algo nuevo que responder o comprobar.' },
  {
    key: 'schedule',
    label: 'Turnos sin publicar',
    help: 'El sábado a las 12:00 y el domingo a las 18:00, si falta publicar la semana siguiente.',
  },
];

const BLOCKED_HELP: Record<PushPlatform, string> = {
  IOS: 'Abre Ajustes del iPhone o iPad → Notificaciones → ChefChek, activa «Permitir notificaciones» y vuelve aquí.',
  ANDROID: 'Permite las notificaciones de ChefChek en los ajustes del navegador o de la app y vuelve aquí.',
  DESKTOP: 'Permite las notificaciones de esta página en los ajustes del navegador y vuelve aquí.',
};

/** Configuración → Avisos. Solo aparece a quien está autorizado a recibirlos. */
export function PushAlertsSection() {
  const { data } = usePushState();
  if (!data?.allowed) return null;
  return (
    <section className="rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--on-surface)]">
        <BellRing aria-hidden className="h-5 w-5 text-[var(--primary)]" />
        Avisos
      </h2>
      <p className="mt-1 text-sm text-[var(--on-surface-variant)]">
        Recibe en el móvil las incidencias del personal, aunque ChefChek esté cerrado. Un aviso puede no llegar por la
        conexión, la batería o los permisos: la lista completa está siempre en Fichar.
      </p>
      <div className="mt-4 space-y-5">
        <PushAlertsPanel state={data} />
      </div>
    </section>
  );
}

function PushAlertsPanel({ state }: { state: Extract<PushState, { allowed: true }> }) {
  const { data: device } = usePushDeviceState();
  if (!state.publicKey) {
    return (
      <p className="text-sm text-[var(--on-surface)]">
        Los avisos todavía no están configurados en el servidor. Aún no se pueden activar.
      </p>
    );
  }
  const isActive = state.devices.some((item) => item.endpointHash === device?.endpointHash);
  return (
    <>
      {!state.alertsEnabled && (
        <p className="flex items-start gap-2 rounded-xl border border-[var(--outline-variant)] p-3 text-sm text-[var(--on-surface)]">
          <CircleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          Los avisos automáticos están apagados. Puedes activar el móvil y enviarle una prueba, pero todavía no recibirás
          incidencias.
        </p>
      )}
      {!isActive && <ActivateThisDevice publicKey={state.publicKey} />}
      {state.devices.length > 0 && (
        <div>
          <h3 className="mb-2 font-medium text-[var(--on-surface)]">Tus dispositivos</h3>
          <ul className="divide-y divide-[var(--outline-variant)] rounded-xl border border-[var(--outline-variant)]">
            {state.devices.map((item) => (
              <PushDeviceRow key={item.id} device={item} isThisDevice={item.endpointHash === device?.endpointHash} />
            ))}
          </ul>
        </div>
      )}
      <PreferencesForm preferences={state.preferences} />
    </>
  );
}

function ActivateThisDevice({ publicKey }: { publicKey: string }) {
  const notify = useNotification();
  const { data: device, isError } = usePushDeviceState();
  const activate = useActivatePush();

  if (isError) {
    return (
      <p className="text-sm text-[var(--on-surface)]">
        No se ha podido comprobar si este navegador admite avisos. Recarga la página.
      </p>
    );
  }
  if (!device) return <p className="text-sm text-[var(--on-surface-variant)]">Comprobando este dispositivo…</p>;
  if (device.support === 'install') {
    return (
      <div className="text-sm text-[var(--on-surface)]">
        <p className="font-medium">Para recibir avisos en este iPhone o iPad:</p>
        <ol className="mt-1 list-decimal space-y-1 pl-5">
          <li>Abre ChefChek en Safari.</li>
          <li>Pulsa Compartir y después «Añadir a pantalla de inicio».</li>
          <li>Abre ChefChek desde el icono nuevo e inicia sesión.</li>
          <li>Vuelve a Configuración → Avisos y actívalos.</li>
        </ol>
        <p className="mt-2 text-[var(--on-surface-variant)]">Necesitas iOS o iPadOS 16.4 o posterior.</p>
      </div>
    );
  }
  if (device.support === 'unsupported') {
    return (
      <p className="text-sm text-[var(--on-surface)]">
        {device.platform === 'IOS'
          ? 'Este iPhone o iPad no admite avisos. Actualízalo a iOS o iPadOS 16.4 o posterior.'
          : 'Este navegador no admite avisos. Prueba con otro o actualízalo.'}
      </p>
    );
  }
  if (device.support === 'blocked') {
    return (
      <p className="text-sm text-[var(--on-surface)]">
        <span className="font-medium">Las notificaciones están bloqueadas.</span> {BLOCKED_HELP[device.platform]}
      </p>
    );
  }

  // Sin esperas antes de activar: iOS solo deja pedir permiso justo al pulsar.
  const handleActivate = () =>
    activate.mutate(publicKey, {
      onSuccess: () =>
        notify({ type: 'success', title: 'Avisos activados', message: 'Envía una prueba para comprobar que llegan.' }),
      onError: (error) => notify({ type: 'error', title: 'No se han activado', message: errorMessage(error) }),
    });

  return (
    <div>
      <button type="button" onClick={handleActivate} disabled={activate.isPending} className={primaryBtnCls}>
        <BellRing aria-hidden className="h-4 w-4" />
        {activate.isPending ? 'Activando…' : 'Activar avisos en este dispositivo'}
      </button>
      <p className="mt-2 text-sm text-[var(--on-surface-variant)]">
        El nombre del trabajador puede verse con la pantalla bloqueada.
      </p>
    </div>
  );
}

function PreferencesForm({ preferences }: { preferences: PushPreferences }) {
  const notify = useNotification();
  const save = useSavePushPreferences();
  // Mientras se guarda se enseña lo elegido; después manda el servidor.
  const shown = save.isPending ? save.variables : preferences;

  const handleToggle = (key: keyof PushPreferences) =>
    save.mutate(
      { ...shown, [key]: !shown[key] },
      { onError: (error) => notify({ type: 'error', title: 'No se ha guardado', message: errorMessage(error) }) },
    );

  return (
    <fieldset disabled={save.isPending}>
      <legend className="mb-2 font-medium text-[var(--on-surface)]">Qué avisos quieres recibir</legend>
      <ul className="divide-y divide-[var(--outline-variant)] rounded-xl border border-[var(--outline-variant)]">
        {CATEGORIES.map(({ key, label, help }) => (
          <li key={key}>
            <label className="flex min-h-[44px] cursor-pointer items-start gap-3 px-3 py-3">
              <input
                type="checkbox"
                className="mt-1 h-4 w-4 cursor-pointer accent-[var(--primary)] [color-scheme:light_dark]"
                checked={shown[key]}
                onChange={() => handleToggle(key)}
              />
              <span>
                <span className="block font-medium text-[var(--on-surface)]">{label}</span>
                <span className="block text-sm text-[var(--on-surface-variant)]">{help}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
