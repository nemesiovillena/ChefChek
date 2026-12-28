import { test, expect, type Page } from "@playwright/test";

/**
 * Bebidas contadas en botellas y vendidas por copas, con el backend simulado:
 * la ficha pide los litros por unidad y Cuiner ofrece las medidas en cl solo
 * cuando ese dato está puesto.
 */
const USER = {
  id: "u1",
  email: "bebidas@test.com",
  name: "Ana Prueba",
  role: "ADMIN",
  tenantId: "t1",
};

const wine = (avgUnitWeight: number | null) => ({
  id: "p1",
  name: "Vino de prueba",
  purchaseFormat: "Botella",
  referenceUnit: "unidad",
  unitsPerFormat: 1,
  referenceUnitSize: 1,
  unitSize: 1,
  purchasePrice: 6,
  netPrice: 6,
  discountPercentage: 0,
  wastePercentage: 0,
  avgUnitWeight,
  iva: 21,
  categoryId: "c1",
  supplierId: "s1",
  allergens: [],
  isActive: true,
  tracksInventory: true,
  stocks: [],
});

const MEASURES = [
  {
    id: "copa",
    name: "Copa vino",
    quantity: 15,
    unit: "cl",
    keywords: ["COPA"],
    linkedDishes: 0,
  },
  {
    id: "ud",
    name: "Unidad",
    quantity: 1,
    unit: "ud",
    keywords: ["UNIDAD"],
    linkedDishes: 0,
  },
];

type Sent = { method: string; path: string; body: Record<string, unknown> };

async function mockBackend(page: Page, avgUnitWeight: number | null) {
  const sent: Sent[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^.*\/v1/, "");
    const json = (body: unknown) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
    const ok = (data: unknown) => json({ success: true, data });

    if (path.endsWith("/auth/validate"))
      return ok({ user: USER, isValid: true });
    if (path.includes("/modules") || path.includes("/section")) {
      return route.fulfill({ status: 503, body: "" });
    }
    if (request.method() === "PATCH" || request.method() === "PUT") {
      sent.push({
        method: request.method(),
        path,
        body: request.postDataJSON(),
      });
      return ok(wine(avgUnitWeight));
    }
    if (path === "/products/p1") return ok(wine(avgUnitWeight));
    if (path === "/products") {
      return json({
        success: true,
        data: [wine(avgUnitWeight)],
        meta: { total: 1, page: 1, limit: 20, totalPages: 1 },
      });
    }
    if (path === "/cuiner/config") {
      return ok({
        config: { id: "cfg", enabled: true },
        catalog: { suppliers: 1, articles: 1, articleSuppliers: 1, dishes: 1 },
        sales: {},
      });
    }
    if (path === "/cuiner/serving-measures") return ok(MEASURES);
    if (path === "/cuiner/overview/dishes") {
      return ok({
        items: [
          {
            tipo: "P",
            producto: "00100",
            nombre: "VINO PRUEBA COPA",
            sold: 12,
            mapped: null,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 25,
        pages: 1,
      });
    }
    return ok([]);
  });
  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "bebidastest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  return sent;
}

async function pickWineForDish(page: Page) {
  await page.goto("/dashboard/cuiner?tab=platos");
  await page.getByRole("button", { name: "Toda la carta" }).click();
  await expect(page.getByText("VINO PRUEBA COPA")).toBeVisible();
  await page
    .getByRole("button", { name: "Enlazar", exact: true })
    .first()
    .click();
  await page.getByRole("tab", { name: /venta directa/ }).click();
  await page.getByRole("button", { name: "Vino de prueba" }).click();
}

test("la ficha de una botella pide los litros por unidad y los guarda", async ({
  page,
}) => {
  const sent = await mockBackend(page, null);
  await page.goto("/dashboard/articulos?productId=p1");
  const litres = page.getByLabel("Litros por unidad (o kg, si es comida)");
  await expect(litres).toBeVisible();
  await expect(
    page.getByText(/una copa de 15 cl descuenta 0,2 botellas/),
  ).toBeVisible();
  await litres.fill("0,75");
  await page
    .getByRole("button", { name: "Guardar", exact: true })
    .last()
    .click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toMatchObject({ avgUnitWeight: 0.75 });
});

test("con los litros puestos, la copa se enlaza con su medida en cl", async ({
  page,
}) => {
  const sent = await mockBackend(page, 0.75);
  await pickWineForDish(page);
  await expect(
    page.locator("select", { has: page.locator('option[value="copa"]') }),
  ).toHaveValue("copa");
  await expect(page.getByText(/indica los «Litros por unidad»/)).toBeHidden();
  await page.getByRole("button", { name: "Guardar enlace" }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toMatchObject({
    productId: "p1",
    servingMeasureId: "copa",
  });
});

test("sin los litros, avisa de que la copa descontaría una botella entera", async ({
  page,
}) => {
  await mockBackend(page, null);
  await pickWineForDish(page);
  await expect(page.getByText(/indica los «Litros por unidad»/)).toBeVisible();
});

test("en el móvil se puede pulsar Guardar: la barra inferior no lo tapa", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sent = await mockBackend(page, 0.75);
  await page.goto("/dashboard/articulos?productId=p1");
  const save = page
    .getByRole("button", { name: "Guardar", exact: true })
    .last();
  await save.click({ timeout: 5000 });
  await expect.poll(() => sent.length).toBe(1);
});

test("en el móvil la barra inferior sigue abriendo y cerrando el menú", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBackend(page, 0.75);
  await page.goto("/dashboard/articulos");
  const more = page
    .getByRole("navigation", { name: "Accesos rápidos" })
    .getByRole("button", { name: /Más/ });
  await more.click();
  await expect(page.getByRole("dialog", { name: "Menú" })).toBeVisible();
  await more.click();
  await expect(page.getByRole("dialog", { name: "Menú" })).toBeHidden();
});
