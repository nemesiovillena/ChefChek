import { test, expect, type Page } from "@playwright/test";

/**
 * Barra inferior del móvil: Inicio, las tres secciones que más abre el rol y
 * Más. Sin uso medido, las de por defecto del rol. Backend simulado.
 */
test.use({ viewport: { width: 390, height: 844 } });

type Usage = { href: string; count: number }[];

async function openDashboard(page: Page, user: { tenantId: string }, usage: Usage, recorded: string[] = [], path = "/dashboard") {
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    const url = new URL(request.url()).pathname;
    const ok = (data: unknown) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
    if (url.endsWith("/auth/validate")) return ok({ user, isValid: true });
    if (url.includes("/modules") || url.includes("/section")) return route.fulfill({ status: 503, body: "" });
    if (url.endsWith("/navigation-usage/top")) return ok(usage);
    if (url.endsWith("/navigation-usage") && request.method() === "POST") {
      recorded.push((request.postDataJSON() as { href: string }).href);
      return route.fulfill({ status: 204, body: "" });
    }
    return ok([]);
  });
  await page.addInitScript((u: { tenantId: string }) => {
    localStorage.setItem("session_id", "s");
    localStorage.setItem("tenant_slug", "t");
    localStorage.setItem("user", JSON.stringify(u));
    localStorage.setItem("tenant_id", u.tenantId);
  }, user);
  await page.goto(path);
}

const bar = (page: Page) => page.getByRole("navigation", { name: "Accesos rápidos" });

test("cocina sin uso medido: Inicio, Fichar, SICTED, Etiquetado y Más", async ({ page }) => {
  const shared = { id: "k", email: "cocina@test.com", name: "Cocina", role: "USER", tenantId: "t1", isSharedAccount: true };
  await openDashboard(page, shared, []);
  await expect(bar(page).locator("a, button")).toHaveText(["Inicio", "Fichar", "SICTED", "Etiquetado", "Más"]);
  await expect(bar(page).getByRole("link", { name: "Inicio" })).toHaveAttribute("aria-current", "page");
});

test("dirección con uso medido: lo que más abre su rol, en orden", async ({ page }) => {
  const admin = { id: "a", email: "a@test.com", name: "Ana", role: "ADMIN", tenantId: "t1" };
  await openDashboard(page, admin, [
    { href: "/dashboard/albaranes", count: 50 },
    { href: "/dashboard/articulos", count: 20 },
    { href: "/dashboard/recipes", count: 9 },
    { href: "/dashboard/compras", count: 2 },
  ]);
  await expect(bar(page).locator("a, button")).toHaveText(["Inicio", "Albaranes", "Artículos", "Recetas", "Más"]);
});

test("con poco uso todavía manda lo de por defecto del rol", async ({ page }) => {
  const admin = { id: "a", email: "a@test.com", name: "Ana", role: "ADMIN", tenantId: "t1" };
  await openDashboard(page, admin, [{ href: "/dashboard/notas", count: 5 }]);
  await expect(bar(page).locator("a, button")).toHaveText(["Inicio", "Compras", "Albaranes", "Recetas", "Más"]);
});

test("abrir una pantalla suma su sección y la marca como actual", async ({ page }) => {
  const admin = { id: "a", email: "a@test.com", name: "Ana", role: "ADMIN", tenantId: "t1" };
  const recorded: string[] = [];
  await openDashboard(page, admin, [], recorded, "/dashboard/albaranes/a1/resumen");
  await expect.poll(() => recorded).toEqual(["/dashboard/albaranes"]);
  await expect(bar(page).getByRole("link", { name: "Albaranes" })).toHaveAttribute("aria-current", "page");
  await expect(bar(page).getByRole("link", { name: "Inicio" })).not.toHaveAttribute("aria-current", "page");
});
