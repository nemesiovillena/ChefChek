import { classifyPushError } from "./services/push-sender.service";
import {
  TeamOverview,
  buildPersonalAlerts,
  composeMessage,
} from "./utils/personal-alerts.util";
import { isAllowedPushEndpoint } from "./utils/push-endpoint.util";

describe("isAllowedPushEndpoint", () => {
  it("admite los servicios push de los navegadores", () => {
    for (const url of [
      "https://web.push.apple.com/abc",
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ]) {
      expect(isAllowedPushEndpoint(url)).toBe(true);
    }
  });

  it("rechaza cualquier otro destino", () => {
    for (const url of [
      "http://web.push.apple.com/abc",
      "https://localhost/abc",
      "https://169.254.169.254/latest",
      "https://push.apple.com.example.com/abc",
      "https://evilpush.apple.com/abc",
      "https://fcm.googleapis.com.example.com/",
      "https://web.push.apple.com:8443/abc",
      "https://user:pass@web.push.apple.com/abc",
      "https://example.com/?x=web.push.apple.com",
      "no es una url",
      `https://web.push.apple.com/${"a".repeat(2048)}`,
    ]) {
      expect(isAllowedPushEndpoint(url)).toBe(false);
    }
  });
});

describe("classifyPushError", () => {
  it("distingue el dispositivo que ya no existe, el fallo temporal y el definitivo", () => {
    expect(classifyPushError({ statusCode: 410 }).status).toBe("GONE");
    expect(classifyPushError({ statusCode: 404 }).status).toBe("GONE");
    expect(classifyPushError({ statusCode: 503 })).toEqual({
      status: "RETRY",
      retryAfterSeconds: null,
    });
    expect(
      classifyPushError({ statusCode: 429, headers: { "retry-after": "900" } }),
    ).toEqual({ status: "RETRY", retryAfterSeconds: 900 });
    expect(classifyPushError({ statusCode: 403 }).status).toBe("FAILED");
  });

  it("sin respuesta el resultado es incierto: no se reintenta", () => {
    expect(classifyPushError(new Error("socket hang up")).status).toBe(
      "UNKNOWN",
    );
  });
});

describe("buildPersonalAlerts", () => {
  const NOW = new Date("2026-11-20T12:00:00Z");
  const incident = (type: string, extra = {}) => ({
    key: `K:${type}`,
    type,
    employeeId: "e1",
    employeeName: "Ana Demo",
    since: NOW,
    plannedStart: "12:00",
    plannedEnd: "16:00",
    pendingCorrection: false,
    ...extra,
  });
  const overview = (data: object) =>
    ({
      current: [],
      toFix: [],
      requests: [],
      reviewPunches: [],
      unpublishedWeeks: [],
      ...data,
    }) as unknown as TeamOverview;
  const build = (data: object, now = NOW) =>
    buildPersonalAlerts(overview(data), now);

  it("avisa de la entrada y la salida que faltan, no del retraso ni del descanso", () => {
    const alerts = build({
      current: [
        incident("SIN_ENTRADA"),
        incident("SALIDA_PENDIENTE"),
        incident("RETRASO"),
        incident("DESCANSO_SIN_FICHAR"),
      ],
      toFix: [incident("SIN_ENTRADA")],
    });
    expect(alerts.map((alert) => [alert.category, alert.text])).toEqual([
      ["entry", "Ana Demo no ha fichado la entrada (turno 12:00–16:00)"],
      [
        "exit",
        "Ana Demo sigue con la jornada abierta (su turno acababa a las 16:00)",
      ],
    ]);
  });

  it("no avisa si ya se ha pedido la corrección", () => {
    expect(
      build({
        current: [incident("SIN_ENTRADA", { pendingCorrection: true })],
      }),
    ).toEqual([]);
  });

  it("dos personas con la misma clave son dos hechos", () => {
    const keys = build({
      current: [
        incident("SIN_ENTRADA"),
        incident("SIN_ENTRADA", { employeeId: "e2" }),
      ],
    }).map((alert) => alert.key);
    expect(new Set(keys).size).toBe(2);
  });

  it("la solicitud y el fichaje a revisar no llevan el motivo", () => {
    const alerts = build({
      requests: [
        {
          id: "a1",
          employeeName: "Ana Demo",
          createdAt: NOW,
          reason: "Cita médica",
        },
      ],
      reviewPunches: [
        {
          id: "p1",
          employeeName: "Ana Demo",
          receivedAt: NOW,
          reviewReason: "FUERA_DE_ZONA",
        },
      ],
    });
    expect(alerts).toHaveLength(2);
    expect(JSON.stringify(alerts)).not.toMatch(/médica|ZONA/);
  });

  describe("turnos sin publicar", () => {
    const week = {
      locationId: "c1",
      locationName: "Centro",
      timezone: "Europe/Madrid",
      weekStart: "2026-11-23",
      isCurrentWeek: false,
    };
    const ids = (iso: string, extra = {}) =>
      build({ unpublishedWeeks: [{ ...week, ...extra }] }, new Date(iso)).map(
        (alert) => alert.key.split(":").pop(),
      );

    it("recuerda el sábado a las 12:00 y el domingo a las 18:00, hora del centro", () => {
      expect(ids("2026-11-21T10:59:00Z")).toEqual([]);
      expect(ids("2026-11-21T11:00:00Z")).toEqual(["SABADO"]);
      expect(ids("2026-11-22T16:59:00Z")).toEqual(["SABADO"]);
      expect(ids("2026-11-22T17:00:00Z")).toEqual(["SABADO", "DOMINGO"]);
    });

    it("la hora es la local también el fin de semana del cambio de hora", () => {
      const change = { weekStart: "2026-10-26" };
      expect(ids("2026-10-24T09:59:00Z", change)).toEqual([]);
      expect(ids("2026-10-24T10:00:00Z", change)).toEqual(["SABADO"]);
      expect(ids("2026-10-25T17:00:00Z", change)).toEqual([
        "SABADO",
        "DOMINGO",
      ]);
    });

    it("la semana actual no manda avisos", () => {
      expect(ids("2026-11-22T17:00:00Z", { isCurrentWeek: true })).toEqual([]);
    });
  });
});

describe("composeMessage", () => {
  const alert = (text: string, url = "/dashboard/check-in") => ({
    key: text,
    category: "entry" as const,
    since: new Date(),
    text,
    url,
  });

  it("agrupa en un aviso y resume los que no caben", () => {
    expect(
      composeMessage(["A", "B", "C", "D", "E"].map((t) => alert(t))),
    ).toEqual({
      title: "5 avisos de personal",
      body: "A\nB\nC\ny 2 más",
      url: "/dashboard/check-in",
    });
  });

  it("uno solo abre su pantalla; si llevan a sitios distintos, la lista", () => {
    const planner = alert("Turnos", "/dashboard/turnos/planificador?dia=x");
    expect(composeMessage([planner])).toMatchObject({
      title: "Aviso de personal",
      url: planner.url,
    });
    expect(composeMessage([planner, alert("A")]).url).toBe(
      "/dashboard/check-in",
    );
  });
});
