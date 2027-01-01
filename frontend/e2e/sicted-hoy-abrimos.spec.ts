import { test, expect, type Page } from "@playwright/test";

test.use({ timezoneId: "Europe/Madrid" });

/**
 * «Hoy abrimos» en las hojas de hoy de SICTED, con el backend simulado: un
 * día de cierre explica por qué no hay hojas y deja abrirlo. Desde la cuenta
 * compartida primero se elige quién abre; después sale quién abrió y se puede
 * deshacer.
 */
const SALA = {
  id: "u-sala",
  email: "sala@test.com",
  name: "Sala",
  role: "USER",
  tenantId: "t1",
  isSharedAccount: true,
};
const PERSONAL = { ...SALA, id: "u-ana", name: "Ana", isSharedAccount: false };

const PEOPLE = [
  { id: "p-antonio", name: "Antonio" },
  { id: "p-ximena", name: "Ximena" },
];

interface MockState {
  /** Quién abrió hoy; null = el día sigue de cierre. */
  openedBy: string | null;
  openRequests: { performedByUserId?: string }[];
}

const RUN = {
  id: "run1",
  templateId: "tpl1",
  periodKey: "2026-12-08",
  periodStart: "2026-12-08T12:00:00.000Z",
  status: "OPEN",
  entriesCount: 0,
  snapshot: {
    templateName: "Bar Limpieza Diario",
    version: 1,
    mode: "EXECUTION",
    requiresSupervisor: false,
    items: [{ id: "i1", label: "Barra limpia", isRequired: true }],
  },
  supervisedAt: null,
  closedAt: null,
  template: {
    id: "tpl1",
    name: "Bar Limpieza Diario",
    area: "Bar",
    mode: "EXECUTION",
    frequency: "DAILY",
  },
};

function todayStatus(state: MockState) {
  return {
    day: "2026-12-08",
    closed: state.openedBy === null,
    openedToday: state.openedBy
      ? { openedByName: state.openedBy, openedAt: "2026-12-08T11:04:00.000Z" }
      : null,
    canUndo: state.openedBy !== null,
  };
}

async function openTodaySheets(
  page: Page,
  user: typeof SALA,
  state: MockState,
) {
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const ok = (data: unknown) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data }),
      });

    if (path.endsWith("/auth/validate")) {
      return ok({ user, isValid: true });
    }
    // Sin catálogo de módulos el layout no redirige: no es lo que se prueba.
    if (path.includes("/modules") || path.includes("/section")) {
      return route.fulfill({ status: 503, body: "" });
    }
    if (path.endsWith("/checklists/today-status")) {
      return ok(todayStatus(state));
    }
    if (path.endsWith("/checklists/today-open")) {
      if (request.method() === "POST") {
        const body = request.postDataJSON() as { performedByUserId?: string };
        state.openRequests.push(body);
        state.openedBy =
          PEOPLE.find((p) => p.id === body.performedByUserId)?.name ??
          user.name;
      } else {
        state.openedBy = null;
      }
      return ok(todayStatus(state));
    }
    if (path.endsWith("/checklists/performers")) {
      return ok(PEOPLE);
    }
    if (path.endsWith("/checklists/runs/today")) {
      return ok(state.openedBy ? [RUN] : []);
    }
    return ok([]);
  });

  await page.addInitScript((u) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "sictedtest");
    localStorage.setItem("user", JSON.stringify(u));
    localStorage.setItem("tenant_id", u.tenantId);
  }, user);
  await page.goto("/dashboard/sicted/hoy");
}

const newState = (): MockState => ({ openedBy: null, openRequests: [] });

test("desde la cuenta compartida se elige quién abre y salen las hojas", async ({
  page,
}) => {
  const state = newState();
  await openTodaySheets(page, SALA, state);

  await expect(page.getByText("Hoy figura como día de cierre")).toBeVisible();
  await expect(page.getByText("No hay hojas pendientes")).toBeHidden();

  await page.getByRole("button", { name: "Hoy abrimos" }).click();
  await expect(page.getByText("¿Quién abre hoy?")).toBeVisible();
  await page.getByRole("button", { name: "Ximena", exact: true }).click();

  await expect(page.getByText("Abierto hoy por Ximena")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Bar Limpieza Diario/ }),
  ).toBeVisible();
  expect(state.openRequests).toEqual([{ performedByUserId: "p-ximena" }]);

  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(page.getByText("Hoy figura como día de cierre")).toBeVisible();
  await expect(page.getByText("Abierto hoy por")).toBeHidden();
});

test("con una cuenta personal abre directamente con su nombre", async ({
  page,
}) => {
  const state = newState();
  await openTodaySheets(page, PERSONAL, state);

  await page.getByRole("button", { name: "Hoy abrimos" }).click();
  await expect(page.getByText("Abierto hoy por Ana")).toBeVisible();
  await expect(page.getByText("¿Quién abre hoy?")).toBeHidden();
  expect(state.openRequests).toEqual([{}]);
});

test("pasada la medianoche la cabecera mantiene la fecha de la jornada", async ({
  page,
}) => {
  // 00:30 del 9 de diciembre en Madrid: la jornada sigue siendo la del 8.
  await page.clock.setFixedTime(new Date("2026-12-08T23:30:00.000Z"));
  await openTodaySheets(page, PERSONAL, { openedBy: "Ana", openRequests: [] });

  await expect(page.getByText(/martes, 8 de diciembre de 2026/i)).toBeVisible();
  await expect(page.getByText("08/12/2026")).toBeVisible();
});
