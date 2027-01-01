import { test, expect, type Page } from "@playwright/test";

/** Registro de jornada con el backend simulado: horas de más y de menos por semanas. */
const ADMIN = { id: "a1", email: "admin@test.com", name: "Gerencia", role: "ADMIN", tenantId: "t1", isSharedAccount: false };

const TOTALS = {
  workedMinutes: 10910,
  breakMinutes: 0,
  expectedMinutes: 10260,
  overtimeMinutes: 650,
  daysWorked: 22,
  incidenceCount: 0,
  absenceDays: 0,
};
const week = (from: string, to: string, workedMinutes: number, expectedMinutes = 2400) => ({
  from,
  to,
  workedMinutes,
  expectedMinutes,
  balanceMinutes: workedMinutes - expectedMinutes,
});
const MONTH = {
  year: 2026,
  month: 12,
  employee: { id: "e1", name: "Ana Prueba", weeklyHours: 40 },
  timezone: "Europe/Madrid",
  days: [],
  absences: [],
  weeks: [
    week("2026-12-01", "2026-12-06", 2466),
    week("2026-12-07", "2026-12-13", 2971),
    week("2026-12-14", "2026-12-20", 2349),
    week("2026-12-21", "2026-12-27", 2372),
    week("2026-12-28", "2026-12-31", 752, 660),
  ],
  totals: TOTALS,
  pendingAdjustments: 0,
  approved: null,
  acknowledgedAt: null,
  changedSinceApproval: false,
};
const ROW = {
  employeeId: "e1",
  employeeName: "Ana Prueba",
  isActive: true,
  totals: TOTALS,
  pendingAdjustments: 0,
  approved: null,
  acknowledgedAt: null,
  changedSinceApproval: false,
};

async function openWorkdays(page: Page, query: string) {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
    if (path.endsWith("/auth/validate")) return ok({ user: ADMIN, isValid: true });
    // Sin catálogo de módulos el layout no redirige: no es lo que se prueba.
    if (path.includes("/modules") || path.includes("/section")) return route.fulfill({ status: 503, body: "" });
    if (path.endsWith("/me/timesheet") || path.endsWith("/timesheets/employee")) return ok(MONTH);
    if (path.endsWith("/check-in/timesheets")) return ok([ROW]);
    return ok([]);
  });
  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "jornadatest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, ADMIN);
  await page.goto(`/dashboard/check-in/jornadas?mes=2026-12&${query}`);
}

for (const viewport of [
  { width: 1280, height: 900 },
  { width: 375, height: 812 },
]) {
  test(`el mes enseña el saldo de cada semana y su suma (${viewport.width}px)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openWorkdays(page, "tab=equipo&empleado=e1");

    await expect(page.getByText("10 h 50 min de más")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Por semanas" })).toBeVisible();
    for (const balance of ["1 h 06 min de más", "9 h 31 min de más", "51 min de menos", "28 min de menos", "1 h 32 min de más"]) {
      await expect(page.getByText(balance, { exact: true })).toBeVisible();
    }
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test("las hojas de horas enseñan el saldo del mes de cada persona", async ({ page }) => {
  await openWorkdays(page, "tab=hojas");
  await expect(page.getByText(/181 h 50 min en 22 días · 10 h 50 min de más/)).toBeVisible();
});
