import { test, expect, type Page } from "@playwright/test";

/**
 * Compras → Precios pactados con el backend simulado: decidir los pactados que
 * ya no coinciden con lo que se paga, uno a uno o en bloque, y deshacer.
 */
const USER = {
  id: "u1",
  email: "compras@test.com",
  name: "Ana Prueba",
  role: "ADMIN",
  tenantId: "t1",
};

const row = (id: string, name: string, agreed: number, now: number, group: string) => ({
  offerId: id,
  product: { id: `p-${id}`, name, referenceUnit: "kilo" },
  supplier: { id: "s1", name: "Proveedor habitual" },
  agreedPrice: agreed,
  currentPrice: now,
  changePercent: (now / agreed - 1) * 100,
  group,
});

const ALL = [
  row("o1", "Zumo de yuzu", 71.4, 58.75, "DOWN"),
  row("o2", "Limones", 1.5, 1.4, "DOWN"),
  row("o3", "Tilapia", 3.152, 3.4, "UP"),
  row("o4", "Melon", 0.6, 2.4, "LARGE"),
];

type Decision = { offerId: string; action: string; agreedPrice?: number };

async function openReview(page: Page) {
  const posts: Decision[][] = [];
  let pending = [...ALL];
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
    if (path.endsWith("/precios-pactados/repasar")) {
      if (request.method() !== "POST") {
        return ok(pending);
      }
      const { decisions } = request.postDataJSON() as { decisions: Decision[] };
      posts.push(decisions);
      const ids = decisions.map((d) => d.offerId);
      pending =
        decisions[0].action === "RESTORE"
          ? ALL.filter((r) => pending.includes(r) || ids.includes(r.offerId))
          : pending.filter((r) => !ids.includes(r.offerId));
      return ok({
        updated: ids.length,
        previous: ALL.filter((r) => ids.includes(r.offerId)).map((r) => ({
          offerId: r.offerId,
          agreedPrice: r.agreedPrice,
          agreedKeptAtPrice: null,
        })),
      });
    }
    return ok([]);
  });
  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "comprastest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  await page.goto("/dashboard/compras");
  await page.getByRole("tab", { name: "Precios pactados" }).click();
  await expect(page.getByText("Quedan 4 artículos por repasar.")).toBeVisible();
  return posts;
}

test("actualiza todos los que han bajado y permite deshacerlo", async ({ page }) => {
  const posts = await openReview(page);
  await page.getByRole("button", { name: "Actualizar los 2" }).click();
  await expect(page.getByText("Quedan 2 artículos por repasar.")).toBeVisible();
  expect(posts[0]).toEqual([
    { offerId: "o1", action: "USE_CURRENT" },
    { offerId: "o2", action: "USE_CURRENT" },
  ]);

  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(page.getByText("Quedan 4 artículos por repasar.")).toBeVisible();
  expect(posts[1][0]).toMatchObject({ offerId: "o1", action: "RESTORE", agreedPrice: 71.4 });
});

test("una subida se puede mantener y otra diferencia escribirse a mano", async ({ page }) => {
  const posts = await openReview(page);
  await page.getByRole("button", { name: /^Ha subido/ }).click();
  await page.getByRole("button", { name: "Mantener el pactado: Tilapia" }).click();
  await expect(page.getByText("Tilapia: se mantiene 3,152 €/kg")).toBeVisible();

  await page.getByRole("button", { name: /^Diferencia grande/ }).click();
  await expect(page.getByRole("link", { name: "Ver ficha: Melon" })).toHaveAttribute(
    "href",
    "/dashboard/articulos?productId=p-o4&tab=proveedor-stock",
  );
  await page.getByRole("button", { name: "Otro precio: Melon" }).click();
  const input = page.getByLabel("Pactado, €/kg");
  await input.fill("0");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Escribe un precio mayor que 0")).toBeVisible();
  await input.fill("2,2");
  await page.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(page.getByText("Quedan 2 artículos por repasar.")).toBeVisible();
  expect(posts.map((p) => p[0])).toEqual([
    { offerId: "o3", action: "KEEP" },
    { offerId: "o4", action: "SET", agreedPrice: 2.2 },
  ]);
});
