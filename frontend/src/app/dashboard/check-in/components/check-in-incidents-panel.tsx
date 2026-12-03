'use client';

import Link from 'next/link';
import { CircleAlert, CircleCheck, RotateCw } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import { useConfirm } from '@/contexts/confirm.context';
import { useModules } from '@/features/modules/hooks/use-modules';
import { useReviewIncident, useTeamIncidents } from '@/hooks/use-team-incidents';
import { describeIncident, describeIncidentPunches, describeUnpublishedWeek } from '@/lib/check-in-incidents';
import { formatDay } from '@/lib/check-in-punch';
import type { TeamIncident, UnpublishedWeek } from '@/lib/check-in-types';
import { cardCls, errorMessage, secondaryBtnCls } from './check-in-form-styles';
import { RequestCard } from './check-in-requests-tab';
import { ReviewRow } from './check-in-review-panel';
import { workdayLink } from './check-in-unclosed-days-panel';

const actionCls = 'inline-flex min-h-[44px] items-center text-sm font-medium text-[var(--primary)] underline';

/** Para lo que fue real (una jornada larga, por ejemplo) y no hay nada que corregir. */
function MarkReviewedButton({ incident }: { incident: TeamIncident }) {
  const confirm = useConfirm();
  const notify = useNotification();
  const review = useReviewIncident();

  async function handleClick() {
    const ok = await confirm({
      title: `Dar por buena la incidencia de ${incident.employeeName}`,
      description: `${formatDay(incident.date)}: ${describeIncident(incident)}. Fichajes: ${describeIncidentPunches(incident)}. Dejará de salir en la lista. Los fichajes no cambian.`,
      confirmText: 'Dar por buena',
    });
    if (!ok) return;
    try {
      await review.mutateAsync({
        employeeId: incident.employeeId,
        key: incident.key,
      });
      notify({ type: 'success', title: 'Incidencia revisada', message: '' });
    } catch (error) {
      notify({
        type: 'error',
        title: 'No se ha guardado',
        message: errorMessage(error),
      });
    }
  }

  return (
    <button type="button" onClick={handleClick} disabled={review.isPending} className={actionCls}>
      Dar por buena
    </button>
  );
}

function IncidentRow({ incident, usesShifts }: { incident: TeamIncident; usesShifts: boolean }) {
  const shiftParams = new URLSearchParams({ dia: incident.date });
  if (incident.locationId) shiftParams.set('centro', incident.locationId);
  return (
    <li className="py-2">
      <p>
        <span className="font-medium">{incident.employeeName}</span>{' '}
        <span className="text-sm text-[var(--on-surface-variant)]">{formatDay(incident.date)}</span>
      </p>
      <p className="text-sm text-[var(--on-surface-variant)]">
        {describeIncident(incident)}
        {incident.pendingCorrection && ' · corrección pedida, pendiente de respuesta'}
      </p>
      <p className="text-sm text-[var(--on-surface)]">{describeIncidentPunches(incident)}</p>
      <div className="flex flex-wrap gap-x-4">
        <Link href={workdayLink(incident.date, incident.employeeId)} className={actionCls}>
          Ver jornada
        </Link>
        {usesShifts && incident.plannedStart && (
          <Link href={`/dashboard/turnos/planificador?${shiftParams}`} className={actionCls}>
            Cambiar turno
          </Link>
        )}
        {usesShifts && incident.type === 'SIN_ENTRADA' && (
          <Link href="/dashboard/turnos/ausencias" className={actionCls}>
            Registrar ausencia
          </Link>
        )}
        {!incident.ongoing && <MarkReviewedButton incident={incident} />}
      </div>
    </li>
  );
}

function IncidentGroup({ title, help, incidents }: { title: string; help: string; incidents: TeamIncident[] }) {
  const { isEnabled } = useModules();
  if (incidents.length === 0) return null;
  return (
    <div className={cardCls}>
      <h4 className="font-semibold">
        {title} ({incidents.length})
      </h4>
      <p className="mb-1 text-sm text-[var(--on-surface-variant)]">{help}</p>
      <ul className="divide-y divide-[var(--outline-variant)]">
        {incidents.map((incident) => (
          <IncidentRow
            key={`${incident.employeeId}:${incident.key}`}
            incident={incident}
            usesShifts={isEnabled('turnos')}
          />
        ))}
      </ul>
    </div>
  );
}

function UnpublishedWeeks({ weeks }: { weeks: UnpublishedWeek[] }) {
  if (weeks.length === 0) return null;
  return (
    <div className={cardCls}>
      <h4 className="font-semibold">Turnos sin publicar ({weeks.length})</h4>
      <p className="mb-1 text-sm text-[var(--on-surface-variant)]">
        Hasta que los publiques, ChefChek no puede saber si alguien ha olvidado fichar la entrada.
      </p>
      <ul className="divide-y divide-[var(--outline-variant)]">
        {weeks.map((week) => (
          <li key={`${week.locationId}:${week.weekStart}`} className="py-2">
            <p>
              <span className="font-medium">{week.isCurrentWeek ? 'Esta semana' : 'La semana que viene'}</span>{' '}
              <span className="text-sm text-[var(--on-surface-variant)]">
                desde el {formatDay(week.weekStart)} · {week.locationName}
              </span>
            </p>
            <p className="text-sm text-[var(--on-surface-variant)]">{describeUnpublishedWeek(week)}</p>
            <Link
              href={`/dashboard/turnos/planificador?${new URLSearchParams({ dia: week.weekStart, centro: week.locationId })}`}
              className={actionCls}
            >
              Abrir la semana para publicar
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Todo lo que gerencia tiene que mirar del personal, en una sola lista. */
export function CheckInIncidentsPanel() {
  const { allowed, data, isError, isFetching, refetch } = useTeamIncidents();
  if (!allowed) return null;

  const toApprove = data ? data.requests.length + data.reviewPunches.length : 0;
  const isEmpty = data && data.counts.total === 0 && data.current.length + data.toFix.length === 0;
  return (
    <section>
      <h3 className="mb-3 text-lg font-semibold">Incidencias</h3>
      <div className="space-y-3">
        {isError && (
          <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3`} role="alert">
            <p className="flex items-center gap-2 text-[var(--error)]">
              <CircleAlert aria-hidden className="h-5 w-5 shrink-0" />
              {data
                ? 'No se han podido actualizar. Estás viendo los últimos datos cargados.'
                : 'No se han podido cargar las incidencias.'}
            </p>
            <button type="button" onClick={() => refetch()} disabled={isFetching} className={secondaryBtnCls}>
              <RotateCw aria-hidden className="h-4 w-4" /> Reintentar
            </button>
          </div>
        )}
        {!data && !isError && <p className="text-[var(--on-surface-variant)]">Cargando…</p>}
        {isEmpty && !isError && (
          <p className={`${cardCls} flex items-center gap-2`}>
            <CircleCheck aria-hidden className="h-5 w-5 shrink-0 text-[var(--on-surface-variant)]" />
            Sin incidencias
          </p>
        )}
        {data && (
          <>
            <IncidentGroup title="Ahora" help="Está pasando en este momento." incidents={data.current} />
            <IncidentGroup
              title="Por corregir"
              help="Último mes. Al corregir la jornada, el turno o la ausencia, desaparece de la lista. Si no hay nada que corregir, dala por buena."
              incidents={data.toFix}
            />
            <UnpublishedWeeks weeks={data.unpublishedWeeks} />
            {toApprove > 0 && (
              <div className="space-y-3">
                <h4 className="font-semibold">Por aprobar ({toApprove})</h4>
                {data.requests.map((request) => (
                  <RequestCard key={request.id} adjustment={request} />
                ))}
                {data.reviewPunches.length > 0 && (
                  <div className={cardCls}>
                    <p className="text-sm text-[var(--on-surface-variant)]">
                      Fichajes guardados con su hora que hay que comprobar con la persona. Para cambiar la hora, usa
                      Registro de jornada → Equipo.
                    </p>
                    <ul className="divide-y divide-[var(--outline-variant)]">
                      {data.reviewPunches.map((punch) => (
                        <ReviewRow key={punch.id} punch={punch} />
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
