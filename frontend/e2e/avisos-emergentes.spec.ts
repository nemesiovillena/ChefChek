import { test, expect, type Page } from "@playwright/test";

/**
 * Avisos emergentes (useNotification). Se lanzan desde la página de login, que
 * no necesita sesión: el sistema de avisos está montado en toda la app.
 */
type Input = {
  type: "success" | "error" | "warning" | "info";
  title: string;
  message: string;
  persistent?: boolean;
  action?: { label: string; href: string };
};

async function notify(page: Page, input: Input) {
  await page.waitForFunction(() => "addNotification" in window);
  await page.evaluate((n) => {
    (window as unknown as { addNotification: (n: unknown) => void }).addNotification(n);
  }, input);
}

test.beforeEach(async ({ page }) => {
  await page.clock.install();
  await page.goto("/login");
});

test("el éxito se va solo a los 5 s y el error se queda hasta cerrarlo", async ({ page }) => {
  await notify(page, { type: "success", title: "Receta guardada", message: "" });
  await notify(page, { type: "error", title: "No se pudo guardar", message: "Sin conexión" });

  await expect(page.getByRole("status").filter({ hasText: "Receta guardada" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "No se pudo guardar" })).toBeVisible();

  await page.clock.runFor(6_000);
  await expect(page.getByText("Receta guardada")).toBeHidden();
  await expect(page.getByText("No se pudo guardar")).toBeVisible();

  await page.getByRole("alert").getByRole("button", { name: "Cerrar aviso" }).click();
  await expect(page.getByText("No se pudo guardar")).toBeHidden();
});

test("un aviso fijo con enlace se queda y lleva a su destino", async ({ page }) => {
  await notify(page, {
    type: "success",
    title: "Albarán confirmado",
    message: "Stock actualizado",
    persistent: true,
    action: { label: "Ver el albarán confirmado", href: "/login?desde=aviso" },
  });
  await page.clock.runFor(10_000);
  const link = page.getByRole("link", { name: "Ver el albarán confirmado" });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/desde=aviso/);
  await expect(page.getByText("Albarán confirmado")).toBeHidden();
});

test("el mismo aviso repetido no se apila y nunca hay más de cuatro", async ({ page }) => {
  for (let i = 0; i < 3; i += 1) {
    await notify(page, { type: "error", title: "Sin conexión", message: "Reintenta" });
  }
  await expect(page.getByText("Sin conexión")).toHaveCount(1);
  for (let i = 0; i < 5; i += 1) {
    await notify(page, { type: "warning", title: `Aviso ${i}`, message: "" });
  }
  await expect(page.getByRole("button", { name: "Cerrar aviso" })).toHaveCount(4);
});

test("en el móvil sale abajo y el botón de cerrar mide 44 px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await notify(page, { type: "warning", title: "Falta el proveedor", message: "" });
  const close = page.getByRole("button", { name: "Cerrar aviso" });
  const box = await close.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeGreaterThan(844 / 2);
});
