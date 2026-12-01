'use client';

import Link from 'next/link';
import { ArrowRight, CircleAlert, CircleCheck, Users } from 'lucide-react';
import { useTeamIncidents } from '@/hooks/use-team-incidents';
import { summarizeIncidents } from '@/lib/check-in-incidents';

/** Card «Personal» del inicio: resumen de incidencias. Solo gerencia, desde su cuenta personal. */
export function PersonalDashboardCard() {
  const { allowed, data, isError } = useTeamIncidents();
  if (!allowed) return null;
  const pending = (data?.counts.total ?? 0) > 0;

  // Un error nunca puede parecer que todo está en orden.
  const text = data ? summarizeIncidents(data.counts) : isError ? 'No se han podido cargar' : 'Cargando…';
  return (
    <Link
      href="/dashboard/check-in"
      className="group tonal-layer-2 flex items-center justify-between gap-stack-md rounded-xl border border-border p-stack-lg transition-colors duration-200 hover:border-secondary hover:bg-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background md:p-stack-md"
    >
      <div className="flex min-w-0 items-center gap-stack-md">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-secondary-container/40 text-secondary">
          <Users aria-hidden className="h-[22px] w-[22px]" />
        </span>
        <div className="min-w-0">
          <h5 className="font-label-md text-label-md uppercase tracking-wide text-primary">Personal</h5>
          <p
            className={`flex items-center gap-1.5 font-label-sm text-label-sm ${
              pending || (isError && !data) ? 'text-error' : 'text-on-surface-variant'
            }`}
          >
            {pending || (isError && !data) ? (
              <CircleAlert aria-hidden className="h-4 w-4 shrink-0" />
            ) : (
              data && <CircleCheck aria-hidden className="h-4 w-4 shrink-0" />
            )}
            <span>{text}</span>
          </p>
          {data && isError && (
            <p className="font-label-sm text-label-sm text-on-surface-variant">Sin actualizar: no hay conexión</p>
          )}
        </div>
      </div>
      <ArrowRight
        aria-hidden
        className="h-6 w-6 shrink-0 text-on-surface-variant transition-colors group-hover:text-secondary"
      />
    </Link>
  );
}
