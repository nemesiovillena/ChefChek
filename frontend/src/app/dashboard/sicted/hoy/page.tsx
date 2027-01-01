'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronRight, Circle, Loader2, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '@/contexts/auth.context';
import { useSictedMyAreas, useSictedRunsToday, useSictedStatus, useSictedTodayStatus } from '@/hooks/use-sicted';
import {
  CHECKLIST_FREQUENCIES,
  CHECKLIST_MODE_LABELS,
  canManageSicted,
  makeAreaFilter,
  formatPeriodKey,
  missingRequiredItems,
  type ChecklistFrequency,
  type ChecklistRunDetail,
  type ChecklistRunSummary,
} from '@/lib/sicted-types';
import { SictedRunChecklist } from '../components/sicted-run-checklist';
import { SictedClosedDayCard, SictedOpenedTodayStrip } from '../components/sicted-closed-day-card';
import { SictedAlertsList } from '../components/sicted-alerts-list';

export const dynamic = 'force-dynamic';

/** Título de cada bloque de pendientes según el periodo de la hoja. */
const PERIOD_SECTION_TITLES: Record<ChecklistFrequency, string> = {
  DAILY: 'Hojas de hoy',
  WEEKLY: 'Hojas de la semana',
  MONTHLY: 'Hojas del mes',
  QUARTERLY: 'Hojas del trimestre',
  ANNUAL: 'Hojas del año',
};

/**
 * "Hoy": hojas por hacer → checklist en la misma página (maestro-detalle, sin ruta extra).
 * Pendientes arriba por periodo (día, semana, mes…) y área: la semanal sale desde el lunes y sigue
 * hasta que se haga. Las terminadas bajan a "Hechas hoy" (siguen abribles para validar o consultar).
 * Si la ficha de puesto del usuario tiene áreas, por defecto solo se ven esas; "Ver todas" muestra el resto
 * (p. ej. para cubrir a un compañero).
 */
export default function SictedHoyPage() {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  // La portada SICTED es de gestión: el resto del equipo vuelve al dashboard.
  const canManage = canManageSicted(user?.role);
  const { data: runs, isLoading } = useSictedRunsToday();
  const { data: myAreas, isLoading: areasLoading } = useSictedMyAreas();
  const { data: todayStatus, isLoading: statusLoading } = useSictedTodayStatus();
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [showAllAreas, setShowAllAreas] = useState(false);
  const { overdue, withIssues } = useSictedStatus(true, { allAreas: showAllAreas });
  // Última hoja guardada a medias: el aviso sigue en la lista hasta cerrarlo o abrir otra hoja.
  const [partialRun, setPartialRun] = useState<ChecklistRunDetail | null>(null);

  const openRun = (runId: string) => {
    setPartialRun(null);
    setSelectedRunId(runId);
  };

  if (authLoading || isLoading || areasLoading || statusLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--primary)]" />
      </div>
    );
  }

  if (selectedRunId) {
    return (
      <div className="px-margin-mobile md:px-margin-desktop max-w-container-max-width mx-auto pb-24 pt-8">
        <button
          type="button"
          onClick={() => setSelectedRunId(null)}
          className="mb-4 flex min-h-[40px] items-center gap-2 text-[var(--on-surface-variant)]"
        >
          <ArrowLeft className="h-4 w-4" />
          Volver a las hojas de hoy
        </button>
        <SictedRunChecklist
          runId={selectedRunId}
          confirmValidate
          onSupervised={() => setSelectedRunId(null)}
          onSaved={(saved) => {
            setPartialRun(missingRequiredItems(saved).length > 0 ? saved : null);
            setSelectedRunId(null);
            window.scrollTo({ top: 0 });
          }}
        />
      </div>
    );
  }

  // Fecha de la jornada, que cambia a las 03:00: de madrugada las hojas siguen siendo las de la víspera.
  const workday = todayStatus ? new Date(`${todayStatus.day}T12:00:00`) : new Date();
  const hasOwnAreas = (myAreas ?? []).length > 0;
  const filterByArea = hasOwnAreas && !showAllAreas;
  const visibleRuns = (runs ?? []).filter(makeAreaFilter(showAllAreas ? [] : myAreas));
  const pending = visibleRuns.filter((run) => run.status === 'OPEN');
  const done = visibleRuns.filter((run) => run.status !== 'OPEN');
  const pendingSections = CHECKLIST_FREQUENCIES.map((frequency) => ({
    frequency,
    byArea: pending
      .filter((run) => run.template.frequency === frequency)
      .reduce<Record<string, ChecklistRunSummary[]>>((acc, run) => {
        (acc[run.template.area] ??= []).push(run);
        return acc;
      }, {}),
  })).filter((section) => Object.keys(section.byArea).length > 0);

  return (
    <div className="px-margin-mobile md:px-margin-desktop max-w-container-max-width mx-auto pb-24 pt-8">
      <button
        type="button"
        onClick={() => router.push(canManage ? '/dashboard/sicted' : '/dashboard')}
        className="mb-4 flex min-h-[40px] items-center gap-2 text-[var(--on-surface-variant)]"
      >
        <ArrowLeft className="h-4 w-4" />
        {canManage ? 'Volver a SICTED' : 'Volver al inicio'}
      </button>
      <h1 className="font-headline-lg text-headline-lg text-primary mb-1">Hojas</h1>
      <p className="mb-1 text-sm font-medium first-letter:uppercase text-[var(--on-surface)]">
        {workday.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
      </p>

      {hasOwnAreas && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-[var(--on-surface-variant)]">
          <span>{showAllAreas ? 'Todas las áreas' : `Tus áreas: ${(myAreas ?? []).join(', ')}`}</span>
          <button
            type="button"
            onClick={() => setShowAllAreas((v) => !v)}
            className="min-h-[36px] rounded-lg border border-[var(--outline-variant)] px-3 font-medium text-[var(--primary)]"
          >
            {showAllAreas ? 'Ver solo las mías' : 'Ver todas'}
          </button>
        </div>
      )}

      {/* Si otro equipo ya la completó, la lista actualizada la da por hecha y el aviso sobra. */}
      {partialRun && pending.some((run) => run.id === partialRun.id) && (
        <PartialSaveNotice
          run={partialRun}
          onComplete={() => openRun(partialRun.id)}
          onDismiss={() => setPartialRun(null)}
        />
      )}

      {todayStatus && <SictedOpenedTodayStrip status={todayStatus} />}

      <div className="mt-4">
        <SictedAlertsList overdue={overdue} withIssues={withIssues} onOpenToday={openRun} />
      </div>

      {todayStatus?.closed ? (
        <SictedClosedDayCard />
      ) : visibleRuns.length === 0 ? (
        <div className="mt-5 rounded-xl border border-dashed border-[var(--outline-variant)] p-10 text-center text-[var(--on-surface-variant)]">
          {filterByArea ? 'No hay hojas pendientes en tus áreas.' : 'No hay hojas pendientes.'}
        </div>
      ) : (
        <>
          <p className="mb-6 text-sm text-[var(--on-surface-variant)]">
            {pending.length > 0 ? `Te quedan ${pending.length} de ${visibleRuns.length}` : `Hechas las ${visibleRuns.length}`}
          </p>

          {pending.length === 0 && (
            <div className="mb-6 flex items-center gap-3 rounded-xl border border-[var(--primary)] bg-[var(--surface-container)] px-4 py-4 font-medium text-[var(--primary)]">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              Todo hecho por hoy
            </div>
          )}

          {pendingSections.map(({ frequency, byArea }) => (
            <section key={frequency} className="mb-8">
              <h2 className="mb-3 text-lg font-semibold text-[var(--on-surface)]">{PERIOD_SECTION_TITLES[frequency]}</h2>
              {Object.entries(byArea).map(([area, areaRuns]) => (
                <div key={area} className="mb-5">
                  <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-[var(--on-surface-variant)]">
                    {area}
                  </h3>
                  <div className="space-y-2">
                    {areaRuns.map((run) => (
                      <RunCard key={run.id} run={run} onOpen={() => openRun(run.id)} />
                    ))}
                  </div>
                </div>
              ))}
            </section>
          ))}

          {done.length > 0 && (
            <section className="mb-6">
              <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-[var(--on-surface-variant)]">
                Hechas hoy ({done.length})
              </h2>
              <div className="space-y-2">
                {done.map((run) => (
                  <RunCard key={run.id} run={run} onOpen={() => openRun(run.id)} />
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

/** Aviso fijo tras guardar a medias: la notificación emergente dura 5 s y puede pasar desapercibida. */
function PartialSaveNotice({
  run,
  onComplete,
  onDismiss,
}: {
  run: ChecklistRunDetail;
  onComplete: () => void;
  onDismiss: () => void;
}) {
  const missing = missingRequiredItems(run);
  return (
    <div
      role="status"
      className="mb-6 mt-4 rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container)] p-4 text-[var(--on-surface)]"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            {run.snapshot.templateName}: guardada, pero{' '}
            {missing.length === 1 ? 'falta 1 tarea' : `faltan ${missing.length} tareas`}
          </p>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {missing.map((item) => (
              <li key={item.id}>{item.label}</li>
            ))}
          </ul>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Cerrar aviso"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg"
        >
          <X aria-hidden className="h-5 w-5" />
        </button>
      </div>
      <button
        type="button"
        onClick={onComplete}
        className="mt-3 min-h-[44px] rounded-lg border border-[var(--primary)] px-4 font-medium text-[var(--primary)]"
      >
        Abrir la hoja
      </button>
    </div>
  );
}

/** Tarjeta de una hoja: las terminadas salen apagadas con la etiqueta "Hecha" (y "Validada" si ya la revisó el encargado). */
function RunCard({ run, onOpen }: { run: ChecklistRunSummary; onOpen: () => void }) {
  const complete = run.status !== 'OPEN';
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`flex min-h-[56px] w-full items-center gap-3 rounded-xl border border-[var(--outline-variant)] px-4 py-3 text-left hover:bg-[var(--surface-container)] ${
        complete ? 'bg-[var(--surface-container)] opacity-75' : 'bg-[var(--surface-container-lowest)]'
      }`}
    >
      {complete ? (
        <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--primary)]" />
      ) : (
        <Circle className="h-5 w-5 shrink-0 text-[var(--on-surface-variant)]" />
      )}
      <div className="flex-1">
        <p className="font-medium">
          {run.template.name}
          {complete && (
            <span className="ml-2 rounded-full bg-[var(--primary)] px-2 py-0.5 text-xs font-semibold text-primary-foreground">
              Hecha
            </span>
          )}
        </p>
        <p className="text-sm text-[var(--on-surface-variant)]">
          {complete && `${run.template.area} · `}
          {formatPeriodKey(run.periodKey)} · {CHECKLIST_MODE_LABELS[run.template.mode]} · {run.entriesCount}/{run.snapshot.items.length}
          {run.supervisedAt && (
            <span className="ml-2 inline-flex items-center gap-1 text-[var(--primary)]">
              <ShieldCheck className="h-3 w-3" /> Validada
            </span>
          )}
        </p>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-[var(--on-surface-variant)]" />
    </button>
  );
}
