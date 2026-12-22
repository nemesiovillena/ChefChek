import { test, expect, type Page } from "@playwright/test";

/**
 * Editar un almacén con el backend simulado: marcar que las ventas descuentan
 * primero de él. El predeterminado no ofrece la opción, porque ya es de donde
 * sale lo que falta.
 */
const USER = {
  id: "u1",
  email: "almacen@test.com",
  name: "Ana Prueba",
  role: "ADMIN",
  tenantId: "t1",
};

const warehouse = (id: string, name: string, isDefault: boolean) => ({
  id,
  name,
  location: "",
  isActive: true,
  isDefault,
  sellFirst: false,
  createdAt: "2026-12-22T10:00:00.000Z",
  stocks: [],
});

async function openWarehouses(page: Page) {
  const puts: { path: string; body: Record<string, unknown> }[] = [];
  const warehouses = [
    warehouse("w1", "General", true),
    warehouse("w2", "Cava 1", false),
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
    if (request.method() === "PUT") {
      const body = request.postDataJSON();
      puts.push({ path: path.replace(/^.*\/v1/, ""), body });
      Object.assign(warehouses[1], body);
      return ok(warehouses[1]);
    }
    if (path.endsWith("/almacenes")) {
      return ok(warehouses);
    }
    return ok([]);
  });
  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "almacentest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  await page.goto("/dashboard/warehouse");
  await expect(page.getByRole("heading", { name: "Cava 1" })).toBeVisible();
  return puts;
}

test("marcar una cava para vender primero de ella lo guarda y lo muestra", async ({
  page,
}) => {
  const puts = await openWarehouses(page);
  await page.getByRole("button", { name: /Editar/ }).nth(1).click();
  const option = page.getByRole("switch", {
    name: "Las ventas descuentan primero de aquí",
  });
  await expect(option).not.toBeChecked();
  await option.click();
  await expect(option).toBeChecked();
  await page.getByRole("button", { name: "Guardar cambios" }).click();

  await expect(page.getByText("Se vende primero de aquí")).toBeVisible();
  expect(puts).toEqual([
    {
      path: "/almacenes/w2",
      body: { name: "Cava 1", location: "", sellFirst: true },
    },
  ]);
});

test("el almacén predeterminado no ofrece vender primero de él", async ({
  page,
}) => {
  await openWarehouses(page);
  await page.getByRole("button", { name: /Editar/ }).first().click();
  await expect(page.getByLabel("Nombre")).toHaveValue("General");
  await expect(page.getByRole("switch")).toHaveCount(0);
});
