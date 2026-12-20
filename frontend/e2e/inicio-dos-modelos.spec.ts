import { test, expect, type Page } from "@playwright/test";

const today = new Date().toISOString().slice(0, 10);
const task = (id: string, title: string) => ({
  id,
  batchId: `b${id}`,
  title,
  recipeId: null,
  orderType: "PRODUCTION",
  status: "PENDING",
  lotDate: today,
  isPostponed: false,
  estimatedTime: 30,
  assignedStaffNames: [],
});

async function openHome(page: Page, role: string, width: number) {
  const user = { id: "u1", email: "a@t.com", name: "Ana Prueba", role, tenantId: "t1" };
  await page.setViewportSize({ width, height: 900 });
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
    if (path.endsWith("/auth/validate")) return ok({ user, isValid: true });
    if (path.includes("/modules") || path.includes("/section")) return route.fulfill({ status: 503, body: "" });
    if (path.endsWith("/dashboard/kpis")) {
      return ok({ pendingOrders: 3, expiringLabels: { count: 0 }, upcomingProductionTasks: [task("1", "Fondo oscuro de ternera")] });
    }
    if (path.includes("dashboard-layout")) return ok(null);
    return ok([]);
  });
  await page.addInitScript((u) => {
    localStorage.setItem("session_id", "s1");
    localStorage.setItem("tenant_slug", "iniciotest");
    localStorage.setItem("user", JSON.stringify(u));
    localStorage.setItem("tenant_id", u.tenantId);
  }, user);
  await page.goto("/dashboard");
}

for (const width of [1280, 820]) {
  test(`gerencia ve su inicio también a ${width} px`, async ({ page }) => {
    await openHome(page, "ADMIN", width);
    await expect(page.getByRole("heading", { name: "Pide tu atención" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Qué hay que hacer" })).toHaveCount(0);
  });

  test(`el personal ve su lista también a ${width} px`, async ({ page }) => {
    await openHome(page, "USER", width);
    await expect(page.getByRole("heading", { name: "Qué hay que hacer" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Marcar Fondo oscuro de ternera como hecha" }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pide tu atención" })).toHaveCount(0);
  });
}
