'use client';

import { Suspense, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/auth.context';
import { useNotification } from '@/components/notification-system';
import { useMountEffect } from '@/hooks/use-mount-effect';

const BACKUPS_URL = '/dashboard/backups#copias-propias';

interface BackupAccountReturnProps {
  /** «Google Drive», «Dropbox». */
  name: string;
  /** Web del proveedor donde se da el permiso, para el mensaje de error. */
  provider: string;
  complete: { mutateAsync: (vars: { code: string; state: string }) => Promise<unknown> };
}

/**
 * Vuelta del proveedor tras dar permiso. Envía el código al backend con la
 * sesión del usuario: el backend comprueba que el permiso lo pidió él.
 */
export function BackupAccountReturn(props: BackupAccountReturnProps) {
  const { isLoading, isAuthenticated } = useAuth();
  return (
    <main className="mx-auto max-w-lg p-6">
      {isLoading || !isAuthenticated ? (
        <Waiting name={props.name} />
      ) : (
        <Suspense fallback={<Waiting name={props.name} />}>
          <CompleteConnection {...props} />
        </Suspense>
      )}
    </main>
  );
}

function Waiting({ name }: { name: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-[var(--on-surface-variant)]">
      <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
      Conectando {name}…
    </p>
  );
}

function CompleteConnection({ name, provider, complete }: BackupAccountReturnProps) {
  const params = useSearchParams();
  const router = useRouter();
  const notify = useNotification();
  const sent = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useMountEffect(() => {
    // El state es de un solo uso: no se envía dos veces (modo estricto).
    if (sent.current) return;
    sent.current = true;
    const code = params.get('code');
    const state = params.get('state');
    if (params.get('error') || !code || !state) {
      setError(`No se ha dado permiso en ${provider}. Puedes volver a intentarlo cuando quieras.`);
      return;
    }
    complete
      .mutateAsync({ code, state })
      .then(() => {
        notify({ type: 'success', title: `${name} conectado: la prueba ha funcionado`, message: '' });
        router.replace(BACKUPS_URL);
      })
      .catch((e: Error) => setError(e.message));
  });

  if (!error) return <Waiting name={name} />;
  return (
    <div className="space-y-3">
      <p role="alert" className="rounded-lg bg-[var(--error-container)] p-3 text-sm text-[var(--on-error-container)]">
        {error}
      </p>
      <Link href={BACKUPS_URL} className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--primary)]">
        Volver a Copias de seguridad
      </Link>
    </div>
  );
}
