'use client';

import { Link2, Loader2, Plus } from 'lucide-react';
import { useNotification } from '@/components/notification-system';
import {
  useCheckInSettings,
  useEmployees,
  useImportEmployees,
  useUpdateEmployee,
  useWorkCenters,
} from '@/hooks/use-check-in';
import { CheckInEmployeeForm } from '@/app/dashboard/check-in/components/check-in-employee-form';
import { errorMessage, primaryBtnCls, secondaryBtnCls } from '@/app/dashboard/check-in/components/check-in-form-styles';

/**
 * Datos laborales de una persona del equipo: su ficha de Fichar, editada sin
 * salir de Equipo. Las cuentas anteriores a Fichar pueden no tener ficha
 * todavía; se crea aquí con un clic.
 */
export function UserLaborDataTab({ userId }: { userId: string }) {
  const notify = useNotification();
  const { data: employees, isLoading } = useEmployees(true);
  const { data: centers } = useWorkCenters();
  const { data: settingsData } = useCheckInSettings();
  const importEmployees = useImportEmployees();
  const linkEmployee = useUpdateEmployee();

  if (isLoading || !employees || !centers || !settingsData) {
    return <p className="text-sm text-text-muted">Cargando…</p>;
  }

  const employee = employees.find((e) => e.userId === userId) ?? null;
  if (!employee) {
    // Una ficha sin cuenta puede ser la de esta persona (p. ej. se desvinculó al
    // marcar la cuenta como compartida). Crear otra la duplicaría en el kiosco.
    const unlinked = employees
      .filter((e) => !e.userId)
      .sort((a, b) => Number(b.isActive) - Number(a.isActive));
    const busy = importEmployees.isPending || linkEmployee.isPending;

    const run = async (action: () => Promise<unknown>) => {
      try {
        await action();
      } catch (err) {
        notify({ type: 'error', title: 'Error', message: errorMessage(err) });
      }
    };

    return (
      <div className="space-y-3">
        <p className="text-sm text-text-soft">
          Esta persona todavía no tiene ficha para fichar.
        </p>
        {unlinked.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm text-text-soft">
              Si ya tiene una ficha sin cuenta, vincúlala para no duplicarla en el kiosco:
            </p>
            <ul className="space-y-2">
              {unlinked.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm text-text-default">
                    {[e.firstName, e.lastName].filter(Boolean).join(' ')}
                    {e.jobTitle ? ` · ${e.jobTitle}` : ''}
                    {e.isActive ? '' : ' · inactiva'}
                  </span>
                  <button
                    type="button"
                    onClick={() => run(() => linkEmployee.mutateAsync({ id: e.id, data: { userId } }))}
                    disabled={busy}
                    className={secondaryBtnCls}
                  >
                    <Link2 className="h-4 w-4" strokeWidth={1.5} />
                    Vincular esta ficha
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <button
          type="button"
          onClick={() => run(() => importEmployees.mutateAsync([userId]))}
          disabled={busy}
          className={primaryBtnCls}
        >
          {importEmployees.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.5} />
          ) : (
            <Plus className="h-4 w-4" strokeWidth={1.5} />
          )}
          {unlinked.length > 0 ? 'Crear ficha nueva' : 'Crear ficha de Fichar'}
        </button>
      </div>
    );
  }

  return (
    <CheckInEmployeeForm
      key={employee.id}
      employee={employee}
      centers={centers}
      pinLength={settingsData.settings.pinLength}
      onDone={() => undefined}
      embedded
    />
  );
}
