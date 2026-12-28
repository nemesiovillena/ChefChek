import { test, expect, type Page } from "@playwright/test";

/**
 * Recuento de inventario con el backend simulado: lo que se compra en kilos y
 * se guarda porcionado se cuenta en piezas y se enseña el total en kilos.
 */
const USER = {
  id: "u1",
  email: "almacen@test.com",
  name: "Ana Prueba",
  role: "ADMIN",
  tenantId: "t1",
};

const line = (id: string, name: string, extra: Record<string, unknown>) => ({
  productId: id,
  productName: name,
  categoryName: "Carne",
  here: true,
  counterPortions: null,
  unit: "kilo",
  purchaseFormat: "Pieza",
  formatSize: 1,
  wastePercentage: 15,
  shelf: null,
  pieces: {
    unit: "g",
    weight: null,
    suggested: null,
    looseClean: false,
  } as Record<string, unknown> | null,
  counts: [
    {
      state: "RAW",
      unitCost: 20,
      systemQuantity: 16,
      sourceQuantity: 16,
      counted: null,
      difference: null,
      value: null,
      entries: [] as unknown[],
    },
  ],
  ...extra,
});

async function openCount(page: Page) {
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
  const lines = [
    line("lomo", "Lomo alto", {
      pieces: { unit: "g", weight: null, suggested: 370, looseClean: false },
    }),
    line("chipirones", "Chipirones", { wastePercentage: 5 }),
    line("lata", "Refresco", { unit: "unidad", pieces: null }),
    line("entrecot", "Entrecot", {
      counterPortions: 59,
      pieces: { unit: "g", weight: 370, suggested: null, looseClean: false },
    }),
    line("medallon", "Medallón", {
      unit: "unidad",
      pieces: null,
      counterPortions: 22,
    }),
  ];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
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
    if (request.method() === "POST" && path.endsWith("/recuentos/lomo")) {
      const body = request.postDataJSON();
      posts.push(body);
      lines[0].pieces = {
        unit: "g",
        weight: 370,
        suggested: null,
        looseClean: false,
      };
      Object.assign(lines[0].counts[0], {
        counted: 15.6706,
        entries: [
          {
            id: "e1",
            userName: "Ana",
            boxes: null,
            loose: null,
            looseClean: false,
            pieces: 36,
            pieceWeight: 370,
            quantity: 15.6706,
            createdAt: "2026-12-22T10:05:00.000Z",
          },
        ],
      });
      return ok({});
    }
    if (request.method() === "POST" && path.endsWith("/recuentos/chipirones")) {
      posts.push(request.postDataJSON());
      lines[1].pieces = {
        unit: "g",
        weight: null,
        suggested: null,
        looseClean: true,
      };
      Object.assign(lines[1].counts[0], {
        counted: 6.3158,
        entries: [
          {
            id: "e2",
            userName: "Ana",
            boxes: null,
            loose: 6,
            looseClean: true,
            pieces: null,
            pieceWeight: null,
            quantity: 6.3158,
            createdAt: "2026-12-22T10:06:00.000Z",
          },
        ],
      });
      return ok({});
    }
    if (path.endsWith("/inventarios/almacenes"))
      return ok([
        {
          id: "w",
          name: "Congelador 1",
          isDefault: true,
          lastCountedAt: null,
          openInventory: { id: "inv", counted: 0 },
        },
      ]);
    if (path.endsWith("/inventarios")) {
      return ok([{ ...summary, _count: { items: 0 } }]);
    }
    if (path.endsWith("/inventarios/inv")) {
      return ok({
        ...summary,
        sourceWarehouse: summary.warehouse,
        countedCount: 0,
        countedValue: 0,
        lines,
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
  await page.getByRole("button", { name: /^Seguir contando/ }).click();
  return posts;
}

test("cuenta piezas con el peso de la receta y las pasa a kilos", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const posts = await openCount(page);
  await page.getByRole("button", { name: /Lomo alto/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Contar por piezas" }).click();
  await expect(dialog.getByLabel("Gramos por pieza")).toHaveValue("370");
  await dialog.getByLabel("Piezas", { exact: true }).fill("36");
  await expect(dialog.getByText("15,67 kilos")).toBeVisible();
  // Las piezas ya van limpias: solo se pregunta si hay kilos sueltos.
  const clean = dialog.getByRole("radio", { name: "Peso limpio" });
  await expect(clean).toHaveCount(0);
  await dialog.getByLabel("Kilos sueltos").fill("6");
  await expect(clean).toBeVisible();
  await expect(dialog.getByText("21,67 kilos")).toBeVisible();
  await dialog.getByLabel("Kilos sueltos").fill("");
  const overflow = await dialog.evaluate((d) => d.scrollWidth - d.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath("piezas-360.png") });

  await dialog.getByLabel("Gramos por pieza").fill("");
  await expect(
    dialog.getByText("Escribe cuánto pesa cada pieza."),
  ).toBeVisible();
  await expect(
    dialog.getByRole("button", { name: "Apuntar recuento" }),
  ).toBeDisabled();
  await dialog.getByLabel("Gramos por pieza").fill("370");
  await dialog.getByRole("button", { name: "Apuntar recuento" }).click();

  await expect(page.getByText("Ana 36 piezas")).toBeVisible();
  expect(posts).toEqual([{ pieces: 36, pieceWeight: 370, state: "RAW" }]);

  // Con el peso ya guardado, las piezas salen directamente.
  await page.getByRole("button", { name: /Lomo alto/ }).click();
  await expect(dialog.getByLabel("Piezas", { exact: true })).toBeFocused();
});

test("un artículo por unidades no ofrece contar por piezas", async ({
  page,
}) => {
  await openCount(page);
  await page.getByRole("button", { name: /Refresco/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Contar por piezas" }),
  ).toHaveCount(0);
});

test("con el peso limpio suma la merma y lo recuerda", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const posts = await openCount(page);
  await page.getByRole("button", { name: /Chipirones/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Kilos", { exact: true }).fill("6");
  await expect(dialog.getByText("6 kilos", { exact: true })).toBeVisible();
  await dialog.getByRole("radio", { name: "Peso limpio" }).click();
  await expect(dialog.getByText("6,32 kilos")).toBeVisible();
  await expect(dialog.getByText(/merma del 5 %/)).toBeVisible();
  const overflow = await dialog.evaluate((d) => d.scrollWidth - d.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath("limpio-360.png") });
  await dialog.getByRole("button", { name: "Apuntar recuento" }).click();

  await expect(page.getByText("Ana 6 kilos limpios")).toBeVisible();
  expect(posts).toEqual([{ loose: 6, looseClean: true, state: "RAW" }]);

  await page.getByRole("button", { name: /Chipirones/ }).click();
  await expect(
    dialog.getByRole("radio", { name: "Peso limpio" }),
  ).toBeChecked();
});

test("enseña lo que marca el contador y deja usar esa cifra", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openCount(page);
  await page.getByRole("button", { name: /Entrecot/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText("El contador de platos marca 59"),
  ).toBeVisible();
  await expect(
    dialog.getByText("Es el total de todos los sitios."),
  ).toBeVisible();
  // Es una propuesta: no se apunta nada hasta que se pulsa.
  await expect(dialog.getByLabel("Piezas", { exact: true })).toHaveValue("");
  await dialog.getByRole("button", { name: "Usar 59" }).click();
  await expect(dialog.getByLabel("Piezas", { exact: true })).toHaveValue("59");
  await expect(dialog.getByText("25,68 kilos")).toBeVisible();
  const overflow = await dialog.evaluate((d) => d.scrollWidth - d.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath("contador-360.png") });
});

test("por unidades enseña el contador sin proponer la cifra", async ({
  page,
}) => {
  await openCount(page);
  await page.getByRole("button", { name: /Medallón/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText("El contador de platos marca 22"),
  ).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Usar/ })).toHaveCount(0);
});
