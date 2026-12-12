import { test, expect, type Page } from "@playwright/test";

/** Configuración con el backend simulado: porcentaje del aviso de precio. */
const USER = {
  id: "u1",
  email: "ajustes@test.com",
  name: "Ana Prueba",
  role: "ADMIN",
  tenantId: "t1",
};

async function openSettings(page: Page) {
  const saved: unknown[] = [];
  let percentage = 10;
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
    if (path.endsWith("/costing-config")) {
      if (request.method() === "PATCH") {
        const body = request.postDataJSON();
        saved.push(body);
        percentage = body.priceChangeAlertPercentage;
      }
      return ok({
        targetCostPercentage: 30,
        theoreticalPriceMultiplier: 4,
        priceChangeAlertPercentage: percentage,
      });
    }
    return route.fulfill({ status: 503, body: "" });
  });
  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "ajustestest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  await page.goto("/dashboard/settings");
  const section = page.getByRole("region", { name: "Avisos de precio" });
  await expect(section).toBeVisible();
  return { section, saved };
}

test("guarda un porcentaje más bajo, también con coma y con Intro", async ({
  page,
}) => {
  const { section, saved } = await openSettings(page);
  const input = section.getByLabel(/Avisar si el precio cambia/);
  await expect(input).toHaveValue("10");

  await input.fill("2,5");
  await input.press("Enter");

  await expect(section).toContainText("Ahora avisa si cambia más del 2,5 %.");
  expect(saved).toEqual([{ priceChangeAlertPercentage: 2.5 }]);
});

test("no guarda un valor fuera de rango", async ({ page }) => {
  const { section, saved } = await openSettings(page);
  await section.getByLabel(/Avisar si el precio cambia/).fill("0");
  await section.getByRole("button", { name: "Guardar" }).click();

  await expect(section).toContainText("Escribe un número entre 1 y 100.");
  expect(saved).toEqual([]);
});
