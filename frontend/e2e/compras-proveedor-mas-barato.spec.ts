import { test, expect, type Page } from "@playwright/test";

/**
 * Lista de compra con el backend simulado: bajo cada artículo se avisa si otro
 * proveedor lo tiene más barato, o de que hay que revisar el formato cuando la
 * diferencia no es creíble.
 */
const USER = {
  id: "u1",
  email: "compras@test.com",
  name: "Ana Prueba",
  role: "ADMIN",
  tenantId: "t1",
};

const item = (id: string, name: string) => ({
  id: `i-${id}`,
  productId: id,
  defaultQuantity: 1,
  sortOrder: 0,
  product: { id, name, referenceUnit: "kilo", purchaseFormat: "Bote" },
});

const LIST = {
  id: "l1",
  name: "Semanal",
  supplierId: "s1",
  supplier: { id: "s1", name: "Proveedor habitual" },
  items: [
    item("p1", "Queso crema natural 3 kg"),
    item("p2", "Sobrasada"),
    item("p3", "Jarretes de cordero"),
  ],
};

const cheaper = (productId: string, overrides: Record<string, unknown>) => ({
  productId,
  supplierId: "s2",
  supplierName: "Otro proveedor",
  referenceUnit: "kilo",
  ownPrice: 6.95,
  otherPrice: 5.795,
  kind: "CHEAPER",
  lastPurchaseAt: `${new Date().getFullYear()}-01-15T12:00:00.000Z`,
  ...overrides,
});

async function openList(page: Page, comparisonStatus = 200) {
  await page.route("**/api/v1/**", async (route) => {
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
    if (path.includes("/modules") || path.includes("/section")) {
      return route.fulfill({ status: 503, body: "" });
    }
    if (path.endsWith("/listas/l1/mas-baratos")) {
      if (comparisonStatus !== 200) {
        return route.fulfill({ status: comparisonStatus, body: "" });
      }
      return ok([
        cheaper("p1", {}),
        cheaper("p2", { otherPrice: 2.05, kind: "CHECK_FORMAT" }),
      ]);
    }
    if (path.endsWith("/compras/listas")) {
      return ok([LIST]);
    }
    return ok([]);
  });
  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "comprastest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  await page.goto("/dashboard/compras?tab=listas");
  const listButton = page.getByRole("button", { name: /Semanal/ });
  if (!(await listButton.isVisible().catch(() => false))) {
    await page
      .getByRole("button", { name: /^Listas/ })
      .or(page.getByRole("tab", { name: /^Listas/ }))
      .first()
      .click();
  }
  await listButton.click();
}

const row = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ hasText: name });

test("avisa del proveedor más barato, del formato dudoso y calla en el resto", async ({
  page,
}) => {
  await openList(page);
  await expect(row(page, "Queso crema")).toContainText(
    "Otro proveedor: 5,80 €/kg, ahorras 1,15 €/kg. Última compra: 15 ene",
  );
  await expect(row(page, "Sobrasada")).toContainText(
    "Revisa el formato. Otro proveedor sale a 2,05 €/kg y aquí a 6,95 €/kg",
  );
  await expect(row(page, "Jarretes")).not.toContainText("€");
});

test("en el móvil el aviso cabe sin desplazamiento horizontal", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openList(page);
  const notice = row(page, "Queso crema").getByText("ahorras");
  await expect(notice).toBeVisible();
  const box = await notice.boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
});

test("si la comparación falla, la lista sigue funcionando y lo dice", async ({
  page,
}) => {
  await openList(page, 403);
  await expect(
    page.getByText("No se han podido comparar los precios"),
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.getByLabel("Cantidad de Sobrasada")).toBeVisible();
});
