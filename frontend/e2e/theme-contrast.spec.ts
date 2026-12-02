import { test, expect, type Locator, type Page } from "@playwright/test";

/**
 * El tema de la app (clase .dark) no depende del tema del sistema operativo.
 * Con el backend simulado se comprueba que los desplegables nativos y los
 * botones sobre la foto de la receta se leen en todas las combinaciones.
 */
const USER = {
  id: "u1",
  email: "cocina@test.com",
  name: "Cocina",
  role: "ADMIN",
  tenantId: "t1",
  isSharedAccount: true,
};

const RUN = {
  id: "run1",
  templateId: "tpl1",
  periodKey: "2026-W49",
  periodStart: "2026-11-30T12:00:00.000Z",
  status: "OPEN",
  snapshot: {
    templateName: "Cocina Limpieza Semanal",
    version: 1,
    mode: "EXECUTION",
    requiresSupervisor: false,
    items: [
      {
        id: "i1",
        label: "Campana limpia",
        isRequired: true,
        expectedRangeMin: null,
        expectedRangeMax: null,
      },
    ],
  },
  supervisedAt: null,
  supervisedByUserId: null,
  supervisorName: null,
  supervisorNote: null,
  closedAt: null,
  template: {
    id: "tpl1",
    name: "Cocina Limpieza Semanal",
    area: "Cocina",
    mode: "EXECUTION",
    frequency: "WEEKLY",
  },
};

const RECIPE = {
  id: "r1",
  name: "Receta de prueba",
  portions: 1,
  totalCost: 0,
  isActive: true,
  isPublic: false,
  ingredients: [],
  subRecipes: [],
  categories: [],
  allergens: [],
  createdAt: "2026-11-30T12:00:00.000Z",
  updatedAt: "2026-11-30T12:00:00.000Z",
};

async function openPage(page: Page, url: string, theme: "dark" | "light") {
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const ok = (data: unknown) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data }),
      });

    if (path.endsWith("/auth/validate")) {
      return ok({ user: USER, isValid: true });
    }
    // Sin catálogo de módulos el layout no redirige: no es lo que se prueba.
    if (path.includes("/modules") || path.includes("/section")) {
      return route.fulfill({ status: 503, body: "" });
    }
    if (path.endsWith("/performers")) {
      return ok([{ id: "p1", name: "Ana Prueba" }]);
    }
    if (path.endsWith("/checklists/runs/today")) {
      return ok([{ ...RUN, entriesCount: 0 }]);
    }
    if (path.endsWith("/checklists/runs/run1")) {
      return ok({ ...RUN, entries: [], currentByItem: {} });
    }
    if (path.endsWith("/recipes/r1")) {
      return ok(RECIPE);
    }
    return ok([]);
  });

  await page.addInitScript(
    ({ user, theme }) => {
      localStorage.setItem("session_id", "sess-1");
      localStorage.setItem("tenant_slug", "themetest");
      localStorage.setItem("user", JSON.stringify(user));
      localStorage.setItem("tenant_id", user.tenantId);
      localStorage.setItem("theme", theme);
    },
    { user: USER, theme },
  );
  await page.goto(url);
}

/**
 * Contraste WCAG entre el texto y el fondo propio del elemento. Un fondo
 * transparente en una <option> lo rellena el navegador con el color de la
 * lista nativa (`Canvas`), así que se mide contra ese color; los fondos
 * semitransparentes de los botones se mezclan con la foto (`behind`).
 */
function contrast(target: Locator, behind = "Canvas") {
  return target.evaluate((el, behindColor) => {
    const style = getComputedStyle(el);
    const probe = document.createElement("span");
    probe.style.color = behindColor;
    el.parentElement!.closest("div")!.append(probe);
    probe.style.colorScheme = style.colorScheme;
    const backdrop = getComputedStyle(probe).color;
    probe.remove();

    const ctx = document.createElement("canvas").getContext("2d")!;
    const paint = (...colors: string[]) => {
      ctx.clearRect(0, 0, 1, 1);
      for (const color of colors) {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data)
        .slice(0, 3)
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const bg = paint(backdrop, style.backgroundColor);
    const fg = paint(backdrop, style.backgroundColor, style.color);
    return (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05);
  }, behind);
}

for (const theme of ["dark", "light"] as const) {
  for (const system of ["dark", "light"] as const) {
    test(`SICTED: los nombres se leen con la app en ${theme} y el sistema en ${system}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: system });
      await openPage(page, "/dashboard/sicted/hoy", theme);
      await page
        .getByRole("button", { name: /Cocina Limpieza Semanal/ })
        .click();

      const select = page.getByRole("combobox", { name: /Quién/ });
      const option = select.locator("option", { hasText: "Ana Prueba" });
      await expect(option).toBeAttached();
      expect(await contrast(option)).toBeGreaterThanOrEqual(4.5);
      await expect(select).toHaveCSS("color-scheme", theme);
    });
  }

  for (const system of ["dark", "light"] as const) {
    test(`los campos nativos siguen la app en ${theme} con el sistema en ${system}`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: system });
      await openPage(page, "/dashboard/sicted/registros", theme);
      // Campos reales de la pantalla: un ajuste en línea pisaría la regla global.
      for (const selector of ["select", 'input[type="month"]']) {
        await expect(page.locator(selector).first()).toHaveCSS(
          "color-scheme",
          theme,
        );
      }

      // El resto de tipos, sin clases propias, para comprobar la regla global.
      for (const type of [
        "date",
        "datetime-local",
        "time",
        "month",
        "checkbox",
        "radio",
      ]) {
        const scheme = await page.evaluate((inputType) => {
          const input = document.createElement("input");
          input.type = inputType;
          document.body.append(input);
          const value = getComputedStyle(input).colorScheme;
          input.remove();
          return value;
        }, type);
        expect(scheme, type).toBe(theme);
      }
    });
  }

  test(`receta: los botones sobre la foto se ven con la app en ${theme}`, async ({
    page,
  }) => {
    await openPage(page, "/dashboard/recipes?recipe=r1", theme);
    const dialog = page.getByRole("dialog", { name: /Receta de prueba/ });
    for (const name of ["Imprimir receta", "Cerrar"]) {
      const button = dialog.getByRole("button", { name, exact: true });
      await expect(button).toBeVisible();
      // La foto puede ser clara u oscura: deben verse sobre ambas.
      for (const photo of ["black", "white"]) {
        expect(await contrast(button, photo)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
}
