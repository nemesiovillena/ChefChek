import { test, expect, type Page } from "@playwright/test";

const USER = { id: "u1", email: "ana@rest.com", name: "Ana", role: "ADMIN", tenantId: "t1" };

async function mockApi(page: Page, logins: string[]) {
  await page.route("**/api/v1/**", (route) => {
    const req = route.request();
    if (req.url().includes("/auth/login")) {
      logins.push(req.headers()["x-tenant-slug"] ?? JSON.parse(req.postData() ?? "{}").tenantSlug ?? "");
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: { user: USER, session: { id: "s1", expiresAt: new Date(Date.now() + 86_400_000).toISOString() }, cookie: "" },
        }),
      });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) });
  });
}

test("la entrada pide el restaurante la primera vez y no enseña el acceso de plataforma", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByLabel("Restaurante")).toBeVisible();
  await expect(page.getByText("El código que te dio ChefChek.")).toBeVisible();
  await expect(page.getByText(/Acceso ChefChek|Tenant/)).toHaveCount(0);

  await page.getByLabel("Correo electrónico").fill("ana@rest.com");
  await page.getByLabel("Contraseña").fill("secreta");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page.getByText("Escribe el código de tu restaurante.")).toBeVisible();
  await expect(page.getByLabel("Restaurante")).toBeFocused();
});

test("las siguientes veces el restaurante sale recordado y se puede cambiar", async ({ page }) => {
  const logins: string[] = [];
  await mockApi(page, logins);
  await page.goto("/login");
  await page.evaluate(() => localStorage.setItem("restaurante_recordado", "warynessy"));
  await page.reload();

  await expect(page.getByText("warynessy")).toBeVisible();
  await expect(page.getByLabel("Restaurante")).toHaveCount(0);

  await page.getByLabel("Correo electrónico").fill("ana@rest.com");
  await page.getByLabel("Contraseña").fill("secreta");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  expect(logins).toEqual(["warynessy"]);

  await page.goto("/login");
  await page.getByRole("button", { name: "Cambiar" }).click();
  await expect(page.getByLabel("Restaurante")).toBeVisible();
});

test("la plataforma tiene su propia entrada", async ({ page }) => {
  await page.goto("/superadmin/login");
  await expect(page.getByRole("heading", { name: "Acceso de la plataforma" })).toBeVisible();
  await expect(page.getByLabel("Correo electrónico")).toBeVisible();
});
