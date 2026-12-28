import { test, expect, type Page } from "@playwright/test";
import { guideForPath, HELP_GUIDES } from "../src/features/help/help-guides";
import {
  NAV_GROUPS,
  SETTINGS_LINK,
} from "../src/features/modules/lib/nav-config";

/** Herramientas → Ayuda, con el backend simulado. */
interface Setup {
  role?: string;
  disabled?: string[];
  hidden?: Record<string, boolean>;
}

const MODULE_IDS = [
  ...new Set(
    NAV_GROUPS.flatMap((group) => group.items.map((item) => item.moduleId)),
  ),
].filter((id): id is string => !!id);

async function open(
  page: Page,
  path: string,
  { role = "ADMIN", disabled = [], hidden = {} }: Setup = {},
) {
  const user = {
    id: "u1",
    email: "ayuda@test.com",
    name: "Ana Prueba",
    role,
    tenantId: "t1",
  };
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url()).pathname;
    const ok = (data: unknown) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data }),
      });
    if (url.endsWith("/auth/validate")) return ok({ user, isValid: true });
    if (url.endsWith("/v1/modules"))
      return ok(
        MODULE_IDS.map((id) => ({
          id,
          name: id,
          description: "",
          dependencies: [],
          alwaysActive: false,
          enabled: !disabled.includes(id),
        })),
      );
    if (url.includes("role-access")) return ok(hidden);
    // Estas respuestas no son listas; con un fallo, cada pantalla enseña su aviso.
    if (/\/(check-in|cuiner)\//.test(url))
      return route.fulfill({ status: 503, body: "" });
    return ok([]);
  });
  await page.addInitScript((u) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "ayudatest");
    localStorage.setItem("user", JSON.stringify(u));
    localStorage.setItem("tenant_id", u.tenantId);
  }, user);
  await page.goto(path);
}

const guide = (page: Page, id: string) =>
  page.getByRole("main").locator(`a[href="/dashboard/ayuda/${id}"]`);

test("cada entrada del menú tiene su guía y cada guía abre algo del menú", () => {
  const hrefs = [...NAV_GROUPS.flatMap((group) => group.items), SETTINGS_LINK]
    // Sin guía: la propia Ayuda y el seguimiento interno de desarrollo.
    .filter(
      (item) =>
        item.href !== "/dashboard/ayuda" &&
        !item.onlyRoles?.includes("SUPERADMIN"),
    )
    .map((item) => item.href);
  expect(hrefs.filter((href) => !guideForPath(href))).toEqual([]);
  const used = new Set(hrefs.map((href) => guideForPath(href)?.id));
  expect(HELP_GUIDES.map((g) => g.id).filter((id) => !used.has(id))).toEqual(
    [],
  );
  expect(new Set(HELP_GUIDES.map((g) => g.id)).size).toBe(HELP_GUIDES.length);
});

test("solo salen las guías de los módulos activos", async ({ page }) => {
  await open(page, "/dashboard/ayuda", { disabled: ["cuiner", "sicted"] });
  await expect(guide(page, "almacenes-e-inventario")).toBeVisible();
  await expect(guide(page, "papelera")).toBeVisible();
  await expect(guide(page, "cuiner")).toHaveCount(0);
  await expect(guide(page, "sicted")).toHaveCount(0);
});

test("la guía de un módulo apagado tampoco se abre por su dirección", async ({
  page,
}) => {
  await open(page, "/dashboard/ayuda/cuiner", { disabled: ["cuiner"] });
  await expect(
    page.getByRole("heading", { name: "Guía no disponible" }),
  ).toBeVisible();
});

test("no enseña lo que el rol de la persona tiene oculto", async ({ page }) => {
  await open(page, "/dashboard/ayuda", {
    role: "USER",
    hidden: { proveedores: false },
  });
  await expect(guide(page, "recetas")).toBeVisible();
  await expect(guide(page, "proveedores")).toHaveCount(0);
  await expect(guide(page, "gestion")).toHaveCount(0);
});

test("busca sin tildes y avisa si no encuentra nada", async ({ page }) => {
  await open(page, "/dashboard/ayuda");
  const search = page.getByLabel("Buscar en la ayuda");
  await search.fill("alergenos etiqueta");
  await expect(guide(page, "alergenos")).toBeVisible();
  await expect(guide(page, "notas")).toHaveCount(0);
  await search.fill("zzzz");
  await expect(page.getByText("Ninguna guía habla de «zzzz»")).toBeVisible();
});

test("Almacenes y Cuiner enlazan con su guía, y la guía con el módulo", async ({
  page,
}) => {
  await open(page, "/dashboard/cuiner");
  await page.getByRole("link", { name: "Ayuda de Cuiner (TPV)" }).click();
  await expect(page).toHaveURL(/\/dashboard\/ayuda\/cuiner$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Cuiner (TPV)",
  );
  await expect(
    page.getByRole("link", { name: "Abrir Cuiner (TPV)" }),
  ).toHaveAttribute("href", "/dashboard/cuiner");
  await page.goto("/dashboard/warehouse");
  await expect(
    page.getByRole("link", { name: "Ayuda de Almacenes e inventario" }),
  ).toHaveAttribute("href", "/dashboard/ayuda/almacenes-e-inventario");
});

test("en el móvil no se desborda y se pulsa con el dedo", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
  await open(page, "/dashboard/warehouse");
  const help = page.getByRole("link", {
    name: "Ayuda de Almacenes e inventario",
  });
  await expect(help).toBeVisible();
  const box = await help.boundingBox();
  expect(Math.min(box?.height ?? 0, box?.width ?? 0)).toBeGreaterThanOrEqual(
    44,
  );
  await help.click();
  await expect(
    page.getByRole("heading", { name: "Hacer inventario" }),
  ).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.getByRole("link", { name: "Todas las guías" }).click();
  await expect(page.getByLabel("Buscar en la ayuda")).toBeVisible();
  expect(await overflow()).toBeLessThanOrEqual(0);
});
