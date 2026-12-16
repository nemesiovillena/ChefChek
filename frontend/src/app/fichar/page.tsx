'use client';

import { readSavedThemeIsDark } from '@/lib/saved-theme';
import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, CloudOff, Delete, FileText, Loader2, MapPin, X } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import ProtectedRoute from '@/components/protected-route';
import { CheckInPersonalCard } from '@/app/dashboard/check-in/components/check-in-personal-card';
import { canManageCheckIn } from '@/app/dashboard/check-in/components/check-in-form-styles';
import { useAuth } from '@/contexts/auth.context';
import { CHECK_IN_KEYS, useKioskState, useRecordPunch } from '@/hooks/use-check-in';
import { useOfflinePunchQueue } from '@/hooks/use-offline-punch-queue';
import {
  allowedAfter,
  encryptPinForPunch,
  enqueuePunch,
  isNetworkError,
  saveSnapshot,
  statusAfterPunch,
} from '@/lib/check-in-offline';
import {
  MISSING_EXIT_DOT,
  MISSING_EXIT_LABEL,
  PUNCH_ACTION_LABELS,
  PUNCH_LABELS,
  STATUS_DOT,
  STATUS_LABELS,
  formatTime,
  newPunchId,
} from '@/lib/check-in-punch';
import type { KioskEmployee, KioskState, PunchType } from '@/lib/check-in-types';

export const dynamic = 'force-dynamic';

const CENTER_KEY = 'chefchek.kiosk.centerId';
const CENTER_EVENT = 'chefchek-kiosk-center';
/** Tras fichar o por inactividad, el kiosco vuelve solo a la lista. */
const DONE_SCREEN_MS = 4000;

// ── Centro del dispositivo, recordado en este navegador ─────────────────────
// useSyncExternalStore: leer localStorage durante el render rompe la
// hidratación (el servidor no lo tiene); así el primer render es siempre null.
function subscribeCenter(callback: () => void) {
  window.addEventListener(CENTER_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(CENTER_EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}
function readStoredCenter(): string | null {
  try {
    return window.localStorage.getItem(CENTER_KEY);
  } catch {
    return null;
  }
}
function storeCenter(id: string | null) {
  try {
    if (id) window.localStorage.setItem(CENTER_KEY, id);
    else window.localStorage.removeItem(CENTER_KEY);
  } catch {
    // Sin almacenamiento (modo privado): se elegirá el centro en cada visita.
  }
  window.dispatchEvent(new Event(CENTER_EVENT));
}

// ── Reloj ───────────────────────────────────────────────────────────────────
let clockValue = '';
const clockText = () => new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
function subscribeClock(callback: () => void) {
  clockValue = clockText();
  const timer = window.setInterval(() => {
    const next = clockText();
    if (next !== clockValue) {
      clockValue = next;
      callback();
    }
  }, 1000);
  return () => window.clearInterval(timer);
}

const bigBtn =
  'flex min-h-[72px] items-center justify-center gap-2 rounded-2xl px-4 text-xl font-semibold disabled:opacity-40';

interface DoneInfo {
  name: string;
  type: PunchType;
  time: string;
  /** Guardado en el dispositivo, pendiente de enviar. */
  offline?: boolean;
}

/** Longitud máxima de la contraseña en el kiosco (la misma que acepta el servidor). */
const PASSWORD_MAX_LENGTH = 64;
/**
 * Sin conexión la clave viaja cifrada con RSA junto al id del fichaje, y ese
 * cifrado solo admite 190 bytes: quedan 150 para la clave.
 */
const OFFLINE_SECRET_MAX_BYTES = 150;

/** Elegir acción + clave de una persona. Se monta con `key` por empleado. */
function PunchPad({
  employee,
  centerId,
  pinLength,
  online,
  onSaveOffline,
  onCancel,
  onDone,
}: {
  employee: KioskEmployee;
  centerId: string;
  pinLength: number;
  online: boolean;
  /** Guarda el fichaje en el dispositivo; lanza si no se puede guardar. */
  onSaveOffline: (punch: { id: string; type: PunchType; deviceTime: string; pin: string }) => Promise<void>;
  onCancel: () => void;
  onDone: (info: DoneInfo) => void;
}) {
  const record = useRecordPunch();
  const [chosenType, setType] = useState<PunchType | null>(null);
  // Solo se da por elegida la acción cuando es la única posible. Con dos o más
  // (salida o pausa) la persona elige antes de teclear: el PIN se envía solo al
  // completarse y una salida registrada por error es un registro de jornada que
  // luego tiene que corregir un responsable. Si la lista se refresca y la acción
  // elegida ya no vale (alguien fichó por otra vía), se vuelve a pedir.
  const type =
    chosenType && employee.allowedTypes.includes(chosenType)
      ? chosenType
      : !employee.missingExit && employee.allowedTypes.length === 1
        ? employee.allowedTypes[0]
        : null;
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // Quien tiene cuenta en Equipo se identifica con esa contraseña: no tiene
  // longitud fija, así que se confirma con el botón Fichar. Muchas son
  // numéricas y se teclean con el mismo teclado; el resto, con el del sistema.
  const usesPassword = employee.credentialType === 'PASSWORD';
  const maxLength = usesPassword ? PASSWORD_MAX_LENGTH : pinLength;
  const [fullKeyboard, setFullKeyboard] = useState(false);

  async function submit(fullPin: string) {
    if (!type) return;
    setSending(true);
    setError(null);
    const id = newPunchId();
    const deviceTime = new Date().toISOString();
    // Sin red el PIN no se puede comprobar aquí: se guarda cifrado y lo
    // valida el servidor al enviar. Si no cuadra, lo revisará un responsable.
    const saveOffline = async () => {
      if (new TextEncoder().encode(fullPin).length > OFFLINE_SECRET_MAX_BYTES) {
        throw new Error('Clave demasiado larga para fichar sin conexión.');
      }
      await onSaveOffline({ id, type, deviceTime, pin: fullPin });
      onDone({ name: employee.name, type, time: formatTime(deviceTime), offline: true });
    };
    try {
      if (!online) {
        await saveOffline();
        return;
      }
      // El kiosco es fijo dentro del local: no se pide la ubicación.
      const saved = await record.mutateAsync({
        id,
        type,
        employeeId: employee.id,
        pin: fullPin,
        locationId: centerId,
        deviceTime,
      });
      onDone({ name: employee.name, type, time: formatTime(saved.occurredAt) });
    } catch (err) {
      if (isNetworkError(err)) {
        try {
          await saveOffline();
          return;
        } catch {
          setError('Sin conexión y no se pudo guardar en el dispositivo.');
        }
      } else {
        setError(err instanceof Error && err.message ? err.message : 'No se pudo fichar.');
      }
      setPin('');
      setSending(false);
    }
  }

  function press(digit: string) {
    if (sending || !type || pin.length >= maxLength) return;
    const next = pin + digit;
    setPin(next);
    setError(null);
    if (!usesPassword && next.length === pinLength) void submit(next);
  }

  const canSubmitPassword = usesPassword && type !== null && pin.length >= 4 && !sending;

  if (!employee.hasPin) {
    return (
      <div className="mx-auto max-w-md space-y-6 text-center">
        <p className="text-2xl font-semibold">{employee.name}</p>
        <p className="text-lg text-[var(--on-surface-variant)]">
          Todavía no tienes PIN. Pídeselo a un responsable para poder fichar aquí.
        </p>
        <button type="button" onClick={onCancel} className={`${bigBtn} w-full border border-[var(--outline-variant)]`}>
          <ArrowLeft className="h-6 w-6" /> Volver
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-5">
      <div className="text-center">
        <p className="text-2xl font-semibold">{employee.name}</p>
        <p className="text-[var(--on-surface-variant)]">
          {employee.missingExit ? MISSING_EXIT_LABEL : STATUS_LABELS[employee.status]}
        </p>
        {employee.missingExit ? (
          <p className="mt-2 text-lg">Tu última entrada no tiene salida. Elige si ahora entras o sales.</p>
        ) : (
          !type && (
            <p className="mt-2 text-lg">
              Elige qué vas a fichar y después {usesPassword ? 'escribe tu contraseña' : 'teclea tu PIN'}.
            </p>
          )
        )}
      </div>

      <div className="flex gap-2">
        {employee.allowedTypes.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setType(option)}
            disabled={sending}
            aria-pressed={type === option}
            className={`${bigBtn} min-h-[60px] flex-1 text-lg ${
              type === option
                ? 'bg-[var(--primary)] text-primary-foreground'
                : 'border border-[var(--outline-variant)]'
            }`}
          >
            {PUNCH_ACTION_LABELS[option]}
          </button>
        ))}
      </div>

      {usesPassword ? (
        <div className="space-y-2">
          <p className="text-center text-[var(--on-surface-variant)]">Tu contraseña de Equipo</p>
          {fullKeyboard ? (
            <input
              type="password"
              value={pin}
              onChange={(e) => {
                setPin(e.target.value.slice(0, PASSWORD_MAX_LENGTH));
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && canSubmitPassword) void submit(pin);
              }}
              disabled={sending || !type}
              autoFocus
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-label="Contraseña"
              className="min-h-[56px] w-full rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-4 text-center text-2xl"
            />
          ) : (
            <div
              className="flex min-h-[20px] flex-wrap justify-center gap-2"
              aria-label={`Contraseña: ${pin.length} caracteres`}
            >
              {Array.from({ length: Math.max(pin.length, 4) }, (_, i) => (
                <span
                  key={i}
                  className={`h-5 w-5 rounded-full border-2 border-[var(--primary)] ${i < pin.length ? 'bg-[var(--primary)]' : ''}`}
                />
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="flex justify-center gap-3" aria-label={`PIN: ${pin.length} de ${pinLength} dígitos`}>
          {Array.from({ length: pinLength }, (_, i) => (
            <span
              key={i}
              className={`h-5 w-5 rounded-full border-2 border-[var(--primary)] ${i < pin.length ? 'bg-[var(--primary)]' : ''}`}
            />
          ))}
        </div>
      )}
      <p className="min-h-[28px] text-center text-lg text-[var(--error)]" role="alert">
        {error}
      </p>

      {usesPassword && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void submit(pin)}
            disabled={!canSubmitPassword}
            className={`${bigBtn} flex-1 bg-[var(--primary)] text-xl text-primary-foreground disabled:opacity-50`}
          >
            {sending ? <Loader2 className="h-6 w-6 animate-spin" /> : <Check className="h-6 w-6" />} Fichar
          </button>
          <button
            type="button"
            onClick={() => {
              setFullKeyboard((prev) => !prev);
              setPin('');
            }}
            disabled={sending}
            className={`${bigBtn} border border-[var(--outline-variant)] px-4 text-base`}
          >
            {fullKeyboard ? 'Teclado numérico' : 'Tiene letras'}
          </button>
        </div>
      )}

      <div className={fullKeyboard && usesPassword ? 'hidden' : 'grid grid-cols-3 gap-3'}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
          <button
            key={digit}
            type="button"
            onClick={() => press(digit)}
            disabled={sending || !type}
            className={`${bigBtn} bg-[var(--surface-container-high)] text-3xl`}
          >
            {digit}
          </button>
        ))}
        <button type="button" onClick={onCancel} disabled={sending} className={`${bigBtn} border border-[var(--outline-variant)]`} aria-label="Cancelar">
          <X className="h-7 w-7" />
        </button>
        <button type="button" onClick={() => press('0')} disabled={sending || !type} className={`${bigBtn} bg-[var(--surface-container-high)] text-3xl`}>
          0
        </button>
        <button
          type="button"
          onClick={() => setPin((prev) => prev.slice(0, -1))}
          disabled={sending}
          className={`${bigBtn} border border-[var(--outline-variant)]`}
          aria-label="Borrar"
        >
          {sending ? <Loader2 className="h-7 w-7 animate-spin" /> : <Delete className="h-7 w-7" />}
        </button>
      </div>
    </div>
  );
}

function LegalTexts({ state, onClose }: { state: KioskState; onClose: () => void }) {
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <button type="button" onClick={onClose} className={`${bigBtn} min-h-[56px] border border-[var(--outline-variant)] text-lg`}>
        <ArrowLeft className="h-5 w-5" /> Volver
      </button>
      {state.legalTexts.map((text) => (
        <section key={text.id} className="rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container)] p-4">
          <h2 className="mb-2 text-lg font-semibold">{text.title}</h2>
          <p className="whitespace-pre-line text-sm">{text.content}</p>
        </section>
      ))}
    </div>
  );
}

function Kiosk() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { online, pendingCount } = useOfflinePunchQueue(user?.id);
  const storedCenter = useSyncExternalStore(subscribeCenter, readStoredCenter, () => null);
  const clock = useSyncExternalStore(subscribeClock, () => clockValue, () => '');
  const { data: base, error: baseError } = useKioskState(null);
  // Con un solo centro no hay nada que elegir.
  const centerId =
    base?.centers.find((c) => c.id === storedCenter)?.id ?? (base?.centers.length === 1 ? base.centers[0].id : null);
  const { data: state } = useKioskState(centerId);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [done, setDone] = useState<DoneInfo | null>(null);
  const [showLegal, setShowLegal] = useState(false);

  function handleDone(info: DoneInfo) {
    setSelectedId(null);
    setDone(info);
    window.setTimeout(() => setDone((current) => (current === info ? null : current)), DONE_SCREEN_MS);
  }

  const selected = state?.employees.find((e) => e.id === selectedId) ?? null;

  /** Fichaje sin red: PIN cifrado a la cola y la lista avanza en local. */
  async function saveOffline(
    employee: KioskEmployee,
    punch: { id: string; type: PunchType; deviceTime: string; pin: string },
  ) {
    if (!state || !centerId || !user) throw new Error('No se pudo guardar el fichaje. Vuelve a intentarlo.');
    const encryptedPin = await encryptPinForPunch(state.pinPublicKey, punch.id, punch.pin);
    enqueuePunch(
      user.id,
      {
        id: punch.id,
        type: punch.type,
        deviceTime: punch.deviceTime,
        employeeId: employee.id,
        locationId: centerId,
        encryptedPin,
      },
      employee.name,
    );
    const status = statusAfterPunch(punch.type);
    const next: KioskState = {
      ...state,
      offline: true,
      employees: state.employees.map((e) =>
        e.id === employee.id ? { ...e, status, missingExit: false, allowedTypes: allowedAfter(status, state.allowBreaks !== false) } : e,
      ),
    };
    saveSnapshot(`kiosk.${centerId}`, next);
    queryClient.setQueryData([...CHECK_IN_KEYS.kiosk, centerId], next);
  }

  let content: React.ReactNode;
  if (baseError) {
    content = (
      <div className="mx-auto max-w-md space-y-4 text-center">
        <p className="text-xl font-semibold">No se pudo cargar la lista del equipo</p>
        <p className="text-[var(--on-surface-variant)]">Comprueba la conexión y vuelve a intentarlo.</p>
        <p className="text-sm text-[var(--on-surface-variant)]">{baseError.message}</p>
        <button type="button" onClick={() => window.location.reload()} className={`${bigBtn} bg-[var(--primary)] text-primary-foreground`}>
          Volver a intentarlo
        </button>
        <Link href="/dashboard" className={`${bigBtn} border border-[var(--outline-variant)]`}>
          Volver a ChefChek
        </Link>
      </div>
    );
  } else if (!base) {
    content = <p className="text-center text-[var(--on-surface-variant)]">Cargando…</p>;
  } else if (!base.readiness.ready) {
    content = (
      <div className="mx-auto max-w-md space-y-2 text-center">
        <p className="text-xl font-semibold">El fichaje todavía no está disponible</p>
        <p className="text-[var(--on-surface-variant)]">
          Un administrador tiene que validar los textos legales en Ajustes de fichaje.
        </p>
      </div>
    );
  } else if (!centerId) {
    content = (
      <div className="mx-auto max-w-md space-y-3">
        <p className="text-center text-xl font-semibold">¿En qué centro está este dispositivo?</p>
        {base.centers.map((center) => (
          <button
            key={center.id}
            type="button"
            onClick={() => storeCenter(center.id)}
            className={`${bigBtn} w-full bg-[var(--surface-container-high)]`}
          >
            <MapPin className="h-6 w-6" /> {center.name}
          </button>
        ))}
      </div>
    );
  } else if (!state) {
    content = <p className="text-center text-[var(--on-surface-variant)]">Cargando…</p>;
  } else if (showLegal) {
    content = <LegalTexts state={state} onClose={() => setShowLegal(false)} />;
  } else if (done) {
    content = (
      <button type="button" onClick={() => setDone(null)} className="mx-auto flex max-w-md flex-col items-center gap-4 text-center">
        <span className="flex h-24 w-24 items-center justify-center rounded-full bg-[var(--primary)] text-primary-foreground">
          <Check className="h-14 w-14" />
        </span>
        <span className="text-3xl font-semibold">{PUNCH_LABELS[done.type]} registrada</span>
        <span className="text-2xl">{done.name}</span>
        <span className="text-2xl text-[var(--on-surface-variant)]">{done.time}</span>
        {done.offline && (
          <span className="text-lg text-[var(--on-surface-variant)]">
            Guardada sin conexión: se enviará al recuperar la red.
          </span>
        )}
      </button>
    );
  } else if (selected) {
    content = (
      <PunchPad
        key={selected.id}
        employee={selected}
        centerId={centerId}
        pinLength={state.pinLength}
        online={online}
        onSaveOffline={(punch) => saveOffline(selected, punch)}
        onCancel={() => setSelectedId(null)}
        onDone={handleDone}
      />
    );
  } else {
    content = (
      <>
        <p className="mb-4 text-center text-xl">Toca tu nombre para fichar</p>
        {state.employees.length === 0 && (
          <p className="text-center text-[var(--on-surface-variant)]">No hay empleados asignados a este centro.</p>
        )}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">
          {state.employees.map((employee) => (
            <button
              key={employee.id}
              type="button"
              onClick={() => setSelectedId(employee.id)}
              className={`${bigBtn} flex-col bg-[var(--surface-container-high)] py-3`}
            >
              <span className="text-center leading-tight">{employee.name}</span>
              <span className="flex items-center gap-2 text-sm font-normal text-[var(--on-surface-variant)]">
                <span className={`h-3 w-3 rounded-full ${employee.missingExit ? MISSING_EXIT_DOT : STATUS_DOT[employee.status]}`} aria-hidden />
                {employee.missingExit ? MISSING_EXIT_LABEL : STATUS_LABELS[employee.status]}
              </span>
            </button>
          ))}
        </div>
      </>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface)] text-[var(--on-surface)]">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--outline-variant)] px-4 py-3">
        <div>
          <p className="text-lg font-semibold">Fichaje</p>
          <p className="text-sm text-[var(--on-surface-variant)]">{state?.center?.name ?? ''}</p>
        </div>
        <div className="text-center">
          <p className="text-3xl font-semibold tabular-nums">{clock}</p>
          {(!online || pendingCount > 0) && (
            <p className="flex items-center justify-center gap-1 text-sm text-[var(--error)]">
              <CloudOff className="h-4 w-4" />
              {[!online && 'Sin conexión', pendingCount > 0 && `${pendingCount} por enviar`].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 text-sm">
          {state && state.legalTexts.length > 0 && (
            <button type="button" onClick={() => setShowLegal(true)} className="flex min-h-[44px] items-center gap-1 px-2 underline">
              <FileText className="h-4 w-4" /> Información legal
            </button>
          )}
          {base && base.centers.length > 1 && centerId && (
            <button type="button" onClick={() => storeCenter(null)} className="min-h-[44px] px-2 underline">
              Cambiar centro
            </button>
          )}
          <Link href="/dashboard" className="flex min-h-[44px] items-center px-2 underline">
            Salir
          </Link>
        </div>
      </div>
      <div className="flex-1 p-4 md:p-8">{content}</div>
      {/* Siempre montado: así el lector de pantalla anuncia cada fichaje que se registra. */}
      <p role="status" className="sr-only">
        {done ? `${PUNCH_LABELS[done.type]} registrada: ${done.name}, ${done.time}` : ''}
      </p>
    </div>
  );
}

/** Fichaje de una cuenta personal, sin el menú de la aplicación. */
function PersonalScreen({ canOpenKiosk, onOpenKiosk }: { canOpenKiosk: boolean; onOpenKiosk: () => void }) {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--surface)] text-[var(--on-surface)]">
      <div className="flex items-center justify-between gap-3 border-b border-[var(--outline-variant)] px-4 py-3">
        <p className="text-lg font-semibold">Fichaje</p>
        <div className="flex items-center gap-2 text-sm">
          {canOpenKiosk && (
            <button type="button" onClick={onOpenKiosk} className="min-h-[44px] px-2 underline">
              Tablet para todo el equipo
            </button>
          )}
          <Link href="/dashboard" className="flex min-h-[44px] items-center px-2 underline">
            Ir a ChefChek
          </Link>
        </div>
      </div>
      <div className="mx-auto w-full max-w-2xl flex-1 p-4 md:p-8">
        <CheckInPersonalCard />
      </div>
    </div>
  );
}

function FicharScreen() {
  const { user } = useAuth();
  // Gerencia puede entrar directa al kiosco con /fichar?modo=kiosco (para ver
  // quién está dentro). Solo se monta en cliente, tras ProtectedRoute.
  const [kioskMode, setKioskMode] = useState(
    () =>
      canManageCheckIn(user) &&
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('modo') === 'kiosco',
  );
  // Una cuenta compartida siempre es kiosco; una personal ficha por sí misma.
  if (user?.isSharedAccount || kioskMode) return <Kiosk />;
  return <PersonalScreen canOpenKiosk={canManageCheckIn(user)} onOpenKiosk={() => setKioskMode(true)} />;
}

/**
 * Pantalla de fichaje a pantalla completa y punto de entrada de la app
 * instalada. Es la única ruta que funciona sin conexión (ver public/sw.js).
 */
export default function FicharPage() {
  // Se abre directa (kiosco, app instalada) sin pasar por el layout del panel,
  // que es quien aplica el tema: sin esto salía siempre en claro.
  const [isDark] = useState(readSavedThemeIsDark);
  return (
    <div className={`${isDark ? 'dark' : ''} min-h-screen bg-background text-foreground`} suppressHydrationWarning>
      <ProtectedRoute>
        <FicharScreen />
      </ProtectedRoute>
    </div>
  );
}
