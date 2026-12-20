'use client';

import { plural } from '@/lib/utils';
import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/contexts/auth.context';
import { useConfirm } from '@/contexts/confirm.context';
import { useNotification } from '@/components/notification-system';
import { useAddSictedEntries, useSictedRun, useSictedTemplates, useSuperviseSictedRun } from '@/hooks/use-sicted';
import { missingRequiredItems, type ChecklistEntryInput, type ChecklistRunDetail } from '@/lib/sicted-types';
import { SictedChecklistItemRow, type ChecklistItemDraft } from './sicted-checklist-item-row';
import { SictedPerformerPicker, type SictedPerformer } from './sicted-performer-picker';

const SUPERVISOR_ROLES = ['ADMIN', 'OWNER', 'SUPERADMIN'];

interface SictedRunChecklistProps {
  runId: string;
  readOnly?: boolean;
  /** Pide confirmación antes de validar: útil donde «Validar» convive con «Guardar» y cabe un toque accidental. */
  confirmValidate?: boolean;
  /** Tras validar o justificar la hoja (queda sellada): el contenedor decide a dónde volver. */
  onSupervised?: () => void;
  /**
   * Tras guardar marcas con éxito, con la hoja ya actualizada: p. ej. «Hojas de hoy» vuelve a la
   * lista para seguir con otra hoja y avisa de las tareas que faltan en esta.
   */
  onSaved?: (run: ChecklistRunDetail) => void;
}

/** Checklist de una hoja: marcar por ítem (adaptado al modo), corregir, validar. Orquesta las filas de ítems. */
export function SictedRunChecklist({ runId, readOnly, confirmValidate, onSupervised, onSaved }: SictedRunChecklistProps) {
  const { user } = useAuth();
  const confirm = useConfirm();
  const notify = useNotification();
  const { data: run, isLoading } = useSictedRun(runId);
  const addEntries = useAddSictedEntries();
  const supervise = useSuperviseSictedRun();
  const { data: templates } = useSictedTemplates();

  // Cuenta personal (móvil): firma ella misma. Cuenta compartida (ordenador
  // de cocina): hay que elegir quién lo hace. El backend aplica la misma regla.
  const [pickedPerformer, setPickedPerformer] = useState<SictedPerformer | null>(null);
  const sharedAccount = !!user?.isSharedAccount;
  const performer: SictedPerformer | null = sharedAccount
    ? pickedPerformer
    : user
      ? { userId: user.id, name: user.name }
      : null;
  const [drafts, setDrafts] = useState<Record<string, ChecklistItemDraft>>({});
  const [correctingItemId, setCorrectingItemId] = useState<string | null>(null);
  // Motivo con el que el encargado justifica una hoja vencida; `null` = formulario cerrado.
  const [justification, setJustification] = useState<string | null>(null);
  // Se activa al pulsar Guardar con algo a medias: desde ahí cada ítem enseña su error
  const [showErrors, setShowErrors] = useState(false);

  if (isLoading || !run) {
    return (
      <div className="flex h-40 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--primary)]" />
      </div>
    );
  }

  const canSupervise = SUPERVISOR_ROLES.includes(user?.role ?? '');
  const doneCount = Object.keys(run.currentByItem).length;
  const totalCount = run.snapshot.items.length;
  // Una vez validada, el backend rechaza cualquier marca/corrección nueva
  // (ConflictException) — bloquear también en cliente para no ofrecer
  // controles que el servidor va a rechazar.
  const sealed = !!run.supervisedAt;
  // Revisión del encargado: en una hoja de solo lectura aún sin validar puede corregir lo que ya
  // está marcado (p. ej. un «Hecho» que no se hizo) antes de validarla. No marca ítems nuevos.
  const reviewing = !!readOnly && !sealed && canSupervise;
  const locked = sealed || (!!readOnly && !reviewing);
  // Validar no depende de `readOnly`: el encargado puede validar desde Registros hojas de días anteriores.
  const canValidate =
    !run.supervisedAt && run.snapshot.requiresSupervisor && run.status === 'COMPLETED' && canSupervise;
  // Una hoja vencida sin completar no se valida: el encargado la justifica con un motivo y queda sellada.
  const overdue = run.status === 'INCOMPLETE';
  const canJustify = !run.supervisedAt && overdue && canSupervise;
  // Las tareas («¿Se hizo?» e inspección) se abren sin marcar en todas las hojas: cada una la
  // marca quien la hace, con su autor y su fecha reales. Solo las mediciones de las hojas
  // diarias (periodo '2026-09-21') traen su valor habitual.
  const isDailySheet = /^\d{4}-\d{2}-\d{2}$/.test(run.periodKey);

  // Valor habitual de cada ítem de medición, leído de la plantilla viva (no del
  // snapshot): así un cambio en el Plan se aplica también a la hoja de hoy. Si
  // el Plan se editó y los ítems cambiaron de id, se empareja por etiqueta.
  const liveItems = templates?.find((t) => t.id === run.templateId)?.items ?? [];
  function defaultValueFor(itemId: string, label: string): number | null {
    const live = liveItems.find((i) => i.id === itemId) ?? liveItems.find((i) => i.label === label);
    return live?.defaultValue ?? null;
  }

  /**
   * Borrador efectivo: el que tocó el usuario o, en mediciones aún sin marcar de
   * una hoja diaria, el valor habitual. «Hecho» y «Bien» no se proponen: con
   * ellos ya marcados, una tarea sin hacer podía guardarse como hecha.
   */
  function draftFor(itemId: string): ChecklistItemDraft | undefined {
    if (drafts[itemId]) return drafts[itemId];
    if (!isDailySheet || locked || reviewing || run!.currentByItem[itemId]) return undefined;
    if (run!.snapshot.mode !== 'MEASUREMENT') return undefined;
    const item = run!.snapshot.items.find((i) => i.id === itemId);
    const value = item ? defaultValueFor(item.id, item.label) : null;
    return value === null ? undefined : { value: String(value), prefilled: true };
  }

  function buildEntry(itemId: string, draft: ChecklistItemDraft): ChecklistEntryInput | null {
    if (!performer) return null;
    const isCorrecting = correctingItemId === itemId;
    if (isCorrecting && !draft.note?.trim()) return null;

    const base: ChecklistEntryInput = {
      itemId,
      performedByName: performer.name,
      performedByUserId: performer.userId,
      note: draft.note?.trim() || undefined,
      correctsEntryId: isCorrecting ? run!.currentByItem[itemId]?.id : undefined,
    };

    if (run!.snapshot.mode === 'EXECUTION') {
      if (draft.outcome !== 'DONE' && draft.outcome !== 'NOT_DONE') return null;
      if (draft.outcome === 'NOT_DONE' && !draft.reason?.trim()) return null;
      return { ...base, outcome: draft.outcome, reason: draft.reason?.trim() || undefined };
    }
    if (run!.snapshot.mode === 'INSPECTION') {
      if (draft.outcome !== 'OK' && draft.outcome !== 'BAD') return null;
      if (draft.outcome === 'BAD' && !draft.observation?.trim()) return null;
      return { ...base, outcome: draft.outcome, observation: draft.observation?.trim() || undefined };
    }
    // MEASUREMENT
    const value = draft.value !== undefined && draft.value !== '' ? Number(draft.value) : undefined;
    if (value === undefined || Number.isNaN(value)) return null;
    const item = run!.snapshot.items.find((i) => i.id === itemId);
    const outOfRange =
      !!item &&
      ((item.expectedRangeMin !== null && value < item.expectedRangeMin) ||
        (item.expectedRangeMax !== null && value > item.expectedRangeMax));
    if (outOfRange && !draft.correctiveAction?.trim()) return null;
    return {
      ...base,
      value,
      keptDefaultValue: draft.prefilled === true,
      correctiveAction: draft.correctiveAction?.trim() || undefined,
    };
  }

  /**
   * Qué le falta a un ítem que el usuario empezó a marcar. Sin esto, buildEntry
   * lo descartaba en silencio y el aviso decía «Guardado».
   */
  function itemProblem(itemId: string): string | null {
    const draft = drafts[itemId];
    if (!draft) return null;
    if (correctingItemId === itemId && !draft.note?.trim()) return 'Escribe el motivo de la corrección.';
    const mode = run!.snapshot.mode;
    if (mode === 'EXECUTION') {
      if (draft.outcome === 'NOT_DONE' && !draft.reason?.trim()) return 'Escribe por qué no se hizo.';
      if (correctingItemId === itemId && draft.outcome !== 'DONE' && draft.outcome !== 'NOT_DONE')
        return 'Marca si se hizo o no.';
      return null;
    }
    if (mode === 'INSPECTION') {
      if (draft.outcome === 'BAD' && !draft.observation?.trim()) return 'Escribe qué está mal.';
      if (correctingItemId === itemId && draft.outcome !== 'OK' && draft.outcome !== 'BAD')
        return 'Marca si está bien o mal.';
      return null;
    }
    const raw = draft.value;
    if (raw === undefined || raw === '') {
      return correctingItemId === itemId || draft.correctiveAction?.trim() ? 'Escribe la medición.' : null;
    }
    const value = Number(raw);
    if (Number.isNaN(value)) return 'La medición debe ser un número.';
    const item = run!.snapshot.items.find((i) => i.id === itemId);
    const outOfRange =
      !!item &&
      ((item.expectedRangeMin !== null && value < item.expectedRangeMin) ||
        (item.expectedRangeMax !== null && value > item.expectedRangeMax));
    if (outOfRange && !draft.correctiveAction?.trim()) return 'Fuera de rango: escribe qué se hizo para corregirlo.';
    return null;
  }

  /** Lleva el foco al primer ítem con error (a su primer campo, si lo tiene). */
  function focusFirstProblem(itemId: string) {
    const box = document.getElementById(`sicted-item-${itemId}`);
    // Primero el campo de texto que falta; si no hay, el primer botón de la tarea
    const field = box?.querySelector<HTMLElement>('textarea, input') ?? box?.querySelector<HTMLElement>('button');
    (field ?? box)?.focus();
    box?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  async function handleSave() {
    const problems = run!.snapshot.items.filter((item) => itemProblem(item.id) !== null);
    if (!performer || problems.length > 0) {
      setShowErrors(true);
      if (problems.length > 0) focusFirstProblem(problems[0].id);
      else document.getElementById('sicted-performer')?.querySelector<HTMLElement>('button, select, input')?.focus();
      return;
    }
    const entries = run!.snapshot.items
      .map((item) => {
        const draft = draftFor(item.id);
        return draft ? buildEntry(item.id, draft) : null;
      })
      .filter((e): e is ChecklistEntryInput => e !== null);
    if (entries.length === 0) {
      notify({ type: 'error', title: 'Nada que guardar', message: 'Marca al menos un ítem completo.' });
      return;
    }
    try {
      const saved = await addEntries.mutateAsync({ runId, entries });
      setShowErrors(false);
      setDrafts({});
      setCorrectingItemId(null);
      const missing = missingRequiredItems(saved);
      if (missing.length > 0) {
        notify({
          type: 'warning',
          title: `Guardado, pero ${missing.length === 1 ? 'falta 1 tarea' : `faltan ${missing.length} tareas`}`,
          message: missing.map((item) => item.label).join(', '),
        });
      } else {
        notify({ type: 'success', title: 'Guardado', message: `${plural(entries.length, 'marca registrada', 'marcas registradas')}.` });
      }
      onSaved?.(saved);
    } catch (err) {
      notify({ type: 'error', title: 'Error al guardar', message: err instanceof Error ? err.message : 'Inténtalo de nuevo.' });
    }
  }

  async function handleValidate() {
    if (!performer) {
      notify({ type: 'error', title: 'Falta el "quién"', message: 'Elige tu nombre para validar.' });
      return;
    }
    // Validar sella la hoja: una corrección a medias se perdería sin poder rehacerla.
    if (correctingItemId) {
      notify({ type: 'error', title: 'Corrección sin guardar', message: 'Guarda o cancela la corrección antes de validar.' });
      return;
    }
    if (confirmValidate) {
      const ok = await confirm({
        title: 'Validar hoja',
        description: 'Al validar no podrá modificarse. ¿Confirmas que revisaste todos los ítems?',
        confirmText: 'Validar',
        variant: 'info',
      });
      if (!ok) return;
    }
    try {
      await supervise.mutateAsync({ runId, supervisorName: performer.name, supervisorUserId: performer.userId });
      notify({ type: 'success', title: 'Hoja validada', message: run!.snapshot.templateName });
      onSupervised?.();
    } catch (err) {
      notify({ type: 'error', title: 'Error al validar', message: err instanceof Error ? err.message : 'Inténtalo de nuevo.' });
    }
  }

  async function handleJustify() {
    const note = justification?.trim();
    if (!performer) {
      notify({ type: 'error', title: 'Falta el "quién"', message: 'Elige tu nombre para justificar.' });
      return;
    }
    if (!note) {
      notify({ type: 'error', title: 'Falta el motivo', message: 'Explica por qué no se completó la hoja.' });
      return;
    }
    try {
      await supervise.mutateAsync({
        runId,
        supervisorName: performer.name,
        supervisorUserId: performer.userId,
        supervisorNote: note,
      });
      setJustification(null);
      notify({ type: 'success', title: 'Hoja justificada', message: run!.snapshot.templateName });
      onSupervised?.();
    } catch (err) {
      notify({ type: 'error', title: 'Error al justificar', message: err instanceof Error ? err.message : 'Inténtalo de nuevo.' });
    }
  }

  const prefilledCount = run.snapshot.items.filter((item) => draftFor(item.id)?.prefilled).length;
  // Guardar se habilita en cuanto hay algo marcado, aunque falte el «quién» o
  // esté a medias: al pulsarlo dice qué falta en vez de quedarse gris sin más
  const pendingEntries = run.snapshot.items.some((item) => !!draftFor(item.id));
  const errorCount = showErrors ? run.snapshot.items.filter((item) => itemProblem(item.id)).length : 0;
  const performerMissing = showErrors && !performer;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--surface-container)] p-3">
        <div>
          <h3 className="font-semibold">{run.snapshot.templateName}</h3>
          <p className="text-sm text-[var(--on-surface-variant)]">
            {doneCount}/{totalCount} marcados
            {run.supervisedAt && (
              <span className="ml-2 inline-flex items-center gap-1 text-[var(--primary)]">
                <ShieldCheck className="h-3.5 w-3.5" /> {overdue ? 'Justificada' : 'Validada'} por {run.supervisorName}
              </span>
            )}
          </p>
        </div>
        {(!locked || canValidate || canJustify) && (
          <div id="sicted-performer" className="flex flex-col items-end gap-1">
            <SictedPerformerPicker value={performer} onChange={setPickedPerformer} fixed={!sharedAccount} />
            {performerMissing && (
              <p className="text-sm font-medium text-error">Elige tu nombre antes de guardar.</p>
            )}
          </div>
        )}
      </div>

      {overdue && (
        <div className="rounded-xl bg-[var(--error-container)] px-3 py-2 text-sm text-[var(--on-error-container)]">
          <p className="flex items-center gap-1 font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0" /> Hoja vencida sin completar
          </p>
          {run.supervisedAt && run.supervisorNote && <p className="mt-1">Motivo: {run.supervisorNote}</p>}
        </div>
      )}

      {reviewing && doneCount > 0 && (
        <p className="rounded-xl bg-[var(--surface-container)] px-3 py-2 text-sm text-[var(--on-surface-variant)]">
          Si algo no está como se marcó, pulsa «Corregir» en ese ítem, indica el motivo y guarda antes de validar. La marca
          original se conserva en el histórico.
        </p>
      )}

      {prefilledCount > 0 && (
        <p className="rounded-xl bg-[var(--surface-container)] px-3 py-2 text-sm text-[var(--on-surface-variant)]">
          Las mediciones vienen con su valor habitual: cambia solo las que marquen distinto y pulsa Guardar. En el registro queda anotado qué valores se guardaron sin cambiar.
        </p>
      )}

      {prefilledCount === 0 && !locked && !reviewing && doneCount < totalCount && (
        <p className="rounded-xl bg-[var(--surface-container)] px-3 py-2 text-sm text-[var(--on-surface-variant)]">
          Marca cada tarea cuando la hagas y pulsa Guardar; las demás quedan pendientes hasta que se hagan.
        </p>
      )}

      <div className="space-y-2">
        {run.snapshot.items.map((item) => {
          const problem = showErrors ? itemProblem(item.id) : null;
          return (
          <div
            key={item.id}
            id={`sicted-item-${item.id}`}
            tabIndex={-1}
            className={problem ? 'rounded-xl outline outline-2 outline-offset-2 outline-error' : undefined}
          >
          <SictedChecklistItemRow
            item={item}
            mode={run.snapshot.mode}
            currentEntry={run.currentByItem[item.id]}
            history={run.entries.filter((e) => e.itemId === item.id && e.id !== run.currentByItem[item.id]?.id)}
            draft={draftFor(item.id)}
            isCorrecting={correctingItemId === item.id}
            readOnly={locked || (reviewing && !run.currentByItem[item.id])}
            onDraftChange={(draft) => setDrafts((prev) => ({ ...prev, [item.id]: draft }))}
            onStartCorrect={() => {
              setCorrectingItemId(item.id);
              setDrafts((prev) => ({ ...prev, [item.id]: {} }));
            }}
            onCancelCorrect={() => {
              setCorrectingItemId(null);
              setDrafts((prev) => {
                const { [item.id]: _drop, ...rest } = prev;
                return rest;
              });
            }}
          />
          {problem && (
            <p className="mt-1 flex items-center gap-1 px-1 text-sm font-medium text-error">
              <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              {problem}
            </p>
          )}
          </div>
          );
        })}
      </div>

      {(errorCount > 0 || performerMissing) && (
        <p role="alert" className="rounded-xl bg-error/10 px-3 py-2 text-sm font-medium text-error">
          {performerMissing && errorCount === 0
            ? 'Falta elegir quién lo hace. No se ha guardado nada.'
            : `${errorCount === 1 ? 'Hay 1 tarea a medias' : `Hay ${errorCount} tareas a medias`}${
                performerMissing ? ' y falta elegir quién lo hace' : ''
              }. No se ha guardado nada.`}
        </p>
      )}

      {canJustify && justification !== null && (
        <div className="space-y-2 rounded-xl border border-[var(--outline-variant)] p-3">
          <label htmlFor="sicted-justification" className="text-sm font-medium">
            Motivo por el que no se completó
          </label>
          <textarea
            id="sicted-justification"
            value={justification}
            onChange={(e) => setJustification(e.target.value)}
            maxLength={1000}
            rows={3}
            autoFocus
            className="w-full rounded-lg border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 py-2 text-base"
          />
          <p className="text-sm text-[var(--on-surface-variant)]">Al justificar, la hoja queda cerrada y no podrá modificarse.</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!justification.trim() || supervise.isPending}
              onClick={handleJustify}
              className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 font-medium text-primary-foreground disabled:opacity-40"
            >
              {supervise.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              Guardar justificación
            </button>
            <button
              type="button"
              disabled={supervise.isPending}
              onClick={() => setJustification(null)}
              className="flex min-h-[48px] items-center justify-center rounded-xl border border-[var(--outline-variant)] px-4 font-medium"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {(!locked || canValidate || (canJustify && justification === null)) && (
        <div className="flex flex-wrap gap-2 pt-2">
          {!locked && (
            <button
              type="button"
              disabled={!pendingEntries || addEntries.isPending}
              onClick={handleSave}
              className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--primary)] px-4 font-medium text-primary-foreground disabled:opacity-40"
            >
              {addEntries.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Guardar
            </button>
          )}
          {canValidate && (
            <button
              type="button"
              disabled={supervise.isPending}
              onClick={handleValidate}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[var(--primary)] px-4 font-medium text-[var(--primary)] disabled:opacity-40"
            >
              {supervise.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              Validar
            </button>
          )}
          {canJustify && justification === null && (
            <button
              type="button"
              onClick={() => setJustification('')}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[var(--primary)] px-4 font-medium text-[var(--primary)]"
            >
              <ShieldCheck className="h-4 w-4" />
              Justificar
            </button>
          )}
        </div>
      )}
    </div>
  );
}
