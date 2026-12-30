import { test, expect, type Page } from "@playwright/test";

/** Abrir un almacén y ver sus artículos, con el backend simulado. */
const USER = {
  id: "u1",
  email: "almacen@test.com",
  name: "Ana Prueba",
  role: "ADMIN",
  tenantId: "t1",
};
const warehouse = (id: string, name: string, isDefault = false) => ({
  id,
  name,
  location: "",
  isActive: true,
  isDefault,
  sellFirst: false,
  createdAt: "2026-12-22T10:00:00.000Z",
  stocks: [],
});
const article = (id: string, name: string, extra: object) => ({
  id,
  name,
  categoryName: "Carne",
  unit: "kilo",
  shelf: null,
  quantity: 0,
  cleanQuantity: 0,
  storedIn: null,
  elsewhere: [],
  ...extra,
});
const ARTICLES = [
  article("a1", "Lomo alto de añojo sin hueso congelado", {
    elsewhere: [
      { warehouseName: "Almacén General", quantity: 146.79, state: "RAW" },
    ],
  }),
  article("a2", "Black angus", { quantity: 8.8, shelf: 2 }),
  article("a3", "Lubina", {
    categoryName: "Pescado",
    quantity: 3,
    cleanQuantity: 1.5,
    storedIn: "Congelador 4",
  }),
];

const line = (
  id: string,
  name: string,
  categoryName: string,
  here: boolean,
  systemQuantity = 0,
) => ({
  productId: id,
  productName: name,
  categoryName,
  here,
  counterPortions: null,
  unit: "kilo",
  purchaseFormat: "",
  formatSize: 1,
  wastePercentage: 0,
  shelf: null,
  pieces: null,
  counts: [
    {
      state: "RAW",
      unitCost: 10,
      systemQuantity,
      sourceQuantity: 20,
      counted: null,
      difference: null,
      value: null,
      entries: [],
    },
  ],
});
const INVENTORY = {
  id: "inv",
  name: "Reparto Congelador 1",
  mode: "DISTRIBUTE",
  status: "PENDING",
  createdAt: "2026-12-22T10:00:00.000Z",
  completedAt: null,
  totalValue: null,
  warehouse: { id: "w2", name: "Congelador 1" },
};

async function open(
  page: Page,
  width: number,
  inventories: object[] = [],
  tab = "almacenes",
) {
  let openInventory = inventories.length ? { id: "inv", counted: 5 } : null;
  const posts: unknown[] = [];
  await page.setViewportSize({ width, height: 800 });
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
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
    if (path.endsWith("/v1/almacenes"))
      return ok([
        warehouse("w1", "Almacén General", true),
        warehouse("w2", "Congelador 1"),
        warehouse("w3", "Cava 1"),
      ]);
    if (path.endsWith("/inventarios/almacenes"))
      return ok([
        { id: "w3", name: "Cava 1", isDefault: false, lastCountedAt: null, openInventory: null },
        { id: "w2", name: "Congelador 1", isDefault: false, lastCountedAt: null, openInventory },
        { id: "w1", name: "Almacén General", isDefault: true, lastCountedAt: null, openInventory: null },
      ]);
    if (path.endsWith("/no-se-guardan-aqui")) {
      posts.push(route.request().postDataJSON());
      return ok({ moved: 2, kept: 0 });
    }
    if (path.includes("/recuentos/")) {
      posts.push(route.request().postDataJSON());
      return ok({});
    }
    if (path.endsWith("/inventarios")) {
      if (route.request().method() === "GET") return ok(inventories);
      posts.push(route.request().postDataJSON());
      openInventory = { id: "inv", counted: 0 };
      return ok(INVENTORY);
    }
    if (path.endsWith("/inventarios/inv"))
      return ok({
        ...INVENTORY,
        sourceWarehouse: { id: "w1", name: "Almacén General" },
        countedCount: 1,
        countedValue: 0,
        lines: [
          line("a1", "Lomo alto de añojo", "Carne", true),
          line("a5", "Paletilla de cabrito", "Carne", true, -18),
          line("a3", "Merluza", "Pescado", true),
          line("a4", "Arroz bomba", "Seco", false),
        ],
      });
    if (path.endsWith("/almacenes/w2/articulos")) return ok(ARTICLES);
    return ok([]);
  });
  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "almacentest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  await page.goto(`/dashboard/warehouse?tab=${tab}`);
  return posts;
}

for (const width of [360, 1280]) {
  test(`abre un almacén, busca y vuelve atrás (${width} px)`, async ({
    page,
  }) => {
    await open(page, width);
    await page.screenshot({
      path: test.info().outputPath(`lista-${width}.png`),
    });
    await page.getByRole("link", { name: "Congelador 1" }).click();
    await expect(page.getByText("3 artículos, 2 con stock aquí")).toBeVisible();
    await expect(
      page.getByText("146,79 kilos en Almacén General"),
    ).toBeVisible();
    await expect(page.getByText("Se guarda en Congelador 4")).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath(`detalle-${width}.png`),
    });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);

    await page.getByRole("searchbox").fill("ANOJO");
    await expect(page.getByText("Black angus")).toBeHidden();
    await expect(page.getByText(/Lomo alto/)).toBeVisible();

    await page.goBack();
    await expect(page.getByRole("link", { name: "Cava 1" })).toBeVisible();
  });
}

test("pulsar la tarjeta abre el almacén, y Editar sigue editando", async ({
  page,
}) => {
  await open(page, 1280);
  await page.getByRole("button", { name: "Editar Cava 1" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page).not.toHaveURL(/almacen=/);
  await page.keyboard.press("Escape");
  // El enlace cubre la tarjeta entera: se pulsa sobre el texto de debajo.
  await page.getByText("0 artículos con stock").nth(2).click({ force: true });
  await expect(
    page.getByText(/Aquí no se guarda ningún artículo/),
  ).toBeVisible();
});

test("cuenta un almacén viendo solo lo que se guarda en él", async ({
  page,
}) => {
  const posts = await open(page, 360);
  await page.getByRole("link", { name: "Congelador 1" }).click();
  await page.getByRole("link", { name: "Contar este almacén" }).click();
  await page.getByRole("button", { name: "Empezar a contar" }).click();
  await expect(page.getByText("Lomo alto de añojo")).toBeVisible();
  expect(posts).toEqual([{ warehouseId: "w2", mode: "DISTRIBUTE" }]);
  await expect(page.getByRole("region", { name: "Pescado" })).toBeVisible();
  await expect(page.getByText("Arroz bomba")).toBeHidden();
  await expect(page.getByText("1 de 3", { exact: true })).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("contar-360.png"),
    fullPage: true,
  });

  // Lo de otro sitio sale al buscarlo o al pedirlo.
  await page.getByLabel("Buscar artículo", { exact: true }).fill("arroz");
  await expect(page.getByText("Arroz bomba")).toBeVisible();
  await page.getByRole("button", { name: "Borrar búsqueda" }).click();
  await page
    .getByRole("button", { name: /lo que se guarda en otro sitio \(1\)/ })
    .click();
  await expect(page.getByText("Arroz bomba")).toBeVisible();
});

test("tocar un artículo abre su recuento y al guardar o cerrar sigue en el inventario", async ({
  page,
}) => {
  await open(page, 360, [{ ...INVENTORY, _count: { items: 5 } }]);
  await page.getByRole("link", { name: "Congelador 1" }).click();
  await page.getByRole("link", { name: /Lomo alto/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Lomo alto de añojo")).toBeVisible();
  await dialog.getByRole("button", { name: "Cerrar" }).last().click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Reparto Congelador 1" }),
  ).toBeVisible();
  await expect(page.getByText("Merluza")).toBeVisible();
  await expect(page).toHaveURL(/dashboard\/warehouse/);

  // Guardar también deja en el inventario.
  await page.getByText("Merluza").click();
  await dialog.getByRole("textbox").first().fill("5");
  await page.waitForTimeout(400);
  await page.screenshot({ path: test.info().outputPath("recuento-360.png") });
  await dialog.getByRole("button", { name: "Apuntar recuento" }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("heading", { name: "Reparto Congelador 1" }),
  ).toBeVisible();

  // Al salir del inventario no se vuelve a abrir solo.
  await page
    .getByRole("main")
    .getByRole("button", { name: "Inventarios" })
    .click();
  await expect(
    page.getByRole("button", { name: "Contar Cava 1" }),
  ).toBeVisible();
});

test("sin inventario abierto, lo empieza y abre el artículo tocado", async ({
  page,
}) => {
  const posts = await open(page, 360);
  await page.getByRole("link", { name: "Congelador 1" }).click();
  await page.getByRole("link", { name: /Lomo alto/ }).click();
  await page.getByRole("button", { name: "Empezar a contar" }).click();
  await expect(
    page.getByRole("dialog").getByText("Lomo alto de añojo"),
  ).toBeVisible();
  expect(posts).toHaveLength(1);
});

test("la lista guía el orden y explica el primer recuento sin elegir tipo", async ({
  page,
}) => {
  const posts = await open(page, 360, [], "inventarios");
  await expect(page.getByText("Antes quedan 2 por contar")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("guia-360.png") });
  await page.getByRole("button", { name: "Contar Almacén General" }).click();
  await expect(
    page.getByText(/Aún no has contado Cava 1, Congelador 1/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Cancelar" }).click();

  await page.getByRole("button", { name: "Contar Congelador 1" }).click();
  // 146,79 en General y nada aquí: el ejemplo cuenta la mitad.
  const row = page.getByRole("row", { name: /Almacén General/ });
  await expect(row).toContainText("146,79 kilos");
  await expect(row).toContainText("73,79 kilos");
  await page.screenshot({ path: test.info().outputPath("empezar-360.png") });
  await page.getByRole("button", { name: "Ya lo había contado antes" }).click();
  await expect(page.getByText(/Los demás almacenes no cambian/)).toBeVisible();
  await page.getByRole("button", { name: "Empezar a contar" }).click();
  await expect(page.getByText("Merluza")).toBeVisible();
  expect(posts).toEqual([{ warehouseId: "w2", mode: "ADJUST" }]);
});

test("quita varios artículos del almacén y dice dónde van", async ({
  page,
}) => {
  const posts = await open(page, 360, [{ ...INVENTORY, _count: { items: 5 } }], "inventarios");
  await page.getByRole("button", { name: "Seguir contando Congelador 1" }).click();
  await page.getByRole("button", { name: "Quitar lo que no va aquí" }).click();
  const move = page.getByRole("button", { name: /No se guardan? aquí/ });
  await expect(move).toBeDisabled();
  await page.getByRole("checkbox", { name: "Merluza" }).check();
  await page.getByRole("checkbox", { name: "Paletilla de cabrito" }).check();
  await page.screenshot({ path: test.info().outputPath("marcar-360.png") });
  await move.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radio", { name: "Congelador 1", exact: true })).toHaveCount(0);
  await dialog.getByRole("radio", { name: "Cava 1" }).check();
  await expect(dialog.getByText(/se resta de Cava 1/)).toBeVisible();
  await dialog.getByRole("radio", { name: /No lo sé todavía/ }).check();
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath("sitio-360.png") });
  await dialog.getByRole("button", { name: "Guardar" }).click();
  await expect(dialog).toBeHidden();
  expect(posts).toEqual([
    { productIds: ["a5", "a3"], warehouseId: null, leftover: "KEEP" },
  ]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflow).toBe(false);
});

test("avisa al cerrar de lo que está en negativo y deja apuntarlo a 0", async ({
  page,
}) => {
  const posts = await open(page, 360, [{ ...INVENTORY, _count: { items: 5 } }], "inventarios");
  await page.getByRole("button", { name: "Seguir contando Congelador 1" }).click();
  await page.getByRole("button", { name: "Cerrar inventario" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Queda 1 por aclarar")).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath("aviso-360.png") });
  await dialog.getByRole("button", { name: "Contar los que faltan" }).click();
  await expect(page.getByText("Merluza")).toBeHidden();
  await page.getByRole("button", { name: /Paletilla/ }).click();
  await expect(
    dialog.getByText("Han salido 18 kilos que no constaban aquí"),
  ).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: test.info().outputPath("negativo-360.png") });
  await dialog.getByRole("button", { name: "No queda nada" }).click();
  await expect.poll(() => posts).toEqual([{ loose: 0, state: "RAW" }]);
});

for (const width of [360, 1280]) {
  test(`desde el recuento de un artículo dice que no se guarda aquí (${width} px)`, async ({
    page,
  }) => {
    const posts = await open(page, width, [{ ...INVENTORY, _count: { items: 5 } }], "inventarios");
    await page.getByRole("button", { name: "Seguir contando Congelador 1" }).click();
    await page.getByRole("button", { name: /Paletilla/ }).click();
    const dialog = page.getByRole("dialog");
    const move = dialog.getByRole("button", { name: "No se guarda aquí" });
    await expect(move).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: test.info().outputPath(`no-aqui-${width}.png`) });

    // Con algo escrito se está contando: solo queda apuntarlo.
    await dialog.getByRole("textbox").first().fill("5");
    await expect(move).toBeHidden();
    await dialog.getByRole("textbox").first().fill("");

    // Cancelar vuelve al recuento del mismo artículo.
    await move.click();
    await expect(dialog.getByText("¿Dónde se guarda?")).toBeVisible();
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await expect(dialog.getByRole("button", { name: "Apuntar recuento" })).toBeVisible();

    await move.click();
    await dialog.getByRole("radio", { name: "Almacén General", exact: true }).check();
    await page.waitForTimeout(300);
    await page.screenshot({ path: test.info().outputPath(`elegir-${width}.png`) });
    await dialog.getByRole("button", { name: "Guardar" }).click();
    await expect(dialog).toBeHidden();
    expect(posts).toEqual([
      { productIds: ["a5"], warehouseId: "w1", leftover: "KEEP" },
    ]);
  });
}

test("lo que se guarda en otro almacén no ofrece «No se guarda aquí»", async ({
  page,
}) => {
  await open(page, 360, [{ ...INVENTORY, _count: { items: 5 } }], "inventarios");
  await page.getByRole("button", { name: "Seguir contando Congelador 1" }).click();
  await page.getByLabel("Buscar artículo", { exact: true }).fill("arroz");
  await page.getByRole("button", { name: /Arroz bomba/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Apuntar recuento" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "No se guarda aquí" })).toHaveCount(0);
});
