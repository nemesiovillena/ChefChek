import { test, expect, type Page } from "@playwright/test";

const USER = { id: "u1", email: "a@t.com", name: "Ana Prueba", role: "ADMIN", tenantId: "t1" };

async function openRecipes(page: Page) {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
    if (path.endsWith("/auth/validate")) return ok({ user: USER, isValid: true });
    if (path.includes("/modules") || path.includes("/section")) return route.fulfill({ status: 503, body: "" });
    return ok([]);
  });
  await page.goto("/login");
  await page.evaluate((u) => {
    localStorage.setItem("session_id", "s1");
    localStorage.setItem("tenant_slug", "rectest");
    localStorage.setItem("user", JSON.stringify(u));
    localStorage.setItem("tenant_id", u.tenantId);
  }, USER);
  await page.goto("/dashboard/recipes");
  await page.getByRole("button", { name: "Crear Receta" }).click();
  return page.getByRole("dialog", { name: "Crear receta" });
}

test("sin cambios, Escape cierra el formulario sin preguntar", async ({ page }) => {
  const dialog = await openRecipes(page);
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("con cambios, cerrar pregunta antes de perderlos", async ({ page }) => {
  const dialog = await openRecipes(page);
  await dialog.getByLabel("Nombre *").fill("Croquetas de jamón");
  await page.keyboard.press("Escape");

  const ask = page.getByRole("alertdialog").or(page.getByRole("dialog", { name: "Descartar los cambios" }));
  await expect(ask).toContainText("no la has guardado");
  await ask.getByRole("button", { name: "Seguir editando" }).click();
  await expect(dialog.getByLabel("Nombre *")).toHaveValue("Croquetas de jamón");

  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await page.getByRole("button", { name: "Descartar" }).click();
  await expect(dialog).toBeHidden();
});

test("las pestañas se recorren con las flechas", async ({ page }) => {
  const dialog = await openRecipes(page);
  const general = dialog.getByRole("tab", { name: "General" });
  await general.focus();
  await page.keyboard.press("ArrowRight");
  const elaboracion = dialog.getByRole("tab", { name: "Elaboración" });
  await expect(elaboracion).toBeFocused();
  await expect(elaboracion).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", "receta-tab-elaboracion");
  await page.keyboard.press("End");
  await expect(dialog.getByRole("tab", { name: "Clasificación" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(general).toBeFocused();
});
