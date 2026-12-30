import { test, expect, type Page } from "@playwright/test";

/** Elegir en el contador de platos dónde se guarda el plato hecho, con el servidor simulado. */
const USER = { id: "u1", email: "cocina@test.com", name: "Ana Prueba", role: "ADMIN", tenantId: "t1" };

const counter = (id: string, name: string, extra: object) => ({
    id, name, recipeId: null, productId: null, minPortions: 0, category: "Carnes", storageWarehouseId: null,
    unlabeledPortions: 4, active: true, available: 4, activeLabels: 0, recentLabelLoad: null, state: "ok",
    cuinerAvailable: null, cuinerMismatch: false, loadSource: "BOTH", dishes: [], ...extra,
  });

async function openCounters(page: Page) {
  const patches: unknown[] = [];
  let storageWarehouseId: string | null = null;
  await page.route("**/api/v1/**", (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const ok = (data: unknown) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
    if (path.endsWith("/auth/validate")) return ok({ user: USER, isValid: true });
    if (path.includes("/modules") || path.includes("/section")) return route.fulfill({ status: 503, body: "" });
    if (req.method() === "PATCH" && path.endsWith("/raciones/paletilla")) {
      const body = req.postDataJSON();
      patches.push(body);
      storageWarehouseId = body.storageWarehouseId;
      return ok({});
    }
    if (path.endsWith("/v1/raciones"))
      return ok({
        counters: [
          counter("paletilla", "Paletilla asada", { recipeId: "r1", storageWarehouseId }),
          counter("lomo", "Lomo alto", { productId: "p1" }),
        ],
        warehouses: [
          { id: "w1", name: "Cámara 1" },
          { id: "w2", name: "Congelador 1" },
        ],
        expiredLabels: [],
        shortfalls: [],
        salesReceivedUntil: null,
        cuinerCheckedAt: null,
      });
    if (/\/raciones\/(paletilla|lomo)$/.test(path))
      return ok({ id: "x", name: "x", available: 4, labels: [], movements: [] });
    return ok([]);
  });
  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "contadortest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  await page.goto("/dashboard/raciones");
  return patches;
}

for (const width of [360, 1280]) {
  test(`elige y quita el sitio del plato hecho (${width} px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const patches = await openCounters(page);
    await page.getByRole("button", { name: /Paletilla asada/ }).first().click();
    const place = page.getByRole("dialog").getByLabel("Se guarda en");
    await expect(place).toHaveValue("");
    await place.selectOption({ label: "Congelador 1" });
    await expect.poll(() => patches).toEqual([{ storageWarehouseId: "w2" }]);
    await expect(place).toHaveValue("w2");
    await expect(place).toBeEnabled();
    await page.waitForTimeout(300);
    await place.scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath(`se-guarda-en-${width}.png`) });
    await place.selectOption("");
    await expect.poll(() => patches.at(-1)).toEqual({ storageWarehouseId: null });
  });
}

test("el contador de un artículo no pide sitio", async ({ page }) => {
  await openCounters(page);
  await page.getByRole("button", { name: /Lomo alto/ }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Avisar cuando queden")).toBeVisible();
  await expect(dialog.getByLabel("Se guarda en")).toHaveCount(0);
});
