import { CircleAlert, CircleCheck, CircleHelp, type LucideIcon } from 'lucide-react';
import type { ServerBackupStatus } from '@/hooks/use-backups';

const ERROR_TONE = 'bg-error-container text-on-error-container';
const NEUTRAL_TONE = 'border border-[var(--outline-variant)] text-[var(--on-surface)]';

const STATES: Record<
  ServerBackupStatus['state'],
  { icon: LucideIcon; tone: string; title: string; detail: string }
> = {
  OK: {
    icon: CircleCheck,
    tone: NEUTRAL_TONE,
    title: 'La copia del servidor está al día',
    detail: 'Es reciente y tiene un tamaño normal. Esta comprobación no prueba a restaurarla.',
  },
  MISSING: {
    icon: CircleAlert,
    tone: ERROR_TONE,
    title: 'No se encuentra ninguna copia del servidor',
    detail: 'Avisa al soporte de ChefChek.',
  },
  STALE: {
    icon: CircleAlert,
    tone: ERROR_TONE,
    title: 'Falta la copia del servidor',
    detail: 'La última tiene más de 8 horas. Avisa al soporte de ChefChek.',
  },
  SMALL: {
    icon: CircleAlert,
    tone: ERROR_TONE,
    title: 'La última copia es más pequeña de lo normal',
    detail: 'Podría estar incompleta. Avisa al soporte de ChefChek.',
  },
  UNAVAILABLE: {
    icon: CircleHelp,
    tone: NEUTRAL_TONE,
    title: 'Ahora no se pueden comprobar las copias',
    detail: 'El almacenamiento no responde. No significa que falten copias.',
  },
  DISABLED: {
    icon: CircleHelp,
    tone: NEUTRAL_TONE,
    title: 'La copia del servidor no se comprueba en este entorno',
    detail: 'El almacenamiento de copias no está configurado.',
  },
};

export function formatBackupDate(iso: string): string {
  return new Date(iso).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Estado de la copia automática del servidor, con texto además de icono y color. */
export function ServerBackupStatusCard({ status }: { status: ServerBackupStatus }) {
  const { icon: Icon, tone, title, detail } = STATES[status.state];
  return (
    <div role="status" className={`flex items-start gap-3 rounded-lg p-4 text-sm ${tone}`}>
      <Icon aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
      <div className="space-y-1">
        <p className="font-medium">{title}</p>
        <p>{detail}</p>
        {status.lastGoodAt && <p>Última copia de tamaño normal: {formatBackupDate(status.lastGoodAt)}</p>}
        <p>Comprobado: {formatBackupDate(status.checkedAt)}</p>
      </div>
    </div>
  );
}

/** Carga, error y estado: igual en Configuración y en el panel de SUPERADMIN. */
export function ServerBackupStatusView({
  status,
  isError,
}: {
  status: ServerBackupStatus | undefined;
  isError: boolean;
}) {
  // Con un error se oculta el último dato: un «al día» antiguo podría ser falso.
  if (isError) {
    return (
      <p role="alert" className="text-sm text-[var(--on-surface)]">
        No se ha podido consultar el estado de las copias. Recarga la página.
      </p>
    );
  }
  if (!status) return <p className="text-sm text-[var(--on-surface-variant)]">Comprobando las copias…</p>;
  return <ServerBackupStatusCard status={status} />;
}
