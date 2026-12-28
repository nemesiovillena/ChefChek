import { test, expect, type Page } from "@playwright/test";

/**
 * Ficha de artículo con el backend simulado: lo tecleado en un proveedor con
 * el lápiz se guarda también con el Guardar general de la ventana, aunque no
 * se pulse el Guardar del proveedor o se cambie de pestaña.
 */
const USER = {
  id: "u1",
  email: "articulos@test.com",
  name: "Ana Prueba",
  role: "ADMIN",
  tenantId: "t1",
};

const PRODUCT = {
  id: "p1",
  name: "Queso crema",
  purchaseFormat: "Bote",
  referenceUnit: "kilo",
  unitsPerFormat: 1,
  referenceUnitSize: 1,
  unitSize: 1,
  purchasePrice: 6.95,
  netPrice: 6.95,
  discountPercentage: 0,
  wastePercentage: 0,
  iva: 10,
  categoryId: "c1",
  supplierId: "s1",
  allergens: [],
  isActive: true,
  tracksInventory: true,
  stocks: [],
};

const offer = (
  id: string,
  supplierId: string,
  name: string,
  price: number,
) => ({
  id,
  productId: "p1",
  supplierId,
  supplier: { id: supplierId, name },
  purchasePrice: price,
  purchaseFormat: "Bote",
  referenceUnit: "kilo",
  unitsPerFormat: 1,
  referenceUnitSize: 1,
  unitSize: 1,
  agreedPrice: null,
  isPreferred: supplierId === "s1",
});

type Patch = { path: string; body: Record<string, unknown> };

async function openSuppliersTab(page: Page, extraQuery = ""): Promise<Patch[]> {
  const patches: Patch[] = [];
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
    if (request.method() === "PATCH") {
      patches.push({
        path: path.replace(/^.*\/v1/, ""),
        body: request.postDataJSON(),
      });
      return ok(
        path.endsWith("/supplier-offers/o1")
          ? {
              ...offer("o1", "s1", "Proveedor habitual", 6.95),
              ...request.postDataJSON(),
            }
          : PRODUCT,
      );
    }
    if (path.endsWith("/products/p1/supplier-offers")) {
      return ok([
        offer("o1", "s1", "Proveedor habitual", 6.95),
        offer("o2", "s2", "Otro proveedor", 11.59),
      ]);
    }
    if (path.endsWith("/products/p1")) {
      return ok(PRODUCT);
    }
    return ok([]);
  });

  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "articulostest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  await page.goto(
    `/dashboard/articulos?productId=p1&tab=proveedor-stock${extraQuery}`,
  );
  await expect(page.getByText("Otro proveedor")).toBeVisible();
  return patches;
}

const generalSave = (page: Page) =>
  page.getByRole("button", { name: "Guardar", exact: true }).last();

test("el Guardar general guarda el proveedor que se estaba editando", async ({
  page,
}) => {
  const patches = await openSuppliersTab(page);
  await page.getByTitle("Editar formato/precio").nth(1).click();
  await page.getByTitle(/^Cantidad por unidad/).fill("2");

  // Cambiar de pestaña no pierde lo tecleado.
  await page.getByRole("tab", { name: "Mermas" }).click();
  await page.getByRole("tab", { name: "Proveedor y Stock" }).click();
  await expect(page.getByTitle(/^Cantidad por unidad/)).toHaveValue("2");

  await generalSave(page).click();
  await expect.poll(() => patches.length).toBe(2);
  expect(patches[0].path).toBe("/products/p1");
  expect(patches[1].path).toBe("/products/p1/supplier-offers/o2");
  expect(patches[1].body).toMatchObject({
    purchasePrice: 11.59,
    unitsPerFormat: 1,
    referenceUnitSize: 2,
  });
  await expect(page.getByText("Editar Artículo")).toBeHidden();
});

test("abrir el lápiz sin cambiar nada no toca la oferta", async ({ page }) => {
  const patches = await openSuppliersTab(page);
  await page.getByTitle("Editar formato/precio").nth(1).click();
  await generalSave(page).click();
  await expect(page.getByText("Editar Artículo")).toBeHidden();
  expect(patches.map((p) => p.path)).toEqual(["/products/p1"]);
});

test("un precio de proveedor vacío avisa y no guarda nada", async ({
  page,
}) => {
  const patches = await openSuppliersTab(page);
  await page.getByTitle("Editar formato/precio").nth(1).click();
  await page.getByPlaceholder("Ej: 12.50").fill("");
  await generalSave(page).click();
  await expect(
    page.getByText("El precio del proveedor no es válido").first(),
  ).toBeVisible();
  expect(patches).toEqual([]);
});

test("caja de 6 botes con el precio de un bote: guarda el de la caja y la ficha no lo pisa", async ({
  page,
}) => {
  const patches = await openSuppliersTab(page);
  await page.getByTitle("Editar formato/precio").first().click();
  await page.getByPlaceholder("Formato (ej: Caja 6x2L)").fill("Caja");
  await page.getByTitle(/^Unidades por formato/).fill("6");
  await page.getByTitle(/^Cantidad por unidad/).fill("1.6");
  await page.getByPlaceholder("Ej: 12.50").fill("2.5");
  await page.getByRole("button", { name: "1 pieza (1,6 kg)" }).click();
  await expect(page.getByText(/1,56/).first()).toBeVisible();

  await page
    .getByRole("button", { name: "Guardar", exact: true })
    .first()
    .click();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0].path).toBe("/products/p1/supplier-offers/o1");
  expect(patches[0].body).toMatchObject({
    purchasePrice: 15,
    unitsPerFormat: 6,
    referenceUnitSize: 1.6,
  });
  expect(patches[0].body).not.toHaveProperty("priceBasis");

  await generalSave(page).click();
  await expect.poll(() => patches.length).toBe(2);
  expect(patches[1].path).toBe("/products/p1");
  expect(patches[1].body).toMatchObject({
    unitsPerFormat: 6,
    referenceUnitSize: 1.6,
  });
});

test("guardar otra cosa de la ficha no reenvía el formato", async ({
  page,
}) => {
  const patches = await openSuppliersTab(page);
  await generalSave(page).click();
  await expect.poll(() => patches.length).toBe(1);
  expect(patches[0].body).not.toHaveProperty("unitsPerFormat");
  expect(patches[0].body).not.toHaveProperty("purchaseFormat");
});

test("al cerrar vuelve a la pantalla desde la que se abrió, si es de la app", async ({
  page,
}) => {
  const close = page.getByRole("button", { name: "Cerrar", exact: true });
  const back = encodeURIComponent("/dashboard/warehouse?tab=revisar");
  await openSuppliersTab(page, `&volver=${back}`);
  await close.last().click();
  await expect(page).toHaveURL(/\/dashboard\/warehouse\?tab=revisar$/);

  await openSuppliersTab(page, `&volver=${encodeURIComponent("//otra.web/")}`);
  await close.last().click();
  await expect(page).toHaveURL(/\/dashboard\/articulos$/);
});
