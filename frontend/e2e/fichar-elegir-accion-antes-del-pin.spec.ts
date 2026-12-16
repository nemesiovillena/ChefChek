import { test, expect, type Page } from "@playwright/test";

/**
 * Kiosco de fichaje con el backend simulado. Con dos o más acciones posibles
 * (salida o pausa) no se da ninguna por elegida: el PIN se envía solo al
 * completarse y una salida por error es un registro de jornada.
 */
const KIOSK_USER = {
  id: "kiosk",
  email: "cocina@test.com",
  name: "Cocina",
  role: "USER",
  tenantId: "t1",
  isSharedAccount: true,
};

const KIOSK = {
  readiness: { ready: true, missing: [] },
  pinLength: 4,
  allowBreaks: true,
  pinPublicKey: "",
  centers: [{ id: "c1", name: "Restaurante", isDefault: true }],
  center: { id: "c1", name: "Restaurante" },
  legalTexts: [],
  employees: [
    {
      id: "e1",
      name: "Ana Prueba",
      hasPin: true,
      credentialType: "PIN",
      status: "IN",
      allowedTypes: ["OUT", "BREAK_START"],
    },
    {
      id: "e2",
      name: "Luis Prueba",
      hasPin: true,
      credentialType: "PIN",
      status: "OUT",
      allowedTypes: ["IN"],
    },
  ],
};

async function openKiosk(page: Page, punches: unknown[]) {
  await page.route("**/api/v1/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const ok = (data: unknown) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ success: true, data }),
      });

    if (path.endsWith("/auth/validate")) {
      return ok({ user: KIOSK_USER, isValid: true });
    }
    if (path.endsWith("/check-in/kiosk")) {
      return ok(KIOSK);
    }
    if (path.endsWith("/check-in/punches") && request.method() === "POST") {
      const body = request.postDataJSON() as { type: string };
      punches.push(body);
      return ok({ id: "p1", type: body.type, occurredAt: new Date().toISOString() });
    }
    return ok([]);
  });

  await page.addInitScript((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "fichartest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, KIOSK_USER);
  await page.goto("/fichar");
}

const digit = (page: Page, value: string) =>
  page.getByRole("button", { name: value, exact: true });

test("con salida o pausa posibles, el teclado espera a que se elija la acción", async ({
  page,
}) => {
  const punches: unknown[] = [];
  await openKiosk(page, punches);
  await page.getByRole("button", { name: /Ana Prueba/ }).click();

  await expect(page.getByText("Elige qué vas a fichar y después teclea tu PIN.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Fichar salida" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: "Empezar pausa" })).toHaveAttribute("aria-pressed", "false");
  await expect(digit(page, "1")).toBeDisabled();

  await page.getByRole("button", { name: "Empezar pausa" }).click();
  await expect(digit(page, "1")).toBeEnabled();
  for (const value of ["1", "2", "3", "4"]) await digit(page, value).click();

  await expect.poll(() => punches.length).toBe(1);
  expect(punches[0]).toMatchObject({ type: "BREAK_START", employeeId: "e1" });
});

test("con una sola acción posible, viene elegida y basta el PIN", async ({ page }) => {
  await openKiosk(page, []);
  await page.getByRole("button", { name: /Luis Prueba/ }).click();

  await expect(page.getByRole("button", { name: "Fichar entrada" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/Elige qué vas a fichar/)).toBeHidden();
  await expect(digit(page, "1")).toBeEnabled();
});
