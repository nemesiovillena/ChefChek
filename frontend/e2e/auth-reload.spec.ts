import { test, expect } from "@playwright/test";

/**
 * Regression: after login, a hard reload must restore the authenticated user
 * instead of redirecting back to /login, and navigating between modules via
 * the menu must not bounce back to /login either.
 *
 * The backend /auth/validate call is mocked with page.route so no real
 * backend is required. This isolates the frontend session-restoration logic.
 */
const MOCK_USER = {
  id: "u1",
  email: "auth@test.com",
  name: "Auth User",
  role: "ADMIN",
  tenantId: "t1",
};

async function seedSession(page: import("@playwright/test").Page) {
  // Session keys live in localStorage (not sessionStorage) since the mobile
  // tab-suspension fix: seed the same storage the app actually reads.
  await page.evaluate((u) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "authtest");
    localStorage.setItem("user", JSON.stringify(u));
    localStorage.setItem("tenant_id", u.tenantId);
  }, MOCK_USER);
}

test.beforeEach(async ({ page }) => {
  // Mock validate to return the persisted user (simulates a valid backend session).
  await page.route("**/api/v1/auth/validate", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data: { user: MOCK_USER, isValid: true },
        message: "Session is valid",
      }),
    }),
  );
  // Swallow other backend API calls (no backend running) so they don't 401.
  await page.route("**/api/v1/**", (route) => {
    if (route.request().url().includes("/auth/validate")) {
      return route.fallback();
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ success: true, data: [] }),
    });
  });
});

test("hard reload to /dashboard keeps the session", async ({ page }) => {
  await page.goto("/login");
  await seedSession(page);

  // Hard navigation (full reload) to a protected route.
  await page.goto("/dashboard");

  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page).not.toHaveURL(/\/login/);
});

test("menu navigation keeps the session", async ({ page }) => {
  // The generic beforeEach catch-all fulfills every endpoint with
  // `data: []`, including the module-activation catalog — the layout reads
  // that as "no modules enabled" and correctly (by design) bounces back to
  // /dashboard when navigating to a disabled module's route. Mock it with
  // "recipes" enabled so this test can actually reach it.
  await page.route("**/api/v1/modules", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data: [
          {
            id: "recipes",
            name: "Recetas",
            description: "",
            dependencies: [],
            alwaysActive: false,
            enabled: true,
          },
        ],
      }),
    }),
  );

  await page.goto("/login");
  await seedSession(page);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard/);

  // The menu links are <Link> (client-side nav). Navigating to a module
  // must not bounce back to /login. On desktop, module links live inside
  // category dropdowns ("Cocina", "Almacén"...): the link only renders
  // after opening its group, so open "Cocina" first. The open menu is modal,
  // so the click goes to its own entry, not to the home card with the same link.
  await page.getByRole("button", { name: "Cocina" }).click();
  await page.getByRole("menuitem", { name: "Recetas" }).click();

  await expect(page).toHaveURL(/\/dashboard\/recipes/);
  await expect(page).not.toHaveURL(/\/login/);
});
