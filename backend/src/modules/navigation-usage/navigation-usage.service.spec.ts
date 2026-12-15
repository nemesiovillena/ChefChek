import {
  NAV_HREF_PATTERN,
  NavigationUsageService,
} from "./navigation-usage.service";

describe("NavigationUsageService", () => {
  const now = new Date("2026-12-15T18:30:00Z");
  let prisma: any;
  let service: NavigationUsageService;

  beforeEach(() => {
    prisma = {
      navigationUsage: {
        upsert: jest.fn(async () => ({})),
        groupBy: jest.fn(async () => [
          { href: "/dashboard/sicted", _sum: { count: 40 } },
          { href: "/dashboard/etiquetado", _sum: { count: 12 } },
        ]),
      },
    };
    service = new NavigationUsageService(prisma);
  });

  it("agrupa las cuentas compartidas aparte, sea cual sea su rol", () => {
    expect(
      NavigationUsageService.audienceOf({
        role: "USER",
        isSharedAccount: true,
      }),
    ).toBe("SHARED");
    expect(
      NavigationUsageService.audienceOf({
        role: "USER",
        isSharedAccount: false,
      }),
    ).toBe("USER");
    expect(NavigationUsageService.audienceOf({ role: "ADMIN" })).toBe("ADMIN");
  });

  it("suma una apertura en el día, sin guardar quién la hizo", async () => {
    await service.record("t1", { role: "USER" }, "/dashboard/sicted", now);
    const args = prisma.navigationUsage.upsert.mock.calls[0][0];
    const day = new Date("2026-12-15T00:00:00Z");
    expect(args.where.tenantId_audience_href_day).toEqual({
      tenantId: "t1",
      audience: "USER",
      href: "/dashboard/sicted",
      day,
    });
    expect(args.create).toEqual({
      tenantId: "t1",
      audience: "USER",
      href: "/dashboard/sicted",
      day,
      count: 1,
    });
    expect(args.update).toEqual({ count: { increment: 1 } });
    expect(JSON.stringify(args)).not.toMatch(/userId/);
  });

  it("ordena con los últimos 30 días sin contar hoy", async () => {
    const top = await service.top(
      "t1",
      { role: "USER", isSharedAccount: true },
      now,
    );
    const args = prisma.navigationUsage.groupBy.mock.calls[0][0];
    expect(args.where).toEqual({
      tenantId: "t1",
      audience: "SHARED",
      day: {
        gte: new Date("2026-11-15T00:00:00Z"),
        lt: new Date("2026-12-15T00:00:00Z"),
      },
    });
    expect(top).toEqual([
      { href: "/dashboard/sicted", count: 40 },
      { href: "/dashboard/etiquetado", count: 12 },
    ]);
  });

  it("solo acepta rutas del panel", () => {
    expect(NAV_HREF_PATTERN.test("/dashboard")).toBe(true);
    expect(NAV_HREF_PATTERN.test("/dashboard/appcc/caducidades")).toBe(true);
    expect(NAV_HREF_PATTERN.test("/fichar")).toBe(true);
    expect(NAV_HREF_PATTERN.test("/login")).toBe(false);
    expect(NAV_HREF_PATTERN.test("/dashboard/../admin")).toBe(false);
    expect(NAV_HREF_PATTERN.test("https://x.com/dashboard")).toBe(false);
  });
});
