import { test, expect, type Page } from "@playwright/test";

/** Abrir un almacén y ver sus artículos, con el backend simulado. */
const USER = {
  id: "u1",
  email: "almacen@test.com",
  name: "Ana Prueba",
  role: "ADMIN",
  tenantId: "t1",
};
const warehouse = (id: string, name: string, isDefault = false) => ({
  id,
  name,
  location: "",
  isActive: true,
  isDefault,
  sellFirst: false,
  createdAt: "2026-12-22T10:00:00.000Z",
  stocks: [],
});
const article = (id: string, name: string, extra: object) => ({
  id,
  name,
  categoryName: "Carne",
  unit: "kilo",
  shelf: null,
  quantity: 0,
  cleanQuantity: 0,
  storedIn: null,
  elsewhere: [],
  ...extra,
});
const ARTICLES = [
  article("a1", "Lomo alto de añojo sin hueso congelado", {
    elsewhere: [
      { warehouseName: "Almacén General", quantity: 146.79, state: "RAW" },
    ],
  }),
  article("a2", "Black angus", { quantity: 8.8, shelf: 2 }),
  article("a3", "Lubina", {
    categoryName: "Pescado",
    quantity: 3,
    cleanQuantity: 1.5,
    storedIn: "Congelador 4",
  }),
];

async function open(page: Page, width: number) {
  await page.setViewportSize({ width, height: 800 });
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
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
    if (path.endsWith("/almacenes"))
      return ok([
        warehouse("w1", "Almacén General", true),
        warehouse("w2", "Congelador 1"),
        warehouse("w3", "Cava 1"),
      ]);
    if (path.endsWith("/almacenes/w2/articulos")) return ok(ARTICLES);
    return ok([]);
  });
  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "almacentest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  await page.goto("/dashboard/warehouse?tab=almacenes");
}

for (const width of [360, 1280]) {
  test(`abre un almacén, busca y vuelve atrás (${width} px)`, async ({
    page,
  }) => {
    await open(page, width);
    await page.screenshot({
      path: test.info().outputPath(`lista-${width}.png`),
    });
    await page.getByRole("link", { name: "Congelador 1" }).click();
    await expect(page.getByText("3 artículos, 2 con stock aquí")).toBeVisible();
    await expect(
      page.getByText("146,79 kilos en Almacén General"),
    ).toBeVisible();
    await expect(page.getByText("Se guarda en Congelador 4")).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath(`detalle-${width}.png`),
    });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);

    await page.getByRole("searchbox").fill("ANOJO");
    await expect(page.getByText("Black angus")).toBeHidden();
    await expect(page.getByText(/Lomo alto/)).toBeVisible();

    await page.goBack();
    await expect(page.getByRole("link", { name: "Cava 1" })).toBeVisible();
  });
}

test("pulsar la tarjeta abre el almacén, y Editar sigue editando", async ({
  page,
}) => {
  await open(page, 1280);
  await page.getByRole("button", { name: "Editar Cava 1" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page).not.toHaveURL(/almacen=/);
  await page.keyboard.press("Escape");
  // El enlace cubre la tarjeta entera: se pulsa sobre el texto de debajo.
  await page
    .getByText("0 artículos con stock")
    .nth(2)
    .click({ force: true });
  await expect(
    page.getByText(/Aquí no se guarda ningún artículo/),
  ).toBeVisible();
});
