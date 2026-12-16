import { test, expect } from "@playwright/test";

const USER = { id: "u1", email: "a@t.com", name: "Ana Prueba", role: "ADMIN", tenantId: "t1" };

test("nueva etiqueta: dice todo lo que falta a la vez, junto a cada campo, y no guarda", async ({ page }) => {
  // Solo cuenta el guardado de la etiqueta: el resto de la app puede enviar otras cosas de fondo.
  let labelPosts = 0;
  await page.route("**/api/v1/**", (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === "POST" && path.endsWith("/etiquetado/labels")) labelPosts += 1;
    const ok = (data: unknown) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
    if (path.endsWith("/auth/validate")) return ok({ user: USER, isValid: true });
    if (path.includes("/modules") || path.includes("/section")) return route.fulfill({ status: 503, body: "" });
    if (path.endsWith("/conservation-defaults")) {
      const d = { tempMin: 0, tempMax: 4, shelfLifeDays: 3 };
      return ok({ refrigerated: d, frozen: { tempMin: -22, tempMax: -18, shelfLifeDays: 90 } });
    }
    if (path.endsWith("/etiquetado/config")) return ok({ thermalProfiles: [], a4Presets: [], defaultFormat: null, expiryWarningDays: 2 });
    return ok([]);
  });
  await page.goto("/login");
  await page.evaluate((u) => {
    localStorage.setItem("session_id", "s1");
    localStorage.setItem("tenant_slug", "etqtest");
    localStorage.setItem("user", JSON.stringify(u));
    localStorage.setItem("tenant_id", u.tenantId);
  }, USER);
  await page.goto("/dashboard/etiquetado/nueva");

  await page.getByRole("button", { name: "Plato sin receta" }).click();
  await page.getByPlaceholder("Ej. Arroz de calamar y almejas").fill("Arroz de calamar");
  await page.keyboard.press("Enter");

  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Indica la condición de conservación.")).toBeVisible();
  await expect(page.getByText(/Indica los días de vida útil/)).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "No se ha guardado nada" })).toContainText("Faltan 2 datos");
  expect(labelPosts).toBe(0);
});
