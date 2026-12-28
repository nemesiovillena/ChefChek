import { test, expect, type Page } from "@playwright/test";

const USER = { id: "u1", email: "a@t.com", name: "Ana Prueba", role: "ADMIN", tenantId: "t1" };

const line = (id: string, over: object = {}) => ({
  id,
  articleNumber: null,
  lot: null,
  description: `Línea ${id}`,
  quantity: 2,
  unit: "kilo",
  unitPrice: 10,
  vatPercent: 10,
  priceWithVat: null,
  totalPrice: null,
  lineAmount: 20,
  matchStatus: "MATCH_ALTO",
  lineStatus: "CONFIRMADO",
  matchedProductId: "p1",
  matchedProduct: { id: "p1", name: "Lomo alto", netPrice: 10, discountPercentage: 0, purchasePrice: 10 },
  confidence: 1,
  suggestedProductId: null,
  suggestedProduct: null,
  suggestionDismissed: false,
  destination: { warehouseId: "w1", warehouseName: "Congelador 1", source: "PRODUCT", categoryName: null },
  ...over,
});

const albaran = (over: object = {}) => ({
  id: "a1",
  tenantId: "t1",
  supplierId: "s1",
  supplier: { id: "s1", name: "Carnes Prueba", cifNif: "B1" },
  albaranNumber: "100",
  internalNumber: "ALB-1",
  date: "2026-12-23T00:00:00.000Z",
  base: 40,
  vatTotal: 4,
  total: 44,
  status: "REVISADO",
  receivedAt: "2026-12-23T10:00:00.000Z",
  warehouseId: "w1",
  warehouse: { id: "w1", name: "Congelador 1" },
  purchaseOrderId: null,
  purchaseOrder: null,
  notes: null,
  createdAt: "2026-12-23T09:00:00.000Z",
  updatedAt: "2026-12-23T10:00:00.000Z",
  ocrRawData: null,
  lines: [line("l1")],
  ...over,
});

/** Abre una pestaña del albarán con el servidor simulado. */
async function openAlbaran(page: Page, tab: "lineas" | "resumen", initial: object) {
  let current = initial;
  await page.route("**/api/v1/**", (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (path.endsWith("/auth/validate")) return json({ success: true, data: { user: USER, isValid: true } });
    if (path.includes("/modules") || path.includes("/section")) return route.fulfill({ status: 503, body: "" });
    if (path.endsWith("/albaranes/a1/status")) {
      current = { ...current, status: "REVISADO", receivedAt: "2026-12-23T10:00:00.000Z" };
      return json(current);
    }
    if (path.endsWith("/albaranes/a1/returns") || path.endsWith("/albaranes/almacenes")) return json([]);
    if (path.endsWith("/albaranes/a1")) return json(current);
    return json({ success: true, data: [] });
  });
  await page.goto("/login");
  await page.evaluate((u) => {
    localStorage.setItem("session_id", "s1");
    localStorage.setItem("tenant_slug", "albtest");
    localStorage.setItem("user", JSON.stringify(u));
    localStorage.setItem("tenant_id", u.tenantId);
  }, USER);
  await page.goto(`/dashboard/albaranes/a1/${tab}`);
}

test("recibido: la mercancía ya está en el almacén y confirmar solo pone precios", async ({ page }) => {
  await openAlbaran(page, "lineas", albaran());
  await expect(page.getByText("Ya en el almacén:").first()).toBeVisible();
  await expect(page.getByText("Entrará:")).toHaveCount(0);
});

test("recibido con una línea sin artículo: avisa de que no está en el almacén", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openAlbaran(
    page,
    "resumen",
    albaran({
      lines: [line("l1"), line("l2", { matchedProductId: null, matchedProduct: null, lineStatus: "PENDIENTE" })],
    }),
  );
  await expect(page.getByText("1 línea aún no está en el almacén")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

test("los recibidos sin fecha de recepción siguen entrando al confirmar", async ({ page }) => {
  await openAlbaran(page, "resumen", albaran({ receivedAt: null }));
  await expect(page.getByText("Entrará:")).toBeVisible();
});

test("marcar la mercancía como recibida avisa de que ya cuenta en el almacén", async ({ page }) => {
  await openAlbaran(page, "resumen", albaran({ status: "PENDIENTE", receivedAt: null }));
  await page.getByRole("button", { name: "Marcar mercancía recibida" }).click();
  await expect(page.getByText("La mercancía ya cuenta en el almacén.", { exact: false })).toBeVisible();
  await expect(page.getByText("Ya en el almacén:")).toBeVisible();
});
