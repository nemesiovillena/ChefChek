'use client';

import { useState } from 'react';
import { MonitorSmartphone } from 'lucide-react';
import { useAuth } from '@/contexts/auth.context';
import { useNotification } from '@/components/notification-system';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  cloneLayout,
  homeView,
  type DashboardLayout,
  type DashboardView,
  type SharedDeviceLayout,
} from '@/features/dashboard-layout/dashboard-widgets';
import {
  useResetDeviceLayout,
  useSaveDeviceLayout,
  useSharedDeviceLayouts,
} from '@/features/dashboard-layout/use-dashboard-layout';
import { dashboardPreviewUrl } from '@/features/dashboard-layout/use-dashboard-preview';

const MANAGER_ROLES = ['OWNER', 'ADMIN'];
const TITLE_MAX_LENGTH = 40;

type ListView = Exclude<DashboardView, 'cards'>;

const VIEW_OPTIONS: { view: ListView; label: string; hint: string }[] = [
  {
    view: 'kitchen-list',
    label: 'Lista del personal',
    hint: 'Tareas en grande con «Hecho», Sala de hoy y mañana, platos y caducidades.',
  },
  {
    view: 'manager-list',
    label: 'Lista de gerencia',
    hint: 'Avisos agrupados por tipo, Sala de la semana y, al lado, producción, platos y notas.',
  },
];

const VIEW_LABELS: Record<ListView, string> = {
  'kitchen-list': 'lista del personal',
  'manager-list': 'lista de gerencia',
};

/** Rol con el que se decide el inicio de una cuenta sin pantalla configurada. */
const accountOf = (device: SharedDeviceLayout) =>
  device.kind === 'admin' ? { role: 'ADMIN' } : { role: 'USER', isSharedAccount: device.kind === 'device' };

/** Pantalla de las antiguas de tarjetas: aún filtra por las piezas que tenía marcadas. */
const isLegacyCards = (layout: DashboardLayout | null) => Boolean(layout) && (layout?.view ?? 'cards') === 'cards';

/**
 * Pantalla de inicio de cada dispositivo compartido (Cocina, Sala…): título y
 * cards del dashboard. Solo oculta cards; lo que el dispositivo puede ver lo
 * siguen decidiendo sus permisos.
 */
export function DashboardDevicesConfigSection() {
  const { user } = useAuth();
  if (!MANAGER_ROLES.includes(user?.role ?? '')) return null;
  return <DashboardDevicesList />;
}

const GROUPS: { kind: SharedDeviceLayout['kind']; label: string }[] = [
  { kind: 'device', label: 'Dispositivos compartidos' },
  { kind: 'admin', label: 'Administración' },
  { kind: 'role', label: 'Cuentas personales' },
];

function AccountRow({ device, onEdit }: { device: SharedDeviceLayout; onEdit: () => void }) {
  return (
    <li className="flex min-h-[44px] items-center justify-between gap-3 px-3 py-2">
      <span className="min-w-0">
        <span className="block truncate text-[var(--on-surface)]">{device.name}</span>
        <span className="block truncate text-xs text-[var(--on-surface-variant)]">
          {!device.layout
            ? `Sin configurar · ${VIEW_LABELS[homeView(null, accountOf(device))]}`
            : `«${device.layout.title}» · ${VIEW_LABELS[homeView(device.layout, accountOf(device))]}${
                isLegacyCards(device.layout) ? ` con ${device.layout.widgets.length} piezas elegidas` : ''
              }`}
        </span>
      </span>
      <button
        type="button"
        onClick={onEdit}
        className="shrink-0 rounded-lg border border-[var(--outline-variant)] px-3 py-1.5 text-sm text-[var(--on-surface)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
      >
        Configurar
      </button>
    </li>
  );
}

function DashboardDevicesList() {
  const { data: devices, isLoading } = useSharedDeviceLayouts(true);
  const [editing, setEditing] = useState<SharedDeviceLayout | null>(null);

  return (
    <section className="rounded-2xl border border-[var(--outline-variant)] bg-[var(--surface-container-lowest)] p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold text-[var(--on-surface)]">
        <MonitorSmartphone className="h-5 w-5 text-[var(--primary)]" />
        Pantallas de inicio
      </h2>
      <p className="mt-1 text-sm text-[var(--on-surface-variant)]">
        Elige qué inicio ve cada dispositivo compartido, la administración y las cuentas personales
        con rol Usuario (una pantalla común para todas), y con qué título. Cada inicio se adapta al
        ancho de la pantalla.
      </p>

      {isLoading ? (
        <div className="py-6 text-sm text-[var(--on-surface-variant)]">Cargando…</div>
      ) : !devices || devices.length === 0 ? (
        <div className="py-6 text-sm text-[var(--on-surface-variant)]">
          No hay dispositivos compartidos ni cuentas de administración.
        </div>
      ) : (
        <>
          {GROUPS.map(({ kind, label }) => {
            const accounts = devices.filter((d) => d.kind === kind);
            return accounts.length === 0 ? null : (
              <div key={kind} className="mt-4">
                <p className="mb-1 text-xs uppercase tracking-wide text-[var(--on-surface-variant)]">{label}</p>
                <ul className="divide-y divide-[var(--outline-variant)] rounded-xl border border-[var(--outline-variant)]">
                  {accounts.map((device) => (
                    <AccountRow key={device.userId} device={device} onEdit={() => setEditing(device)} />
                  ))}
                </ul>
              </div>
            );
          })}
        </>
      )}

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-w-lg">
          {editing && (
            // key: cada dispositivo abre el editor con su propio estado.
            <DeviceLayoutEditor key={editing.userId} device={editing} onDone={() => setEditing(null)} />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

function DeviceLayoutEditor({ device, onDone }: { device: SharedDeviceLayout; onDone: () => void }) {
  const notify = useNotification();
  const save = useSaveDeviceLayout();
  const reset = useResetDeviceLayout();
  // Se parte del inicio que ve hoy: su lista o, si no tiene, la de su rol.
  const legacyCards = isLegacyCards(device.layout);
  const [draft, setDraft] = useState<DashboardLayout>(() => {
    const base = cloneLayout(device.layout ?? { title: device.name, widgets: [] });
    return { ...base, view: homeView(device.layout, accountOf(device)) };
  });
  const busy = save.isPending || reset.isPending;

  async function run(action: () => Promise<unknown>, done: string) {
    try {
      await action();
      notify({ type: 'success', title: done, message: device.name });
      onDone();
    } catch (e) {
      notify({
        type: 'error',
        title: 'No se pudo guardar',
        message: e instanceof Error ? e.message : 'Inténtalo de nuevo.',
      });
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Pantalla de «{device.name}»</DialogTitle>
        <DialogDescription>
          {device.kind === 'role'
            ? 'La ven todas las cuentas personales con rol Usuario. Cada persona ve solo las secciones para las que tiene permiso.'
            : 'El dispositivo ve solo las secciones para las que tiene permiso.'}
        </DialogDescription>
      </DialogHeader>

      <label className="block text-sm">
        <span className="text-[var(--on-surface-variant)]">Título del inicio</span>
        <input
          value={draft.title}
          maxLength={TITLE_MAX_LENGTH}
          onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
          className="mt-1 w-full rounded-lg border border-[var(--outline-variant)] bg-transparent px-3 py-2 text-base text-[var(--on-surface)]"
        />
      </label>

      <fieldset className="text-sm">
        <legend className="text-[var(--on-surface-variant)]">Tipo de pantalla</legend>
        <div className="mt-1 grid gap-2 sm:grid-cols-2">
          {VIEW_OPTIONS.map((option) => (
            <label
              key={option.view}
              className={`flex min-h-[44px] cursor-pointer gap-2 rounded-lg border px-3 py-2 ${
                draft.view === option.view
                  ? 'border-[var(--primary)]'
                  : 'border-[var(--outline-variant)]'
              }`}
            >
              <input
                type="radio"
                name="dashboard-view"
                value={option.view}
                checked={draft.view === option.view}
                onChange={() => setDraft((d) => ({ ...d, view: option.view }))}
                className="mt-1 accent-[var(--primary)]"
              />
              <span>
                <span className="block font-medium text-[var(--on-surface)]">{option.label}</span>
                <span className="block text-xs text-[var(--on-surface-variant)]">{option.hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {legacyCards && (
        <p className="rounded-lg bg-[var(--surface-container-high)] px-3 py-2 text-sm text-[var(--on-surface-variant)]">
          Esta pantalla se hizo con tarjetas. Hasta que la guardes enseña solo las {device.layout?.widgets.length} piezas
          que tenía marcadas; al guardarla enseñará todo lo que permiten sus permisos.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={busy || !device.layout}
          onClick={() => run(() => reset.mutateAsync(device.userId), 'Configuración quitada')}
          className="text-sm text-[var(--on-surface-variant)] hover:text-[var(--primary)] disabled:opacity-40"
        >
          Quitar la configuración
        </button>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            // Pestaña nueva: el editor sigue abierto con lo marcado.
            onClick={() =>
              window.open(dashboardPreviewUrl(device.userId, { ...draft, title: draft.title.trim() }), '_blank')
            }
            className="rounded-lg border border-[var(--outline-variant)] px-4 py-2 text-sm text-[var(--on-surface)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
          >
            Vista previa
          </button>
          <button
            type="button"
            onClick={onDone}
            className="rounded-lg border border-[var(--outline-variant)] px-4 py-2 text-sm text-[var(--on-surface)]"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy || !draft.title.trim()}
            onClick={() =>
              run(
                () => save.mutateAsync({ userId: device.userId, layout: { ...draft, title: draft.title.trim() } }),
                'Pantalla guardada',
              )
            }
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-40"
          >
            Guardar
          </button>
        </div>
      </div>
    </>
  );
}
