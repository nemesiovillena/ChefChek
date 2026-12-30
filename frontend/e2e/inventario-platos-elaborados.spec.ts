import { test, expect, type Page } from "@playwright/test";

/** Platos elaborados en el recuento de inventario, con el servidor simulado. */
const USER = { id: "u1", email: "almacen@test.com", name: "Ana Prueba", role: "ADMIN", tenantId: "t1" };

const candidate = (recipeId: string, recipeName: string, extra: object = {}) => ({
  recipeId,
  recipeName,
  portionGrams: 450,
  unitCost: 9,
  counterPortions: null,
  labels: 0,
  labelPortions: null,
  elsewhere: [],
  ...extra,
});

async function openInventory(page: Page, withRecipes = true, initial: object[] = []) {
  const posts: Record<string, unknown>[] = [];
  const summary = {
    id: "inv",
    name: "Inventario Congelador 1",
    mode: "ADJUST",
    status: "PENDING",
    createdAt: "2026-12-22T10:00:00.000Z",
    completedAt: null,
    warehouse: { id: "w1", name: "Congelador 1" },
    totalValue: null,
  };
  let recipes: object[] = initial;
  await page.route("**/api/v1/**", (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const ok = (data: unknown) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data }),
      });
    if (path.endsWith("/auth/validate")) return ok({ user: USER, isValid: true });
    if (path.includes("/modules") || path.includes("/section")) return route.fulfill({ status: 503, body: "" });
    if (req.method() === "POST" && path.endsWith("/elaborados/jarrete")) {
      const body = req.postDataJSON();
      posts.push(body);
      recipes = [
        {
          recipeId: "jarrete",
          recipeName: "Jarrete de cordero",
          portionGrams: 450,
          unitCost: 9,
          counted: 47,
          value: 423,
          entries: [
            {
              id: "e1",
              userName: "Ana",
              portions: 47,
              kilos: null,
              quantity: 47,
              createdAt: "2026-12-22T10:05:00.000Z",
            },
          ],
        },
      ];
      return ok({});
    }
    if (path.endsWith("/inventarios/inv/elaborados")) {
      return ok([
        candidate("croquetas", "Croquetas de gambas", {
          portionGrams: 52,
          unitCost: 0.26,
          labels: 2,
          labelPortions: 70,
        }),
        candidate("fondo", "Fondo de ave"),
        candidate("jarrete", "Jarrete de cordero", {
          counterPortions: 87,
          elsewhere: [{ warehouse: "Congelador 3", quantity: 40 }],
        }),
        candidate("tarta", "Tarta sin peso", { portionGrams: null, unitCost: 2, labels: 1 }),
      ]);
    }
    if (path.endsWith("/inventarios/almacenes"))
      return ok([
        {
          id: "w",
          name: "Congelador 1",
          isDefault: true,
          lastCountedAt: null,
          openInventory: summary.status === "PENDING" ? { id: "inv", counted: 0 } : null,
        },
      ]);
    if (path.endsWith("/inventarios")) return ok([{ ...summary, _count: { items: 0, recipes: 0 } }]);
    if (path.endsWith("/inventarios/inv")) {
      return ok({
        ...summary,
        sourceWarehouse: summary.warehouse,
        countedCount: 0,
        countedValue: recipes.length ? 423 : 0,
        lines: [],
        ...(withRecipes ? { recipes, countedRecipes: recipes.length } : {}),
      });
    }
    return ok([]);
  });
  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "almacentest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  await page.goto("/dashboard/warehouse?tab=inventarios");
  await page
    .getByRole("button", { name: /^Seguir contando|^Inventario Congelador 1/ })
    .click();
  return posts;
}

test("cuenta un elaborado con lo que falta del contador y suma su valor", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const posts = await openInventory(page);
  const close = page.getByRole("button", { name: "Cerrar inventario" });
  await expect(close).toBeDisabled();
  await page.getByRole("button", { name: "Contar un elaborado" }).click();

  const dialog = page.getByRole("dialog");
  // De entrada, solo lo que consta como hecho.
  await expect(dialog.getByText("2 etiquetas sin retirar, 70 raciones")).toBeVisible();
  await expect(dialog.getByText("Fondo de ave")).toHaveCount(0);
  await dialog.getByRole("button", { name: /Jarrete/ }).click();

  await expect(dialog.getByText("Ya contado en Congelador 3: 40")).toBeVisible();
  await expect(dialog.getByText(/1 ración = 450 g/)).toBeVisible();
  await dialog.getByRole("button", { name: "Usar 47" }).click();
  await expect(dialog.getByText("47 raciones")).toBeVisible();
  await dialog.getByRole("button", { name: "Apuntar recuento" }).click();

  await expect(page.getByRole("button", { name: /Jarrete de cordero/ })).toContainText("Ana 47 raciones");
  expect(posts).toEqual([{ portions: 47 }]);
  // Con solo elaborados contados también se puede cerrar.
  await expect(close).toBeEnabled();
  await expect(page.getByText("y 1 plato elaborado")).toBeVisible();
  await close.click();
  await expect(
    page.getByText(
      "No has contado ningún artículo: su stock no cambia. 1 plato elaborado suma su valor al inventario.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancelar" }).click();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

test("los kilos se pasan a raciones; al buscar sale cualquier receta", async ({ page }) => {
  const posts = await openInventory(page);
  await page.getByRole("button", { name: "Contar un elaborado" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Buscar receta").fill("fondo");
  await expect(dialog.getByRole("button", { name: /Fondo de ave/ })).toBeVisible();
  await dialog.getByLabel("Buscar receta").fill("jarrete");
  await dialog.getByRole("button", { name: /Jarrete/ }).click();
  await dialog.getByLabel("o kilos ya hechos").fill("4,5");
  await expect(dialog.getByText("10 raciones")).toBeVisible();
  await dialog.getByLabel("o kilos ya hechos").press("Enter");
  await expect.poll(() => posts).toEqual([{ kilos: 4.5 }]);
});

test("sin peso en la receta solo pide raciones", async ({ page }) => {
  await openInventory(page);
  await page.getByRole("button", { name: "Contar un elaborado" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /Tarta sin peso/ }).click();
  await expect(dialog.getByLabel("Raciones")).toBeVisible();
  await expect(dialog.getByLabel("o kilos ya hechos")).toHaveCount(0);
});

test("con el servidor aún sin actualizar no sale la sección", async ({ page }) => {
  await openInventory(page, false);
  await expect(page.getByRole("button", { name: "Cerrar inventario" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Contar un elaborado" })).toHaveCount(0);
});

test("el plato que se guarda aquí sale solo, con lo que marca su contador", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const posts = await openInventory(page, true, [
    {
      recipeId: "jarrete",
      recipeName: "Jarrete de cordero",
      portionGrams: 450,
      unitCost: 9,
      counterPortions: 87,
      counted: null,
      value: null,
      entries: [],
    },
  ]);
  const card = page.getByRole("button", { name: /Jarrete de cordero/ });
  await expect(card).toContainText("Sin contar");
  await expect(card).toContainText("El contador marca 87");
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath("plato-hecho-360.png") });
  await card.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Usar 47" }).click();
  await dialog.getByRole("button", { name: "Apuntar recuento" }).click();
  await expect(card).toContainText("Ana 47 raciones");
  expect(posts).toEqual([{ portions: 47 }]);
});
