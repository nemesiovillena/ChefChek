'use client';

import { useState } from 'react';
import { CalendarCheck2, CalendarX2, Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/auth.context';
import { useNotification } from '@/components/notification-system';
import { useOpenSictedToday, useSictedPerformers, useUndoOpenSictedToday } from '@/hooks/use-sicted';
import type { ChecklistTodayStatus } from '@/lib/sicted-types';

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Inténtalo de nuevo.');

/**
 * Hoy figura de cierre: en vez de una lista vacía, explica por qué no hay hojas y deja abrir el
 * día. Cualquiera puede abrirlo; desde una cuenta compartida (Sala, Cocina) antes se elige quién
 * abre, para que quede su nombre y no el de la cuenta.
 */
export function SictedClosedDayCard() {
  const { user } = useAuth();
  const notify = useNotification();
  const openToday = useOpenSictedToday();
  const sharedAccount = !!user?.isSharedAccount;
  const { data: performers, isLoading: performersLoading } = useSictedPerformers();
  const [askingWho, setAskingWho] = useState(false);

  async function open(performedByUserId?: string) {
    try {
      await openToday.mutateAsync({ performedByUserId });
    } catch (err) {
      notify({ type: 'error', title: 'No se ha podido abrir hoy', message: errorMessage(err) });
    }
  }

  if (askingWho) {
    return (
      <section className="mt-5 flex flex-col gap-4 rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container)] p-5">
        <h3 className="text-xl font-semibold text-[var(--on-surface)]">¿Quién abre hoy?</h3>
        <p className="text-[var(--on-surface-variant)]">Elige tu nombre: queda apuntado en el registro de SICTED.</p>
        {performersLoading ? (
          <Loader2 className="h-5 w-5 animate-spin text-[var(--primary)]" />
        ) : (performers ?? []).length === 0 ? (
          <p className="text-[var(--on-surface-variant)]">No hay personas que elegir: pide a un encargado que lo abra.</p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {(performers ?? []).map((person) => (
              <button
                key={person.id}
                type="button"
                disabled={openToday.isPending}
                onClick={() => open(person.id)}
                className="min-h-[52px] rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 text-base font-medium text-[var(--on-surface)] disabled:opacity-60"
              >
                {person.name}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => setAskingWho(false)}
          className="min-h-[44px] text-[var(--on-surface-variant)]"
        >
          Cancelar
        </button>
      </section>
    );
  }

  return (
    <section className="mt-5 flex flex-col items-center gap-3 rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container)] px-5 py-7 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--surface-container-high)]">
        <CalendarX2 aria-hidden className="h-7 w-7 text-[var(--on-surface)]" />
      </span>
      <h3 className="text-xl font-semibold text-[var(--on-surface)]">Hoy figura como día de cierre</h3>
      <p className="max-w-md text-[var(--on-surface-variant)]">
        Por eso no hay hojas. Si hoy abrís, púlsalo y salen al momento.
      </p>
      <button
        type="button"
        disabled={openToday.isPending}
        onClick={() => (sharedAccount ? setAskingWho(true) : open())}
        className="mt-1 flex min-h-[52px] w-full max-w-sm items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-lg font-semibold text-primary-foreground disabled:opacity-60"
      >
        {openToday.isPending && <Loader2 aria-hidden className="h-5 w-5 animate-spin" />}
        Hoy abrimos
      </button>
      <p className="text-sm text-[var(--on-surface-variant)]">Queda apuntado quién lo pulsa. Se puede deshacer.</p>
    </section>
  );
}

/** Tras «Hoy abrimos»: quién abrió y, mientras nadie haya marcado nada, la opción de deshacerlo. */
export function SictedOpenedTodayStrip({ status }: { status: ChecklistTodayStatus }) {
  const notify = useNotification();
  const undo = useUndoOpenSictedToday();
  if (!status.openedToday) return null;
  const time = new Date(status.openedToday.openedAt).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

  async function handleUndo() {
    try {
      await undo.mutateAsync();
    } catch (err) {
      notify({ type: 'error', title: 'No se ha podido deshacer', message: errorMessage(err) });
    }
  }

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--outline-variant)] px-3 py-2 text-sm text-[var(--on-surface-variant)]">
      <CalendarCheck2 aria-hidden className="h-5 w-5 shrink-0" />
      <span className="flex-1">
        Abierto hoy por <span className="font-medium text-[var(--on-surface)]">{status.openedToday.openedByName}</span>, {time}
      </span>
      {status.canUndo && (
        <button
          type="button"
          disabled={undo.isPending}
          onClick={handleUndo}
          className="min-h-[44px] rounded-lg border border-[var(--outline-variant)] px-3 font-medium text-[var(--on-surface)] disabled:opacity-60"
        >
          Deshacer
        </button>
      )}
    </div>
  );
}
