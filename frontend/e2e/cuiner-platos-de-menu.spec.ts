import { test, expect, type Page } from "@playwright/test";

/** Cuiner → Platos → En menús, con el backend simulado. */
const USER = {
  id: "u1",
  email: "cuiner@test.com",
  name: "Ana Prueba",
  role: "ADMIN",
  tenantId: "t1",
};
const RECIPE = { id: "r1", name: "Ensaladilla de prueba" };

type Share = { recipe: typeof RECIPE; people: number } | null;

async function openMenus(page: Page) {
  const sent: { method: string; path: string; body: unknown }[] = [];
  const state: { share: Share } = { share: null };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const method = request.method();
    const path = new URL(request.url()).pathname.replace(/^.*\/v1/, "");
    const ok = (data: unknown) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data }),
      });
    if (path.endsWith("/auth/validate"))
      return ok({ user: USER, isValid: true });
    if (path.includes("/modules") || path.includes("/section"))
      return route.fulfill({ status: 503, body: "" });
    if (path === "/cuiner/config")
      return ok({
        config: { id: "cfg", enabled: true },
        catalog: { suppliers: 1, articles: 1, articleSuppliers: 1, dishes: 2 },
        sales: {},
      });
    if (path.startsWith("/cuiner/menu-shares") && method !== "GET") {
      const body = method === "PUT" ? request.postDataJSON() : null;
      sent.push({ method, path, body });
      state.share = body ? { recipe: RECIPE, people: body.people } : null;
      return ok({});
    }
    if (path === "/cuiner/menu-shares")
      return ok([
        {
          tipo: "M",
          producto: "00041",
          nombre: "MENU DE PRUEBA",
          dishes: [
            {
              producto: "00646",
              nombre: "ENSALADILLA",
              served: 20,
              share: state.share,
              usualRecipe: RECIPE,
            },
          ],
        },
      ]);
    return ok([]);
  });
  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "cuinertest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  await page.goto("/dashboard/cuiner?tab=platos");
  await page.getByRole("button", { name: "En menús" }).click();
  await expect(page.getByText("ENSALADILLA", { exact: true })).toBeVisible();
  return sent;
}

test("pone y quita el reparto de un plato de menú", async ({ page }) => {
  const sent = await openMenus(page);
  await page.getByRole("button", { name: "Poner reparto de ENSALADILLA" }).click();
  await page.getByRole("button", { name: "Guardar reparto" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "cuántas personas" })).toBeVisible();
  expect(sent).toHaveLength(0);

  await page.getByLabel("Una ración es para cuántas personas").fill("4");
  await page.getByRole("button", { name: "Guardar reparto" }).click();
  await expect(
    page.getByText("1 ración cada 4 personas de Ensaladilla de prueba"),
  ).toBeVisible();
  expect(sent[0].body).toEqual({
    menuTipo: "M",
    menuProducto: "00041",
    producto: "00646",
    recipeId: "r1",
    people: 4,
  });

  await page.getByRole("button", { name: "Quitar reparto de ENSALADILLA" }).click();
  await expect(
    page.getByText("1 ración por persona de Ensaladilla de prueba"),
  ).toBeVisible();
  expect(sent[1].path).toBe("/cuiner/menu-shares/M/00041/00646");
});

test("la vista de menús no se desborda en el móvil", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openMenus(page);
  await page.getByRole("button", { name: "Poner reparto de ENSALADILLA" }).click();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
