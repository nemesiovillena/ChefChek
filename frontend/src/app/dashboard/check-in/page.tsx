"use client";

import Link from "next/link";
import { redirect } from "next/navigation";
import {
  CalendarDays,
  FileText,
  Settings2,
  Smartphone,
  Tablet,
  Users,
} from "lucide-react";
import { useAuth } from "@/contexts/auth.context";
import { CheckInIncidentsPanel } from "./components/check-in-incidents-panel";
import { CheckInPersonalCard } from "./components/check-in-personal-card";
import { CheckInPresencePanel } from "./components/check-in-presence-panel";
import { CheckInReadinessBanner } from "./components/check-in-readiness-banner";
import { CheckInOwnUnclosedDays } from "./components/check-in-unclosed-days-panel";
import { useOwnCheckIn } from "@/hooks/use-check-in";
import {
  canManageCheckIn,
  secondaryBtnCls,
} from "./components/check-in-form-styles";

export const dynamic = "force-dynamic";

const fichajeCardCls =
  "flex min-h-[44px] items-start gap-3 rounded-xl border border-[var(--outline-variant)] bg-[var(--surface-container)] p-4 transition-colors hover:border-[var(--primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]";

/** Fichar desde la cuenta personal y, para gerencia, quién está trabajando ahora. */
export default function CheckInPage() {
  const { user, isLoading: authLoading } = useAuth();
  const { data: own } = useOwnCheckIn(user?.id);
  if (authLoading) return null;
  // Una cuenta compartida solo ficha en modo kiosco: se abre directamente.
  if (user?.isSharedAccount === true) redirect("/fichar");
  const canManage = canManageCheckIn(user);

  return (
    <div className="px-margin-mobile md:px-margin-desktop mx-auto max-w-container-max-width space-y-6 pb-28 pt-8">
      <h1 className="font-headline-lg text-headline-lg text-primary">Fichar</h1>

      {canManage && <CheckInReadinessBanner />}

      {canManage && <CheckInIncidentsPanel />}

      <CheckInOwnUnclosedDays enabled={!!own?.employee} />

      <CheckInPersonalCard />

      {/* Dos formas de fichar fuera de esta página, cada una con su explicación. */}
      <section aria-labelledby="otras-formas" className="space-y-3">
        <h2 id="otras-formas" className="text-lg font-semibold">Otras formas de fichar</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Link href="/fichar" className={fichajeCardCls}>
            <Smartphone className="h-5 w-5 shrink-0 text-[var(--primary)]" strokeWidth={1.5} aria-hidden />
            <span>
              <span className="block font-semibold text-[var(--on-surface)]">Fichar desde este móvil</span>
              <span className="mt-1 block text-sm text-[var(--on-surface-variant)]">
                Pantalla solo para fichar. Instálala en el móvil y funciona también sin conexión.
              </span>
            </span>
          </Link>
          {canManage && (
            <Link href="/fichar?modo=kiosco" className={fichajeCardCls}>
              <Tablet className="h-5 w-5 shrink-0 text-[var(--primary)]" strokeWidth={1.5} aria-hidden />
              <span>
                <span className="block font-semibold text-[var(--on-surface)]">Tablet de fichaje para todo el equipo</span>
                <span className="mt-1 block text-sm text-[var(--on-surface-variant)]">
                  Ábrela en una tablet fija a la entrada: cada persona ficha con su PIN.
                </span>
              </span>
            </Link>
          )}
        </div>
      </section>

      <section aria-labelledby="registros" className="space-y-3">
        <h2 id="registros" className="text-lg font-semibold">{canManage ? "Registros y gestión" : "Registros"}</h2>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/check-in/jornadas" className={secondaryBtnCls}>
            <CalendarDays className="h-4 w-4" strokeWidth={1.5} aria-hidden /> Registro de jornada
          </Link>
          {canManage && (
            <>
              <Link href="/dashboard/check-in/informes" className={secondaryBtnCls}>
                <FileText className="h-4 w-4" strokeWidth={1.5} aria-hidden /> Informes
              </Link>
              <Link href="/dashboard/users" className={secondaryBtnCls}>
                <Users className="h-4 w-4" strokeWidth={1.5} aria-hidden /> Empleados
              </Link>
              <Link href="/dashboard/check-in/configuracion" className={secondaryBtnCls}>
                <Settings2 className="h-4 w-4" strokeWidth={1.5} aria-hidden /> Ajustes de fichaje
              </Link>
            </>
          )}
        </div>
      </section>

      {canManage && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Ahora mismo</h2>
          <CheckInPresencePanel />
        </section>
      )}
    </div>
  );
}
