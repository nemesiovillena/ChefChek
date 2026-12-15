import { AlertTriangle, ChevronDown } from 'lucide-react';
import type { ScheduleAlert } from '@/lib/turnos-types';
import { cardCls } from '../../check-in/components/check-in-form-styles';
import { formatWeekday } from './week-utils';

/**
 * Avisos legales de la semana planificada. Orientativos: no impiden guardar ni publicar.
 * Se puede plegar; no se ocultan uno a uno porque se recalculan con cada cambio de turnos.
 */
export function ScheduleAlertsCard({ alerts }: { alerts: ScheduleAlert[] }) {
  if (alerts.length === 0) return null;
  return (
    <details open className={`${cardCls} group border-amber-500/60`} aria-label="Avisos de la semana">
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
        <AlertTriangle className="h-5 w-5 text-amber-600" aria-hidden />
        {alerts.length} aviso{alerts.length === 1 ? '' : 's'} en esta semana
        <ChevronDown className="ml-auto h-5 w-5 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
      </summary>
      <ul className="mt-2 space-y-1 text-sm">
        {alerts.map((alert) => (
          <li key={`${alert.code}-${alert.employeeId}-${alert.date}`}>
            {alert.date && <span className="font-medium capitalize">{formatWeekday(alert.date)}: </span>}
            {alert.message}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-[var(--on-surface-variant)]">
        Son avisos orientativos según los parámetros de convenio de Ajustes de fichaje. No impiden guardar ni publicar.
      </p>
    </details>
  );
}
