import { test, expect, type Page } from "@playwright/test";

/** Cerrar un inventario poniendo a 0 lo no contado y ventas automáticas. */
const USER = {
  id: "u1",
  email: "almacen@test.com",
  name: "Ana Prueba",
  role: "ADMIN",
  tenantId: "t1",
};
const count = (counted: number | null) => ({
  state: "RAW",
  unitCost: 10,
  systemQuantity: 20,
  sourceQuantity: 20,
  counted,
  difference: null,
  value: null,
  entries: [],
});
const line = (id: string, name: string, counted: number | null) => ({
  productId: id,
  productName: name,
  categoryName: "Carne",
  here: true,
  counterPortions: null,
  unit: "kilo",
  purchaseFormat: "",
  formatSize: 1,
  wastePercentage: 0,
  shelf: null,
  pieces: null,
  counts: [count(counted)],
});

async function mock(page: Page, openCount: string | null = null) {
  const sent: { path: string; body: unknown }[] = [];
  let auto = false;
  const warehouse = { id: "w1", name: "Almacén General" };
  const summary = {
    id: "inv",
    name: "Inventario General",
    mode: "ADJUST",
    status: "PENDING",
    createdAt: "2026-12-22T10:00:00.000Z",
    completedAt: null,
    warehouse,
    totalValue: null,
  };
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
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
    if (request.method() !== "GET") {
      sent.push({ path, body: request.postDataJSON() });
      if (path.endsWith("/cuiner/config")) auto = true;
      return ok({
        counted: 1,
        changed: 2,
        zeroed: 1,
        totalValue: 80,
        sourceBelowZero: [],
        cleanFromRaw: [],
      });
    }
    if (path.endsWith("/inventarios/almacenes"))
      return ok([
        {
          id: "w",
          name: "General",
          isDefault: true,
          lastCountedAt: null,
          openInventory: { id: "inv", counted: 0 },
        },
      ]);
    if (path.endsWith("/inventarios"))
      return ok([{ ...summary, _count: { items: 1 } }]);
    if (path.endsWith("/inventarios/inv"))
      return ok({
        ...summary,
        sourceWarehouse: warehouse,
        countedCount: 1,
        countedValue: 80,
        lines: [line("carne", "Carne", 8), line("lomo", "Lomo", null)],
        recipes: [
          {
            recipeId: "jarrete",
            recipeName: "Jarrete de cordero",
            portionGrams: 450,
            unitCost: 9,
            counted: null,
            value: null,
            entries: [],
          },
        ],
        countedRecipes: 0,
      });
    if (path.endsWith("/sales/preview"))
      return ok({
        pendingLines: 40,
        linesToApply: 30,
        linesUnmapped: 10,
        consumption: [
          { productId: "lomo", name: "Lomo", unit: "kilo", formats: 3 },
        ],
        unmappedDishes: [],
        warnings: [],
        countedProducts: 2,
        madeDishes: [
          { recipeId: "jarrete", name: "Jarrete de cordero", portions: 40 },
        ],
        openCount,
        autoApplySales: auto,
        salesAppliedAt: null,
        dateFrom: "2026-12-20T00:00:00.000Z",
        dateTo: "2026-12-21T00:00:00.000Z",
      });
    if (/\/cuiner(\/(status|config))?$/.test(path))
      return ok({
        config: {
          id: "c",
          tenantId: "t1",
          enabled: true,
          mode: "LIVE",
          centro: "02",
          autoApplySales: auto,
        },
        catalog: { suppliers: 0, articles: 0, articleSuppliers: 0, dishes: 0 },
        sales: {},
      });
    if (path.includes("/cuiner/"))
      return route.fulfill({ status: 503, body: "" });
    return ok([]);
  });
  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "almacentest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  await page.setViewportSize({ width: 360, height: 740 });
  return sent;
}

async function openSales(page: Page) {
  await page.goto("/dashboard/cuiner");
  await page.getByRole("tab", { name: "Ventas", exact: true }).click();
}

test("al cerrar puede poner a 0 lo que no se ha contado", async ({ page }) => {
  const sent = await mock(page);
  await page.goto("/dashboard/warehouse?tab=inventarios");
  await page.getByRole("button", { name: /^Seguir contando/ }).click();
  const zero = page.getByRole("checkbox", { name: /Poner a 0/ });
  await expect(zero).not.toBeChecked();
  await expect(page.getByText(/1 artículo y 1 plato elaborado sin contar/)).toBeVisible();
  await zero.check();
  await page.screenshot({ path: test.info().outputPath("cerrar-360.png") });
  await page.getByRole("button", { name: "Cerrar inventario" }).click();
  await expect(
    page.getByText(/1 artículo y 1 plato elaborado sin contar pasan a 0/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cerrar y aplicar" }).click();
  await expect
    .poll(() => sent.find((s) => s.path.endsWith("/completar"))?.body)
    .toEqual({ zeroUncounted: true });
});

test("activa el descuento automático tras avisar", async ({ page }) => {
  const sent = await mock(page);
  await openSales(page);
  const auto = page.getByRole("checkbox", {
    name: /Descontar las ventas automáticamente/,
  });
  await auto.click();
  await page.getByRole("button", { name: "Activar", exact: true }).click();
  await expect(auto).toBeChecked();
  expect(sent.at(-1)?.body).toEqual({ autoApplySales: true });
  // Lo contado hecho se gasta antes que los ingredientes, y se ve aparte.
  await expect(
    page.getByRole("heading", { name: "Sale de lo ya hecho" }),
  ).toBeVisible();
  await expect(page.getByText("Jarrete de cordero")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("ventas-360.png") });
});

test("a medio contar no deja aplicar ventas y dice por qué", async ({
  page,
}) => {
  await mock(page, "Inventario General");
  await openSales(page);
  await expect(page.getByText(/está a medio contar/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Aplicar ventas" }),
  ).toBeDisabled();
});
