import {
  UnpublishedScheduleService,
  weeksToPublish,
} from "./unpublished-schedule.service";

const TZ = "Europe/Madrid";
const weeks = (iso: string) =>
  weeksToPublish(new Date(iso), TZ).map((week) => week.weekStart);

describe("weeksToPublish", () => {
  it("la semana siguiente se pide desde el sábado a las 12:00, hora local", () => {
    expect(weeks("2026-11-21T10:59:00Z")).toEqual(["2026-11-16"]);
    expect(weeks("2026-11-21T11:00:00Z")).toEqual(["2026-11-16", "2026-11-23"]);
    expect(weeks("2026-11-22T22:59:00Z")).toEqual(["2026-11-16", "2026-11-23"]);
  });

  it("el lunes pasa a ser la semana actual", () => {
    expect(weeksToPublish(new Date("2026-11-22T23:00:00Z"), TZ)).toEqual([
      { weekStart: "2026-11-23", isCurrentWeek: true },
    ]);
  });

  it("funciona en verano, con el cambio de hora y con el cambio de año", () => {
    expect(weeks("2026-10-24T09:59:00Z")).toHaveLength(1);
    expect(weeks("2026-10-24T10:00:00Z")).toHaveLength(2);
    expect(weeks("2026-10-25T17:00:00Z")).toEqual(["2026-10-19", "2026-10-26"]);
    expect(weeks("2027-01-02T11:00:00Z")).toEqual(["2026-12-28", "2027-01-04"]);
  });
});

describe("UnpublishedScheduleService", () => {
  const SATURDAY = new Date("2026-11-21T12:00:00Z");
  let prisma: any;
  let modules: any;
  let service: UnpublishedScheduleService;
  const row = (
    locationId: string,
    date: string,
    status: string,
    count: number,
  ) => ({
    locationId,
    date: new Date(`${date}T00:00:00Z`),
    status,
    _count: { _all: count },
  });

  beforeEach(() => {
    prisma = {
      location: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ id: "c1", name: "Centro", timezone: TZ }]),
      },
      shift: { groupBy: jest.fn().mockResolvedValue([]) },
    };
    modules = { isModuleEnabled: jest.fn().mockResolvedValue(true) };
    service = new UnpublishedScheduleService(prisma, modules);
  });

  it("sin turnos, faltan por publicar las dos semanas", async () => {
    expect(await service.forTenant("t1", SATURDAY)).toMatchObject([
      { weekStart: "2026-11-16", isCurrentWeek: true, draftShifts: 0 },
      { weekStart: "2026-11-23", isCurrentWeek: false, draftShifts: 0 },
    ]);
    expect(prisma.shift.groupBy.mock.calls[0][0].where.tenantId).toBe("t1");
  });

  it("una semana publicada entera no sale; con un borrador nuevo, sí", async () => {
    prisma.shift.groupBy.mockResolvedValue([
      row("c1", "2026-11-18", "PUBLISHED", 6),
      row("c1", "2026-11-29", "PUBLISHED", 5),
      row("c1", "2026-11-23", "DRAFT", 2),
    ]);
    expect(await service.forTenant("t1", SATURDAY)).toEqual([
      {
        locationId: "c1",
        locationName: "Centro",
        timezone: TZ,
        weekStart: "2026-11-23",
        isCurrentWeek: false,
        publishedShifts: 5,
        draftShifts: 2,
      },
    ]);
  });

  it("los turnos de un centro no cuentan para otro", async () => {
    prisma.location.findMany.mockResolvedValue([
      { id: "c1", name: "Uno", timezone: TZ },
      { id: "c2", name: "Dos", timezone: TZ },
    ]);
    prisma.shift.groupBy.mockResolvedValue([
      row("c1", "2026-11-18", "PUBLISHED", 1),
    ]);
    const result = await service.forTenant(
      "t1",
      new Date("2026-11-18T12:00:00Z"),
    );
    expect(result.map((week) => week.locationId)).toEqual(["c2"]);
  });

  it("sin el módulo Turnos no pide nada", async () => {
    modules.isModuleEnabled.mockResolvedValue(false);
    expect(await service.forTenant("t1", SATURDAY)).toEqual([]);
    expect(prisma.location.findMany).not.toHaveBeenCalled();
  });
});
