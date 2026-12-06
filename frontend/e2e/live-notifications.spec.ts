import { test, expect, type WebSocketRoute } from "@playwright/test";

/**
 * Regression: after a hard reload, the bell must pick up live notifications.
 * The live event only triggers a reload of GET /alerts, which is the single
 * source of what each user sees in the bell.
 *
 * Both the API and the Socket.IO server are mocked: no backend is required.
 */
const USER = {
  id: "u1",
  email: "bell@test.com",
  name: "Bell User",
  role: "ADMIN",
  tenantId: "t1",
};
const NAMESPACE = "/api/v1/ws";

function alert(id: string, title: string) {
  return {
    id,
    type: "INFO",
    title,
    message: `${title} (detalle)`,
    createdAt: new Date().toISOString(),
    tenantId: USER.tenantId,
    read: false,
  };
}

test("live notifications refresh the bell from the server list", async ({
  page,
}) => {
  let alerts = [alert("a1", "Aviso inicial")];
  let alertRequests = 0;
  let socket: WebSocketRoute | undefined;

  await page.route("**/api/v1/**", (route) => {
    const { pathname } = new URL(route.request().url());
    let data: unknown = [];
    if (pathname.endsWith("/auth/validate")) {
      data = { user: USER, isValid: true };
    } else if (pathname.endsWith("/backups/server-status")) {
      data = {
        state: "OK",
        checkedAt: new Date().toISOString(),
        lastGoodAt: null,
      };
    } else if (pathname.endsWith("/v1/backup-destinations")) {
      data = {
        regions: [],
        key: { recipient: null, confirmedAt: null, pending: false },
        bunny: null,
        googleDrive: null,
        googleDriveAvailable: false,
        running: false,
        uploads: [],
      };
    } else if (pathname.endsWith("/v1/alerts")) {
      alertRequests += 1;
      data = alerts;
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ success: true, data }),
    });
  });
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    ws.onMessage((message) => {
      // Socket.IO: "40" joins the namespace and the server confirms it.
      if (String(message).startsWith(`40${NAMESPACE}`)) {
        ws.send(`40${NAMESPACE},{"sid":"s1"}`);
        socket = ws;
      }
    });
    ws.send(
      '0{"sid":"e1","upgrades":[],"pingInterval":25000,"pingTimeout":20000,"maxPayload":1000000}',
    );
  });

  await page.goto("/login");
  await page.evaluate((user) => {
    localStorage.setItem("session_id", "sess-1");
    localStorage.setItem("tenant_slug", "belltest");
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("tenant_id", user.tenantId);
  }, USER);
  // Hard load: the bell mounts before the socket exists.
  await page.goto("/dashboard/backups");

  const bell = page.getByRole("button", { name: /^Notificaciones/ });
  await expect(bell).toHaveAccessibleName(/1 sin leer/);
  await expect.poll(() => socket !== undefined).toBe(true);
  await page.waitForLoadState("networkidle");
  const requestsBefore = alertRequests;

  // A burst triggers a single reload, and only the server list is shown.
  alerts = [alert("a2", "Aviso nuevo"), ...alerts];
  for (const id of ["e1", "e2", "e3"]) {
    const event = ["notification", alert(id, "Contenido del evento")];
    socket!.send(`42${NAMESPACE},${JSON.stringify(event)}`);
  }

  await expect(bell).toHaveAccessibleName(/2 sin leer/);
  expect(alertRequests - requestsBefore).toBe(1);
  await bell.click();
  await expect(page.getByText("Aviso nuevo", { exact: true })).toBeVisible();
  await expect(page.getByText("Contenido del evento")).toHaveCount(0);
});
