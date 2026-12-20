'use client';

import { plural } from '@/lib/utils';
import { Suspense, useRef, useState, type ChangeEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ClipboardCheck, Download, FileUp, Loader2, Plus, Search } from 'lucide-react';
import {
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useAuth } from '@/contexts/auth.context';
import { useConfirm } from '@/contexts/confirm.context';
import { useNotification } from '@/components/notification-system';
import {
  useArchiveSictedTemplate,
  useReorderSictedTemplates,
  useSeedSictedStarterTemplates,
  useSictedTemplates,
} from '@/hooks/use-sicted';
import { downloadPlanFile, parsePlanFile } from '@/lib/sicted-plan-file';
import type { ChecklistTemplate, ChecklistTemplateInput } from '@/lib/sicted-types';
import { SictedPlanImportDialog } from '../components/sicted-plan-import-dialog';
import { SictedPlanTemplateRow } from '../components/sicted-plan-template-row';
import { SictedTemplateEditor } from '../components/sicted-template-editor';

export const dynamic = 'force-dynamic';

const MANAGE_ROLES = ['ADMIN', 'OWNER', 'SUPERADMIN'];

/** Minúsculas y sin tildes, para buscar "limpieza aseos" en "Limpieza de Aseos". */
function fold(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/**
 * Editor de Plan: listado de plantillas + crear/editar/archivar. Solo ADMIN/OWNER (guard también en backend).
 * `?buscar=` prefiltra el listado (enlaces desde el catálogo SICTED, p. ej. 0413 → "aseos"); useSearchParams exige Suspense.
 */
export default function SictedPlanPage() {
  return (
    <Suspense>
      <SictedPlanContent />
    </Suspense>
  );
}

function SictedPlanContent() {
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const confirm = useConfirm();
  const notify = useNotification();
  const { data: templates, isLoading } = useSictedTemplates();
  const archive = useArchiveSictedTemplate();
  const seedStarter = useSeedSictedStarterTemplates();
  const reorder = useReorderSictedTemplates();
  const dndSensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const [editing, setEditing] = useState<ChecklistTemplate | 'new' | null>(null);
  const [importing, setImporting] = useState<ChecklistTemplateInput[] | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchParams = useSearchParams();
  const [query, setQuery] = useState(searchParams.get('buscar') ?? '');
  const [zone, setZone] = useState('');
  const zones = [...new Set((templates ?? []).map((t) => t.area))].sort((a, b) => a.localeCompare(b, 'es'));
  const words = fold(query).split(/\s+/).filter(Boolean);
  const visibleTemplates = (templates ?? []).filter((t) => {
    if (zone && t.area !== zone) return false;
    const haystack = fold(`${t.name} ${t.area}`);
    return words.every((w) => haystack.includes(w));
  });

  // Ignora ids de plantillas que ya no existen (p. ej. archivadas tras marcarlas).
  const selectedTemplates = (templates ?? []).filter((t) => selectedIds.has(t.id));
  // Con el buscador activo no se arrastra (lista salteada). Con zona sí: se mueve dentro del orden completo del Plan.
  const canReorder = words.length === 0;
  const allVisibleSelected = visibleTemplates.length > 0 && visibleTemplates.every((t) => selectedIds.has(t.id));

  const canManage = MANAGE_ROLES.includes(user?.role ?? '');

  if (authLoading || isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[var(--primary)]" />
      </div>
    );
  }

  if (!canManage) {
    return (
      <div className="px-margin-mobile md:px-margin-desktop max-w-container-max-width mx-auto pb-24 pt-8">
        <p className="text-[var(--on-surface-variant)]">Solo encargados pueden editar el Plan.</p>
      </div>
    );
  }

  if (editing) {
    return (
      <div className="px-margin-mobile md:px-margin-desktop max-w-container-max-width mx-auto pb-24 pt-8">
        <button
          type="button"
          onClick={() => setEditing(null)}
          className="mb-4 flex min-h-[40px] items-center gap-2 text-[var(--on-surface-variant)]"
        >
          <ArrowLeft className="h-4 w-4" />
          Volver al listado
        </button>
        <h1 className="font-headline-lg text-headline-lg text-primary mb-4">
          {editing === 'new' ? 'Nueva plantilla' : editing.name}
        </h1>
        <SictedTemplateEditor
          template={editing === 'new' ? null : editing}
          onSaved={() => setEditing(null)}
          onCancel={() => setEditing(null)}
        />
      </div>
    );
  }

  async function handleArchive(t: ChecklistTemplate) {
    const ok = await confirm({
      title: 'Archivar plantilla',
      description: `"${t.name}" dejará de generar hojas nuevas. Las hojas ya generadas se conservan.`,
      confirmText: 'Archivar',
      variant: 'destructive',
      onConfirm: async () => {
        await archive.mutateAsync(t.id);
        notify({ type: 'success', title: 'Archivada', message: t.name });
      },
    });
    if (!ok) return;
  }

  async function handleSeedStarter() {
    try {
      const created = await seedStarter.mutateAsync();
      notify({ type: 'success', title: 'Plantillas de ejemplo cargadas', message: `${plural(created.length, 'plantilla', 'plantillas')}.` });
    } catch (err) {
      notify({ type: 'error', title: 'Error', message: err instanceof Error ? err.message : 'Inténtalo de nuevo.' });
    }
  }

  function toggleSelected(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAllVisible() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const t of visibleTemplates) {
        if (allVisibleSelected) next.delete(t.id);
        else next.add(t.id);
      }
      return next;
    });
  }

  /** Guarda el orden nuevo del Plan al soltar; el backend asigna `sortOrder` = posición. */
  function handleDragEnd({ active, over }: DragEndEvent) {
    if (!templates || !over || active.id === over.id) return;
    const from = templates.findIndex((t) => t.id === active.id);
    const to = templates.findIndex((t) => t.id === over.id);
    if (from === -1 || to === -1) return;
    reorder.mutate(arrayMove(templates, from, to), {
      onError: (err) => notify({ type: 'error', title: 'No se pudo ordenar', message: err.message }),
    });
  }

  /** Exporta las plantillas marcadas; sin marcar ninguna, lo que se ve en el listado (con el buscador, solo lo filtrado). */
  function handleExport() {
    const toExport = selectedTemplates.length > 0 ? selectedTemplates : visibleTemplates;
    downloadPlanFile(toExport);
    notify({ type: 'success', title: 'Plan exportado', message: `${plural(toExport.length, 'plantilla', 'plantillas')}.` });
  }

  async function handleFileChosen(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // permite volver a elegir el mismo archivo
    if (!file) return;
    try {
      setImporting(parsePlanFile(await file.text()));
    } catch (err) {
      notify({ type: 'error', title: 'Archivo no válido', message: err instanceof Error ? err.message : '' });
    }
  }

  return (
    <div className="px-margin-mobile md:px-margin-desktop max-w-container-max-width mx-auto pb-24 pt-8">
      <SictedPlanImportDialog
        templates={importing}
        existingNames={(templates ?? []).map((t) => t.name)}
        onClose={() => setImporting(null)}
      />
      <input ref={fileInputRef} type="file" accept="application/json,.json" onChange={handleFileChosen} className="hidden" />
      <button
        type="button"
        onClick={() => router.push('/dashboard/sicted')}
        className="mb-4 flex min-h-[40px] items-center gap-2 text-[var(--on-surface-variant)]"
      >
        <ArrowLeft className="h-4 w-4" />
        Volver a SICTED
      </button>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-headline-lg text-headline-lg text-primary">El Plan</h1>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={visibleTemplates.length === 0}
            onClick={handleExport}
            className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--outline-variant)] px-4 text-sm font-medium disabled:opacity-40"
          >
            <Download className="h-4 w-4" />
            {selectedTemplates.length > 0 ? `Exportar ${selectedTemplates.length}` : 'Exportar todas'}
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--outline-variant)] px-4 text-sm font-medium"
          >
            <FileUp className="h-4 w-4" />
            Importar
          </button>
          <button
            type="button"
            disabled={seedStarter.isPending}
            onClick={handleSeedStarter}
            className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--outline-variant)] px-4 text-sm font-medium disabled:opacity-40"
          >
            <ClipboardCheck className="h-4 w-4" />
            Cargar plantillas de ejemplo
          </button>
          <button
            type="button"
            onClick={() => setEditing('new')}
            className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-sm font-medium text-primary-foreground"
          >
            <Plus className="h-4 w-4" />
            Nueva plantilla
          </button>
        </div>
      </div>

      {templates && templates.length > 0 && (
        <label className="mb-4 flex min-h-[48px] items-center gap-2 rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 focus-within:ring-2 focus-within:ring-ring">
          <Search className="h-4 w-4 shrink-0 text-[var(--on-surface-variant)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar plantilla por nombre o zona"
            className="min-h-[44px] flex-1 bg-transparent text-base outline-none"
          />
        </label>
      )}

      {zones.length > 1 && (
        <select
          value={zone}
          onChange={(e) => setZone(e.target.value)}
          aria-label="Filtrar por zona"
          className="mb-4 min-h-[48px] w-full rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] px-3 text-base"
        >
          <option value="">Todas las zonas ({templates?.length ?? 0})</option>
          {zones.map((z) => (
            <option key={z} value={z}>
              {z} ({(templates ?? []).filter((t) => t.area === z).length})
            </option>
          ))}
        </select>
      )}

      {!templates || templates.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--outline-variant)] p-10 text-center text-[var(--on-surface-variant)]">
          Sin plantillas todavía.
        </div>
      ) : visibleTemplates.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--outline-variant)] p-10 text-center text-[var(--on-surface-variant)]">
          <p className="mb-3">
            Ninguna plantilla coincide con {query ? `«${query}»` : 'el filtro'}
            {zone && ` en ${zone}`}.
          </p>
          <button
            type="button"
            onClick={() => setEditing('new')}
            className="mx-auto flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--primary)] px-4 text-sm font-medium text-primary-foreground"
          >
            <Plus className="h-4 w-4" />
            Crear una plantilla nueva
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex min-h-[44px] items-center justify-between gap-3 px-1 text-sm text-[var(--on-surface-variant)]">
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 pl-3">
              <input type="checkbox" className="h-5 w-5" checked={allVisibleSelected} onChange={toggleAllVisible} />
              {allVisibleSelected ? 'Quitar selección' : 'Seleccionar todas'}
            </label>
            {selectedTemplates.length > 0 && (
              <button type="button" onClick={() => setSelectedIds(new Set())} className="min-h-[44px] px-2 underline">
                {plural(selectedTemplates.length, 'marcada', 'marcadas')} · limpiar
              </button>
            )}
          </div>
          {!canReorder && (
            <p className="px-1 text-sm text-[var(--on-surface-variant)]">Borra la búsqueda para ordenar arrastrando.</p>
          )}
          <DndContext sensors={dndSensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={visibleTemplates.map((t) => t.id)} strategy={verticalListSortingStrategy}>
              {visibleTemplates.map((t) => (
                <SictedPlanTemplateRow
                  key={t.id}
                  template={t}
                  selected={selectedIds.has(t.id)}
                  canReorder={canReorder}
                  onToggleSelected={() => toggleSelected(t.id)}
                  onEdit={() => setEditing(t)}
                  onArchive={() => handleArchive(t)}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>
      )}
    </div>
  );
}
