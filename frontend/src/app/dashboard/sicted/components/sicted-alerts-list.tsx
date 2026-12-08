'use client';

import { useRouter } from 'next/navigation';
import { AlertTriangle, ChevronRight } from 'lucide-react';
import { formatPeriodKey, type ChecklistRunSummary } from '@/lib/sicted-types';

interface SictedAlertsListProps {
  /** Hojas vencidas sin completar ni justificar. */
  overdue: ChecklistRunSummary[];
  /** Hojas de hoy con alguna tarea marcada «mal» o fuera de rango. */
  withIssues: ChecklistRunSummary[];
  /** Abre una hoja de hoy; sin él, va al detalle de la hoja. */
  onOpenToday?: (runId: string) => void;
}

/**
 * Lo que pide atención en SICTED: hojas vencidas y hojas de hoy con fallos.
 * Lo comparten la portada (encargado) y «Hojas de hoy» (resto del equipo).
 */
export function SictedAlertsList({ overdue, withIssues, onOpenToday }: SictedAlertsListProps) {
  const router = useRouter();
  const openDetail = (runId: string) => router.push(`/dashboard/sicted/registros/${runId}`);

  return (
    <>
      {withIssues.length > 0 && (
        <AlertSection title={`Hojas de hoy con tareas mal (${withIssues.length})`}>
          {withIssues.map((r) => (
            <AlertRow key={r.id} onClick={() => (onOpenToday ?? openDetail)(r.id)}>
              {r.template.name} · {r.issuesCount === 1 ? '1 tarea mal' : `${r.issuesCount} tareas mal`}
            </AlertRow>
          ))}
        </AlertSection>
      )}
      {overdue.length > 0 && (
        <AlertSection title={`Hojas vencidas sin completar (${overdue.length})`}>
          {overdue.map((r) => (
            <AlertRow key={r.id} onClick={() => openDetail(r.id)}>
              {r.template.name} · {formatPeriodKey(r.periodKey)}
            </AlertRow>
          ))}
        </AlertSection>
      )}
    </>
  );
}

function AlertSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h3 className="mb-2 flex items-center gap-1 text-sm font-semibold uppercase tracking-wide text-[var(--error)]">
        <AlertTriangle className="h-4 w-4" /> {title}
      </h3>
      <ul className="space-y-1 text-sm">{children}</ul>
    </section>
  );
}

function AlertRow({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg bg-[var(--error-container)] px-3 py-2 text-left text-[var(--on-error-container)]"
      >
        <span>{children}</span>
        <ChevronRight className="h-4 w-4 shrink-0" />
      </button>
    </li>
  );
}
