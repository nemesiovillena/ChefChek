'use client';

import { useTeamIncidents } from '@/hooks/use-team-incidents';

/** Número de incidencias del personal por resolver. Sin permiso, sin datos o a cero no se pinta. */
export function TeamIncidentsBadge({ className = '' }: { className?: string }) {
  const { allowed, data } = useTeamIncidents();
  const total = allowed ? (data?.counts.total ?? 0) : 0;
  if (total === 0) return null;
  return (
    <span
      className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-error-container px-1.5 text-[11px] font-semibold text-on-error-container ${className}`}
    >
      <span aria-hidden>{total > 99 ? '99+' : total}</span>
      <span className="sr-only">
        {total} {total === 1 ? 'incidencia' : 'incidencias'} del personal
      </span>
    </span>
  );
}
