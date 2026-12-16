import { test, expect, type Page } from "@playwright/test";

const USER = { id: "u1", email: "a@t.com", name: "Ana Prueba", role: "ADMIN", tenantId: "t1" };

function albaran(id: string, num: string, status: string, supplier: string | null, total: number) {
  return {
    id,
    albaranNumber: num,
    internalNumber: `ALB-${id}`,
    status,
    date: "2026-10-22T00:00:00.000Z",
    total,
    supplier: supplier ? { id: `s-${id}`, name: supplier } : null,
    _count: { lines: 3 },
  };
}

const LIST = [
  albaran("a1", "12152", "PENDIENTE", "Frutas Candela", 296.67),
  albaran("a2", "A1249", "CONFIRMADO", "Capelo Duarte", 173.25),
  albaran("a3", "A/10940", "REVISADO", "Bodegas Villena", 157.31),
];

interface Seen {
  listUrls: URL[];
  deleted: string[];
}

/** Monta el listado con el servidor simulado. `rows` decide qué devuelve cada petición. */
async function openList(page: Page, rows: (url: URL) => unknown[] = () => LIST): Promise<Seen> {
  const seen: Seen = { listUrls: [], deleted: [] };
  await page.route("**/api/v1/**", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const json = (body: unknown) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname.endsWith("/auth/validate")) return json({ success: true, data: { user: USER, isValid: true } });
    if (url.pathname.includes("/modules") || url.pathname.includes("/section")) return route.fulfill({ status: 503, body: "" });
    if (url.pathname.endsWith("/v1/albaranes/status-counts")) return json({ all: 3, pending: 2, confirmed: 1 });
    if (/\/v1\/albaranes\/[^/]+$/.test(url.pathname) && req.method() === "DELETE") {
      seen.deleted.push(url.pathname.split("/").pop()!);
      return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    }
    if (url.pathname.endsWith("/v1/albaranes")) {
      seen.listUrls.push(url);
      const data = rows(url);
      return json({ data, meta: { total: data.length, page: 1, limit: 20, totalPages: 1 } });
    }
    return json({ success: true, data: [] });
  });
  await page.goto("/login");
  await page.evaluate((u) => {
    localStorage.setItem("session_id", "s1");
    localStorage.setItem("tenant_slug", "albtest");
    localStorage.setItem("user", JSON.stringify(u));
    localStorage.setItem("tenant_id", u.tenantId);
  }, USER);
  await page.goto("/dashboard/albaranes");
  return seen;
}

test.describe("escritorio", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("la tabla ordena en el servidor al pulsar una cabecera", async ({ page }) => {
    const seen = await openList(page);
    const table = page.getByRole("table");
    await expect(table.getByRole("link", { name: "12152" })).toBeVisible();
    await expect(table.getByText("Mercancía recibida")).toBeVisible();

    await table.getByRole("button", { name: "Total" }).click();
    await expect
      .poll(() => seen.listUrls.at(-1)?.searchParams.get("sortBy") ?? null)
      .toBe("total");
    expect(seen.listUrls.at(-1)?.searchParams.get("sortDir")).toBe("desc");
    await expect(table.getByRole("columnheader", { name: "Total" })).toHaveAttribute("aria-sort", "descending");

    await table.getByRole("button", { name: "Total" }).click();
    await expect.poll(() => seen.listUrls.at(-1)?.searchParams.get("sortDir")).toBe("asc");
  });

  test("borrar desde el menú avisa de la Papelera y no abre el albarán", async ({ page }) => {
    const seen = await openList(page);
    await page.getByRole("button", { name: "Acciones del albarán 12152" }).click();
    await page.getByRole("menuitem", { name: "Eliminar…" }).click();
    const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    await expect(dialog).toContainText("irá a la Papelera, desde donde se puede recuperar");
    await dialog.getByRole("button", { name: "Eliminar" }).click();
    await expect.poll(() => seen.deleted).toEqual(["a1"]);
    await expect(page).toHaveURL(/\/dashboard\/albaranes$/);
  });

  test("un albarán confirmado explica por qué no se puede borrar", async ({ page }) => {
    await openList(page);
    await page.getByRole("button", { name: "Acciones del albarán A1249" }).click();
    await expect(page.getByRole("menuitem", { name: /No se puede eliminar/ })).toBeDisabled();
    await expect(page.getByRole("menuitem", { name: "Eliminar…" })).toHaveCount(0);
  });

  test("el vacío distingue todo confirmado de filtros sin resultados", async ({ page }) => {
    await openList(page, () => []);
    await expect(page.getByRole("heading", { name: "Aún no hay albaranes" })).toBeVisible();

    await page.getByRole("button", { name: /^Pendientes/ }).click();
    await expect(page.getByRole("heading", { name: "Todo confirmado" })).toBeVisible();

    await page.getByLabel("Desde").fill("2026-10-01");
    await expect(page.getByRole("heading", { name: "Ningún albarán con estos filtros" })).toBeVisible();
    await page.getByRole("main").getByRole("button", { name: "Limpiar filtros" }).last().click();
    await expect(page.getByRole("heading", { name: "Aún no hay albaranes" })).toBeVisible();
    await expect(page.getByLabel("Desde")).toHaveValue("");
  });
});

test.describe("móvil", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("tarjetas: el menú no abre el albarán y la tarjeta sí", async ({ page }) => {
    const seen = await openList(page);
    await expect(page.getByRole("table")).toBeHidden();
    await page.getByRole("button", { name: "Acciones del albarán 12152" }).click();
    await expect(page.getByRole("menuitem", { name: "Eliminar…" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(/\/dashboard\/albaranes$/);
    expect(seen.deleted).toEqual([]);

    const box = await page.getByRole("button", { name: "Acciones del albarán 12152" }).boundingBox();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    await page.getByRole("link", { name: "12152" }).click();
    await expect(page).toHaveURL(/\/dashboard\/albaranes\/a1/);
  });
});
