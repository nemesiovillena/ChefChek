import { test, expect, type Page } from "@playwright/test";

/**
 * Pedido → Enviar al proveedor con el backend simulado: abrir WhatsApp deja el
 * pedido en Enviado y se puede deshacer sin ser administrador.
 */
const USER = {
  id: "u1",
  email: "encargado@test.com",
  name: "Encargado Prueba",
  role: "USER",
  tenantId: "t1",
};

async function openOrder(page: Page, { failSend = false, whatsapp = true } = {}) {
  const calls: string[] = [];
  let status = "BORRADOR";
  const order = () => ({
    id: "o1",
    orderNumber: "PED-0001",
    status,
    sentVia: status === "ENVIADO" ? "WHATSAPP" : null,
    supplierId: "s1",
    supplier: { id: "s1", name: "Proveedor habitual", orderMethods: ["WHATSAPP"] },
    expectedTotal: 10,
    createdAt: "2026-12-28T10:00:00.000Z",
    lines: [
      {
        id: "l1",
        productId: "p1",
        quantity: 2,
        unit: "Caja",
        expectedPrice: 5,
        product: { id: "p1", name: "Limones", referenceUnit: "kilo", purchaseFormat: "Caja" },
      },
    ],
    events: [],
    albaranes: [],
    invoices: [],
    incidents: [],
  });
  await page.context().route("https://wa.me/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "WhatsApp" }),
  );
  await page.route("**/api/v1/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const ok = (data: unknown) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data }),
      });
    if (path.endsWith("/auth/validate")) return ok({ user: USER, isValid: true });
    if (path.includes("/modules") || path.includes("/section")) {
      return route.fulfill({ status: 503, body: "" });
    }
    if (path.endsWith("/pedidos/o1/enviar")) {
      calls.push(`enviar ${request.postDataJSON().channel}`);
      if (failSend) {
        return route.fulfill({
          status: 400,
          contentType: "application/json",
          body: JSON.stringify({ success: false, error: { message: "Sin conexión" } }),
        });
      }
      status = "ENVIADO";
      return ok(order());
    }
    if (path.endsWith("/pedidos/o1/deshacer-envio")) {
      calls.push("deshacer");
      status = "BORRADOR";
      return ok(order());
    }
    if (path.endsWith("/pedidos/o1/envio")) {
      return ok({
        orderNumber: "PED-0001",
        status,
        channels: ["WHATSAPP"],
        text: "Hola Proveedor habitual.\n• Limones: 2 Caja",
        email: null,
        phone: null,
        whatsappAppUrl: whatsapp ? "whatsapp://send?phone=34600000000&text=Hola" : null,
        whatsappUrl: whatsapp ? "https://wa.me/34600000000?text=Hola" : null,
      });
    }
    if (path.endsWith("/pedidos/o1")) return ok(order());
    return ok([]);
  });
  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "comprastest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  await page.goto("/dashboard/compras/pedidos/o1");
  await page.getByRole("button", { name: "Enviar al proveedor" }).click();
  return calls;
}

test("abrir WhatsApp marca el pedido como enviado y se puede deshacer", async ({ page }) => {
  const calls = await openOrder(page);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("link", { name: "Abrir WhatsApp" }).click();
  await expect(dialog.getByText("Pedido marcado como enviado")).toBeVisible();

  await dialog.getByRole("link", { name: "Abrir otra vez" }).click();
  await dialog.getByRole("button", { name: "No lo he enviado" }).click();
  await expect(dialog.getByRole("link", { name: "Abrir WhatsApp" })).toBeVisible();
  expect(calls).toEqual(["enviar WHATSAPP", "deshacer"]);
});

test("WhatsApp Web también lo marca y se deshace desde el pedido", async ({ page }) => {
  const calls = await openOrder(page);
  await page.getByRole("link", { name: /WhatsApp Web/ }).click();
  await expect(page.getByText("Pedido marcado como enviado")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("button", { name: "No lo he enviado" }).click();
  await expect(page.getByRole("button", { name: "Enviar al proveedor" })).toBeVisible();
  expect(calls).toEqual(["enviar WHATSAPP", "deshacer"]);
});

test("se puede marcar enviado sin abrir WhatsApp aunque falte el número", async ({ page }) => {
  const calls = await openOrder(page, { whatsapp: false });
  await expect(page.getByText("Sin número de WhatsApp en el proveedor")).toBeVisible();
  await expect(page.getByRole("link", { name: "Abrir WhatsApp" })).toHaveCount(0);
  await page.getByRole("button", { name: "Marcar enviado" }).click();
  await expect(page).toHaveURL(/\/dashboard\/compras$/);
  expect(calls).toEqual(["enviar WHATSAPP"]);
});

test("si no se puede guardar, avisa y deja marcarlo a mano", async ({ page }) => {
  await openOrder(page, { failSend: true });
  await page.getByRole("link", { name: "Abrir WhatsApp" }).click();
  await expect(page.getByText("El pedido no se ha marcado como enviado")).toBeVisible();
  await expect(page.getByRole("button", { name: "Marcar enviado" })).toBeEnabled();
});
