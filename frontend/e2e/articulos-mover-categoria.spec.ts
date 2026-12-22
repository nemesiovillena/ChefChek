import { test, expect, type Page } from "@playwright/test";

/**
 * Desde Artículos se puede cambiar la categoría padre de una subcategoría
 * creada en el sitio equivocado. Backend simulado.
 */
const category = (id: string, name: string, parentId: string | null = null) => ({
  id,
  name,
  slug: name.toLowerCase(),
  context: "articles",
  parentId,
  isActive: true,
  sortOrder: 0,
  children: [] as unknown[],
});

async function openArticulos(page: Page, role: string) {
  const patches: { path: string; body: Record<string, unknown> }[] = [];
  let cognacParent = "alim";
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const ok = (data: unknown) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data }),
      });
    const user = { id: "u1", email: "articulos@test.com", name: "Ana Prueba", role, tenantId: "t1" };

    if (path.endsWith("/auth/validate")) return ok({ user, isValid: true });
    if (path.includes("/modules") || path.includes("/section")) {
      return route.fulfill({ status: 503, body: "" });
    }
    const cognac = category("conac", "Coñac", cognacParent);
    const roots = [category("alim", "Alimentación"), category("beb", "Bebidas")];
    if (request.method() === "PATCH") {
      const body = request.postDataJSON();
      patches.push({ path: path.replace(/^.*\/v1/, ""), body });
      cognacParent = body.parentId;
      return ok({ ...cognac, ...body });
    }
    if (path.endsWith("/categories/tree")) {
      return ok(
        roots.map((r) => ({ ...r, children: r.id === cognacParent ? [cognac] : [] })),
      );
    }
    if (path.endsWith("/categories")) return ok([...roots, cognac]);
    return ok([]);
  });
  await page.addInitScript((r) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "articulostest");
    localStorage.setItem("tenant_id", "t1");
    localStorage.setItem(
      "user",
      JSON.stringify({ id: "u1", email: "articulos@test.com", name: "Ana Prueba", role: r, tenantId: "t1" }),
    );
  }, role);
  await page.goto("/dashboard/articulos");
  await expect(page.getByRole("button", { name: "Crear artículo" })).toBeVisible();
  return patches;
}

test("mueve una subcategoría a otra categoría padre", async ({ page }) => {
  const patches = await openArticulos(page, "ADMIN");
  await page.getByRole("button", { name: "Gestionar categorías" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Coñac", { exact: true }).hover();
  // Orden del árbol: Alimentación, Coñac, Bebidas.
  await dialog.getByRole("button", { name: "Editar" }).nth(1).click();

  const parent = dialog.getByRole("combobox");
  await expect(parent).toHaveValue("alim");
  await parent.selectOption({ label: "Bebidas" });
  await dialog.getByRole("button", { name: "Actualizar" }).click();

  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0].path).toBe("/categories/conac");
  expect(patches[0].body).toMatchObject({ name: "Coñac", parentId: "beb" });
  await expect(dialog.locator("span.font-medium")).toHaveText([
    "Alimentación",
    "Bebidas",
    "Coñac",
  ]);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("una categoría no se ofrece como padre de sí misma", async ({ page }) => {
  await openArticulos(page, "ADMIN");
  await page.getByRole("button", { name: "Gestionar categorías" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Alimentación", { exact: true }).hover();
  await dialog.getByRole("button", { name: "Editar" }).first().click();
  await expect(dialog.getByRole("option")).toHaveText([
    "Sin categoría padre",
    "Bebidas",
  ]);
});

test("sin permiso de gestión no aparece el botón", async ({ page }) => {
  await openArticulos(page, "USER");
  await expect(
    page.getByRole("button", { name: "Gestionar categorías" }),
  ).toHaveCount(0);
});

test("en el móvil la cabecera cabe y Editar se ve sin ratón", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await openArticulos(page, "ADMIN");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Gestionar categorías" }).tap();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Editar" }).first().locator(".."),
  ).toHaveCSS("opacity", "1");
  await page.screenshot({ path: test.info().outputPath("movil.png") });
  await context.close();
});
