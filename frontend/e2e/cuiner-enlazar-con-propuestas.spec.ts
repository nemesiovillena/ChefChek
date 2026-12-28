import { test, expect, type Page } from "@playwright/test";

/** Cuiner → Platos → Por enlazar, con el backend simulado. */
const USER = {
  id: "u1",
  email: "cuiner@test.com",
  name: "Ana Prueba",
  role: "ADMIN",
  tenantId: "t1",
};
const COPA = { id: "copa", name: "Copa vino", quantity: 15, unit: "cl" };

const row = (producto: string, nombre: string, extra: object) => ({
  tipo: "P",
  producto,
  nombre,
  familia: null,
  sold: 12,
  group: "clear",
  target: null,
  reason: null,
  needsMeasure: false,
  ...extra,
});
const wine = {
  kind: "product",
  id: "p1",
  name: "Vino de prueba",
  referenceUnit: "unidad",
  avgUnitWeight: 0.75,
};

type Sent = { path: string; body: Record<string, unknown> };
type Item = { tipo: string; producto: string };

async function mockBackend(page: Page) {
  const sent: Sent[] = [];
  const linked = new Set<string>();
  const state = { fail: false };
  const rows = [
    row("00001", "VINO PRUEBA COPA", {
      target: { ...wine, servingMeasure: COPA },
    }),
    row("00002", "ALCACHOFAS", {
      target: { kind: "recipe", id: "r1", name: "Alcachofas con foie" },
    }),
    row("00003", "SIN SALSA", { tipo: "I", target: { kind: "none" } }),
    row("00004", "VERMUT PRUEBA", {
      group: "doubt",
      needsMeasure: true,
      reason: "El nombre no dice cuánto se sirve: elige la medida.",
      target: { ...wine, name: "Vermut de prueba 1l", servingMeasure: null },
    }),
    row("00005", "MENU DEL DIA", { group: "none" }),
  ];
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^.*\/v1/, "");
    const ok = (data: unknown) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data }),
      });
    if (path.endsWith("/auth/validate"))
      return ok({ user: USER, isValid: true });
    if (path.includes("/modules") || path.includes("/section"))
      return route.fulfill({ status: 503, body: "" });
    if (path === "/cuiner/config")
      return ok({
        config: { id: "cfg", enabled: true },
        catalog: { suppliers: 1, articles: 1, articleSuppliers: 1, dishes: 5 },
        sales: {},
      });
    if (path === "/cuiner/maps/dishes/suggestions")
      return ok(rows.filter((r) => !linked.has(r.producto)));
    const writes = request.method() === "PUT" || request.method() === "POST";
    if (writes && path.startsWith("/cuiner/")) {
      if (state.fail)
        return route.fulfill({
          status: 400,
          contentType: "application/json",
          body: JSON.stringify({ message: "Artículo no encontrado" }),
        });
      const body = request.postDataJSON();
      sent.push({ path, body });
      const items = (body.items ?? []) as Item[];
      if (path.endsWith("/unlink-bulk"))
        items.forEach((i) => linked.delete(i.producto));
      else items.forEach((i) => linked.add(i.producto));
      return ok(
        path.endsWith("/serving-measures")
          ? { ...body, id: "nueva" }
          : { linked: items.length },
      );
    }
    if (path === "/cuiner/serving-measures")
      return ok([{ ...COPA, keywords: ["COPA"], linkedDishes: 0 }]);
    return ok([]);
  });
  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "cuinertest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  await page.goto("/dashboard/cuiner?tab=platos");
  await expect(page.getByText("VINO PRUEBA COPA")).toBeVisible();
  return { sent, state };
}

test("enlaza los claros de una vez y se puede deshacer", async ({ page }) => {
  const { sent } = await mockBackend(page);
  await expect(page.getByText("Copa vino, 15 cl en cada venta")).toBeVisible();
  await page.getByRole("button", { name: "Enlazar los 3" }).click();
  await expect(page.getByText("3 platos enlazados")).toBeVisible();
  expect(sent[0]).toEqual({
    path: "/cuiner/maps/dishes/bulk",
    body: {
      items: [
        {
          tipo: "P",
          producto: "00001",
          productId: "p1",
          servingMeasureId: "copa",
        },
        { tipo: "P", producto: "00002", recipeId: "r1" },
        { tipo: "I", producto: "00003", noStock: true },
      ],
    },
  });
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(page.getByText("VINO PRUEBA COPA")).toBeVisible();
  expect(sent[1].path).toBe("/cuiner/maps/dishes/unlink-bulk");
});

test("al enlazar uno, el foco pasa al siguiente", async ({ page }) => {
  await mockBackend(page);
  await page.getByRole("button", { name: "Enlazar: VINO PRUEBA COPA" }).click();
  await expect(
    page.getByRole("button", { name: "Enlazar: ALCACHOFAS" }),
  ).toBeFocused();
});

test("una bebida sin medida pide la cantidad y la guarda como medida", async ({
  page,
}) => {
  const { sent } = await mockBackend(page);
  await page.getByRole("button", { name: "Por mirar (1)" }).click();
  await page.getByRole("button", { name: "Elegir cantidad" }).click();
  const save = page.getByRole("button", { name: "Guardar enlace" });
  await expect(save).toBeDisabled();
  await page.getByLabel(/Cuánto sale/i).selectOption("other");
  await save.click();
  await expect(
    page.getByText("Escribe los centilitros, por ejemplo 10"),
  ).toBeVisible();
  await page.getByLabel("Centilitros en cada venta").fill("10");
  await save.click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[0].body).toMatchObject({
    name: "10 cl",
    quantity: 10,
    unit: "cl",
  });
  expect(sent[1].body).toMatchObject({
    items: [{ producto: "00004", productId: "p1", servingMeasureId: "nueva" }],
  });
});

test("lo que no tiene propuesta se puede dejar sin descontar", async ({
  page,
}) => {
  const { sent } = await mockBackend(page);
  await page.getByRole("button", { name: "Sin propuesta (1)" }).click();
  await page.getByRole("button", { name: "No descontar: MENU" }).click();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0].body).toMatchObject({
    items: [{ producto: "00005", noStock: true }],
  });
});

test("si falla, lo dice y el plato sigue ahí", async ({ page }) => {
  const { state } = await mockBackend(page);
  state.fail = true;
  await page.getByRole("button", { name: "Enlazar: VINO PRUEBA COPA" }).click();
  await expect(page.getByText("No se pudo enlazar")).toBeVisible();
  await expect(page.getByText("VINO PRUEBA COPA").first()).toBeVisible();
});

test("en el móvil no se desborda y los botones se pulsan con el dedo", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBackend(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  const box = await page
    .getByRole("button", { name: "Enlazar: VINO PRUEBA COPA" })
    .boundingBox();
  expect(box?.height).toBeGreaterThanOrEqual(44);
});
