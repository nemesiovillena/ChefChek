import { test, expect, type Page } from "@playwright/test";

/**
 * Regression (iOS): tras cerrar el teclado o volver de la cámara, WebKit puede
 * dejar `visualViewport.offsetTop` por encima de 0 y la capa fija desplazada.
 * Chromium no reproduce el fallo, así que se simula esa medida y se comprueba
 * la compensación; el comportamiento real se valida en un iPhone.
 */
async function openLogin(page: Page) {
  await page.addInitScript(() => {
    const supports = CSS.supports.bind(CSS);
    CSS.supports = ((...args: [string, string]) =>
      args[0] === "-webkit-touch-callout" || supports(...args)) as typeof CSS.supports;
    const w = window as unknown as { fakeOffsetTop: number };
    w.fakeOffsetTop = 0;
    Object.defineProperty(window.visualViewport, "offsetTop", { get: () => w.fakeOffsetTop });
  });
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    const bar = document.createElement("div");
    bar.id = "bar";
    bar.className = "viewport-anchored fixed bottom-0";
    bar.style.height = "64px";
    document.body.append(bar);
    const filler = document.createElement("div");
    filler.style.cssText = "height:3000px;flex:none";
    document.body.append(filler);
  });
}

const setOffset = (page: Page, value: number) =>
  page.evaluate((v) => {
    (window as unknown as { fakeOffsetTop: number }).fakeOffsetTop = v;
    window.visualViewport?.dispatchEvent(new Event("resize"));
  }, value);

const barBottom = (page: Page) =>
  page.evaluate(() => document.getElementById("bar")!.getBoundingClientRect().bottom);

test.use({ viewport: { width: 402, height: 874 } });

test("compensa la capa fija desplazada y se retira al normalizarse", async ({ page }) => {
  await openLogin(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.evaluate(() => window.scrollTo(0, 500));

  await setOffset(page, 246);
  await expect.poll(() => barBottom(page)).toBe(874 + 246);
  expect(await page.evaluate(() => window.scrollY)).toBe(500);

  await setOffset(page, 0);
  await expect.poll(() => barBottom(page)).toBe(874);
});

test("no actúa mientras se escribe y corrige al salir del campo", async ({ page }) => {
  await openLogin(page);
  const field = page.locator("input").first();
  await field.focus();
  await setOffset(page, 246);
  await page.waitForTimeout(500);
  expect(await barBottom(page)).toBe(874);

  await field.blur();
  await expect.poll(() => barBottom(page)).toBe(874 + 246);
});

test("en reposo no mueve la página ni se repite", async ({ page }) => {
  await openLogin(page);
  await page.waitForTimeout(600);
  const scrolls = await page.evaluate(async () => {
    let n = 0;
    window.addEventListener("scroll", () => n++);
    await new Promise((r) => setTimeout(r, 1000));
    return n;
  });
  expect(scrolls).toBe(0);
});

test("el menú inferior y la cabecera del dashboard usan la compensación", async ({ page }) => {
  const user = { id: "u1", email: "auth@test.com", name: "Auth User", role: "ADMIN", tenantId: "t1" };
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data: route.request().url().includes("/auth/validate") ? { user, isValid: true } : [],
      }),
    }),
  );
  await openLogin(page);
  await page.evaluate((u) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "authtest");
    localStorage.setItem("user", JSON.stringify(u));
    localStorage.setItem("tenant_id", u.tenantId);
  }, user);
  await page.goto("/dashboard");
  const nav = page.locator("nav.fixed");
  await expect(nav).toBeVisible();

  const edges = () =>
    page.evaluate(() => [
      document.querySelector("header.fixed")!.getBoundingClientRect().top,
      document.querySelector("nav.fixed")!.getBoundingClientRect().bottom,
    ]);
  expect(await edges()).toEqual([0, 874]);
  await setOffset(page, 246);
  await expect.poll(edges).toEqual([246, 874 + 246]);
  await setOffset(page, 0);
  await expect.poll(edges).toEqual([0, 874]);

  await nav.getByRole("button", { name: "Más" }).click();
  await expect(page.getByRole("dialog", { name: "Menú principal" })).toBeVisible();
});
