import { test, expect, type Page } from "@playwright/test";

/**
 * Hoja diaria de SICTED con el backend simulado. «¿Se hizo?» e inspección se
 * abren sin marcar: cada tarea la marca quien la hace, como en las semanales.
 * La medición sigue proponiendo su valor habitual.
 */
const USER = {
  id: "u1",
  email: "sicted@test.com",
  name: "Ana Prueba",
  role: "ADMIN",
  tenantId: "t1",
};

type Mode = "EXECUTION" | "INSPECTION" | "MEASUREMENT";

const NAMES: Record<Mode, string> = {
  EXECUTION: "Bar Limpieza Diaria",
  INSPECTION: "Bar Revisión Diaria",
  MEASUREMENT: "Bar Temperaturas",
};

function buildRun(mode: Mode) {
  const items = [
    {
      id: "i1",
      label: "Primera tarea",
      isRequired: true,
      expectedRangeMin: mode === "MEASUREMENT" ? 0 : null,
      expectedRangeMax: mode === "MEASUREMENT" ? 5 : null,
    },
    {
      id: "i2",
      label: "Segunda tarea",
      isRequired: true,
      expectedRangeMin: mode === "MEASUREMENT" ? 0 : null,
      expectedRangeMax: mode === "MEASUREMENT" ? 5 : null,
    },
  ];
  return {
    id: "run1",
    templateId: "tpl1",
    // Periodo de un día: así se reconoce una hoja diaria.
    periodKey: "2026-12-02",
    periodStart: "2026-12-02T00:00:00.000Z",
    status: "OPEN",
    snapshot: {
      templateName: NAMES[mode],
      version: 1,
      mode,
      requiresSupervisor: false,
      items,
    },
    supervisedAt: null,
    supervisedByUserId: null,
    supervisorName: null,
    supervisorNote: null,
    closedAt: null,
    template: {
      id: "tpl1",
      name: NAMES[mode],
      area: "Bar",
      mode,
      frequency: "DAILY",
      // Valor habitual de la medición, leído de la plantilla viva.
      items: items.map((i) => ({ ...i, defaultValue: 3 })),
    },
  };
}

async function openDailySheet(page: Page, mode: Mode, sent: unknown[] = []) {
  const run = buildRun(mode);
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    const path = new URL(route.request().url()).pathname;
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
      return ok([{ ...run, entriesCount: 0 }]);
    }
    if (path.endsWith("/runs/run1/entries") && request.method() === "POST") {
      const { entries } = request.postDataJSON() as { entries: unknown[] };
      sent.push(...entries);
      return ok({ ...run, entries: [], currentByItem: {} });
    }
    if (path.endsWith("/checklists/runs/run1")) {
      return ok({ ...run, entries: [], currentByItem: {} });
    }
    if (path.endsWith("/checklists/templates")) {
      return ok([run.template]);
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
  await page.getByRole("button", { name: new RegExp(NAMES[mode]) }).click();
}

const saveButton = (page: Page) =>
  page.getByRole("button", { name: "Guardar", exact: true });

for (const [mode, label] of [
  ["EXECUTION", "Hecho"],
  ["INSPECTION", "Bien"],
] as const) {
  test(`hoja diaria (${label}): se abre sin marcar y se marca tarea a tarea`, async ({
    page,
  }) => {
    await openDailySheet(page, mode);

    const options = page.getByRole("button", { name: label, exact: true });
    await expect(options).toHaveCount(2);
    for (const option of await options.all()) {
      await expect(option).toHaveAttribute("aria-pressed", "false");
    }
    await expect(page.getByText(/Todo viene marcado/)).toBeHidden();
    await expect(page.getByText(/Marca cada tarea cuando la hagas/)).toBeVisible();
    await expect(saveButton(page)).toBeDisabled();

    await options.first().click();
    await expect(options.first()).toHaveAttribute("aria-pressed", "true");
    await expect(options.nth(1)).toHaveAttribute("aria-pressed", "false");
    await expect(saveButton(page)).toBeEnabled();
  });
}

test("hoja diaria de medición: sigue proponiendo el valor habitual", async ({
  page,
}) => {
  await openDailySheet(page, "MEASUREMENT");

  const values = page.getByPlaceholder("Valor");
  await expect(values).toHaveCount(2);
  for (const value of await values.all()) {
    await expect(value).toHaveValue("3");
  }
  await expect(page.getByText(/valor habitual/).first()).toBeVisible();
  await expect(saveButton(page)).toBeEnabled();
});

test("una tarea a medias no se descarta en silencio: dice qué falta y no guarda", async ({
  page,
}) => {
  let posts = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/checklists/runs/")) posts += 1;
  });
  await openDailySheet(page, "EXECUTION");

  await page.getByRole("button", { name: "No realizado", exact: true }).first().click();
  await saveButton(page).click();

  await expect(page.getByText("Escribe por qué no se hizo.")).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "No se ha guardado nada" })).toBeVisible();
  await expect(page.getByPlaceholder("Motivo (obligatorio)…").first()).toBeFocused();
  expect(posts).toBe(0);
});

test("hoja diaria de medición: el registro dice qué valores se guardaron sin cambiar", async ({
  page,
}) => {
  const sent: unknown[] = [];
  await openDailySheet(page, "MEASUREMENT", sent);

  await page.getByPlaceholder("Valor").nth(1).fill("4");
  await saveButton(page).click();

  await expect.poll(() => sent.length).toBe(2);
  expect(sent).toEqual([
    expect.objectContaining({ itemId: "i1", value: 3, keptDefaultValue: true }),
    expect.objectContaining({ itemId: "i2", value: 4, keptDefaultValue: false }),
  ]);
});
