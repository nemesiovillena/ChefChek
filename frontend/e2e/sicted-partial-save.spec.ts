import { test, expect, type Page } from "@playwright/test";

/**
 * Hojas de hoy de SICTED con el backend simulado: guardar a medias deja un
 * aviso fijo con las tareas obligatorias que faltan, y la lista se actualiza
 * sola (pantalla abierta) y al volver a ella.
 */
const USER = {
  id: "u1",
  email: "sicted@test.com",
  name: "Ana Prueba",
  role: "ADMIN",
  tenantId: "t1",
};

const item = (id: string, label: string, isRequired = true) => ({
  id,
  label,
  isRequired,
  expectedRangeMin: null,
  expectedRangeMax: null,
});

const ITEMS = [
  item("i1", "Campana limpia"),
  item("i2", "Cámara verdura limpia"),
  item("i3", "Repaso opcional", false),
];

interface MockState {
  marked: string[];
  todayCalls: number;
  /** Hojas de la jornada: vacío simula la jornada anterior sin hojas. */
  hasRun: boolean;
}

function buildRun(state: MockState) {
  const done = ITEMS.filter((i) => i.isRequired).every((i) =>
    state.marked.includes(i.id),
  );
  return {
    id: "run1",
    templateId: "tpl1",
    periodKey: "2026-W49",
    periodStart: "2026-11-30T12:00:00.000Z",
    status: done ? "COMPLETED" : "OPEN",
    snapshot: {
      templateName: "Cocina Limpieza Semanal",
      version: 1,
      mode: "EXECUTION",
      requiresSupervisor: false,
      items: ITEMS,
    },
    supervisedAt: null,
    supervisedByUserId: null,
    supervisorName: null,
    supervisorNote: null,
    closedAt: done ? new Date().toISOString() : null,
    template: {
      id: "tpl1",
      name: "Cocina Limpieza Semanal",
      area: "Cocina",
      mode: "EXECUTION",
      frequency: "WEEKLY",
    },
  };
}

function buildDetail(state: MockState) {
  const entries = state.marked.map((itemId) => ({
    id: `e-${itemId}`,
    runId: "run1",
    itemId,
    outcome: "DONE",
    reason: null,
    observation: null,
    value: null,
    withinRange: null,
    correctiveAction: null,
    note: null,
    correctsEntryId: null,
    performedByUserId: USER.id,
    performedByName: USER.name,
    recordedAt: new Date().toISOString(),
  }));
  return {
    ...buildRun(state),
    entries,
    currentByItem: Object.fromEntries(entries.map((e) => [e.itemId, e])),
  };
}

async function openTodaySheets(page: Page, state: MockState) {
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
      return ok({ user: USER, isValid: true });
    }
    // Sin catálogo de módulos el layout no redirige: no es lo que se prueba.
    if (path.includes("/modules") || path.includes("/section")) {
      return route.fulfill({ status: 503, body: "" });
    }
    if (path.endsWith("/checklists/runs/today")) {
      state.todayCalls += 1;
      return ok(
        state.hasRun
          ? [{ ...buildRun(state), entriesCount: state.marked.length }]
          : [],
      );
    }
    if (path.endsWith("/runs/run1/entries") && request.method() === "POST") {
      const { entries } = request.postDataJSON() as {
        entries: { itemId: string }[];
      };
      state.marked.push(...entries.map((e) => e.itemId));
      return ok(buildDetail(state));
    }
    if (path.endsWith("/checklists/runs/run1")) {
      return ok(buildDetail(state));
    }
    return ok([]);
  });

  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "sictedtest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  await page.goto("/dashboard/sicted/hoy");
}

const newState = (overrides: Partial<MockState> = {}): MockState => ({
  marked: [],
  todayCalls: 0,
  hasRun: true,
  ...overrides,
});

const notice = (page: Page) =>
  page.getByRole("status").filter({ hasText: "guardada, pero" });

/** Pulsa «Hecho» en la primera tarea aún sin marcar de la hoja abierta. */
async function markFirstPendingAndSave(page: Page) {
  await page.getByRole("button", { name: "Hecho", exact: true }).first().click();
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
}

test("guardar a medias deja un aviso fijo con lo que falta, y completar la hoja lo quita", async ({
  page,
}) => {
  await page.clock.install();
  const state = newState();
  await openTodaySheets(page, state);

  await page.getByRole("button", { name: /Cocina Limpieza Semanal/ }).click();
  await markFirstPendingAndSave(page);

  await expect(notice(page)).toContainText("falta 1 tarea");
  await expect(notice(page).getByRole("listitem")).toHaveText([
    "Cámara verdura limpia",
  ]);
  await expect(page.getByText("Guardado, pero falta 1 tarea")).toBeVisible();

  // La notificación emergente se va a los 5 s; el aviso de la lista, no.
  await page.clock.runFor(6_000);
  await expect(page.getByText("Guardado, pero falta 1 tarea")).toBeHidden();
  await expect(notice(page)).toBeVisible();

  await notice(page).getByRole("button", { name: "Abrir la hoja" }).click();
  await markFirstPendingAndSave(page);
  await expect(page.getByText("Todo hecho por hoy")).toBeVisible();
  await expect(notice(page)).toBeHidden();
  expect(state.marked).toEqual(["i1", "i2"]);
});

test("el aviso se puede cerrar", async ({ page }) => {
  await openTodaySheets(page, newState());
  await page.getByRole("button", { name: /Cocina Limpieza Semanal/ }).click();
  await markFirstPendingAndSave(page);
  await notice(page).getByRole("button", { name: "Cerrar aviso" }).click();
  await expect(notice(page)).toBeHidden();
});

test("las hojas nuevas aparecen solas con la pantalla abierta", async ({
  page,
}) => {
  await page.clock.install();
  const state = newState({ hasRun: false });
  await openTodaySheets(page, state);
  await expect(page.getByText("No hay hojas pendientes.")).toBeVisible();

  state.hasRun = true;
  await page.clock.runFor(5 * 60 * 1000 + 1_000);
  await expect(
    page.getByRole("button", { name: /Cocina Limpieza Semanal/ }),
  ).toBeVisible();
});

test("la lista se actualiza al volver a la pantalla", async ({ page }) => {
  const state = newState({ hasRun: false });
  await openTodaySheets(page, state);
  await expect(page.getByText("No hay hojas pendientes.")).toBeVisible();

  state.hasRun = true;
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
  );
  await expect(
    page.getByRole("button", { name: /Cocina Limpieza Semanal/ }),
  ).toBeVisible();
});
