import { AttendanceIncidentsService } from "./attendance-incidents.service";

const TENANT = "t1";
const NOW = new Date("2026-11-20T12:00:00Z"); // viernes, 13:00 en Madrid
const day = (value: string) => new Date(`${value}T00:00:00Z`);

describe("AttendanceIncidentsService", () => {
  let prisma: any;
  let adjustments: any;
  let modules: any;
  let service: AttendanceIncidentsService;

  const employee = (id: string, hireDate: Date | null = null) => ({
    id,
    firstName: "Persona",
    lastName: id,
    hireDate,
    defaultLocation: { timezone: "Europe/Madrid" },
  });
  const shift = (employeeId: string, date = "2026-11-20") => ({
    employeeId,
    date: day(date),
    startTime: "11:30",
    endTime: "17:30",
  });

  beforeEach(() => {
    prisma = {
      employee: { findMany: jest.fn().mockResolvedValue([employee("e1")]) },
      shift: { findMany: jest.fn().mockResolvedValue([shift("e1")]) },
      absence: { findMany: jest.fn().mockResolvedValue([]) },
      timePunch: { findMany: jest.fn().mockResolvedValue([]) },
      timePunchAdjustment: { findMany: jest.fn().mockResolvedValue([]) },
      timePunchAdjustmentDecision: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };
    adjustments = { list: jest.fn().mockResolvedValue([]) };
    modules = { isModuleEnabled: jest.fn().mockResolvedValue(true) };
    service = new AttendanceIncidentsService(
      prisma,
      { get: jest.fn().mockResolvedValue({ exitAlertMinutes: 120 }) } as any,
      adjustments,
      modules,
    );
  });

  it("solo mira a quien está activo y ficha, y solo turnos publicados del tenant", async () => {
    const result = await service.forTeam(TENANT, NOW);
    expect(result).toMatchObject([
      {
        type: "SIN_ENTRADA",
        employeeId: "e1",
        employeeName: "Persona e1",
        pendingCorrection: false,
      },
    ]);
    expect(prisma.employee.findMany.mock.calls[0][0].where).toEqual({
      tenantId: TENANT,
      isActive: true,
      punchEnabled: true,
    });
    expect(prisma.shift.findMany.mock.calls[0][0].where).toMatchObject({
      tenantId: TENANT,
      status: "PUBLISHED",
    });
  });

  it("sin el módulo Turnos no lee turnos ni echa en falta entradas", async () => {
    modules.isModuleEnabled.mockResolvedValue(false);
    expect(await service.forTeam(TENANT, NOW)).toEqual([]);
    expect(prisma.shift.findMany).not.toHaveBeenCalled();
  });

  it("no mezcla los datos de una persona con los de otra", async () => {
    prisma.employee.findMany.mockResolvedValue([
      employee("e1"),
      employee("e2"),
    ]);
    prisma.shift.findMany.mockResolvedValue([shift("e1"), shift("e2")]);
    prisma.timePunch.findMany.mockResolvedValue([
      {
        id: "p1",
        employeeId: "e1",
        type: "IN",
        occurredAt: new Date("2026-11-20T10:30:00Z"),
      },
    ]);
    const result = await service.forTeam(TENANT, NOW);
    expect(result.map((i) => i.employeeId)).toEqual(["e2"]);
    expect(prisma.timePunch.findMany).toHaveBeenCalledTimes(1);
  });

  it("una ausencia aprobada de varios días cubre los intermedios", async () => {
    prisma.absence.findMany.mockResolvedValue([
      {
        employeeId: "e1",
        startDate: day("2026-11-19"),
        endDate: day("2026-11-21"),
        halfDay: false,
      },
    ]);
    expect(await service.forTeam(TENANT, NOW)).toEqual([]);
    expect(prisma.absence.findMany.mock.calls[0][0].where.status).toBe(
      "APPROVED",
    );
  });

  it("no informa de días anteriores al alta", async () => {
    prisma.employee.findMany.mockResolvedValue([
      employee("e1", day("2026-11-20")),
    ]);
    prisma.shift.findMany.mockResolvedValue([
      shift("e1", "2026-11-19"),
      shift("e1"),
    ]);
    const result = await service.forTeam(TENANT, NOW);
    expect(result.map((i) => i.date)).toEqual(["2026-11-20"]);
  });

  it("marca la incidencia que ya tiene una corrección pedida", async () => {
    adjustments.list.mockResolvedValue([
      {
        employeeId: "e1",
        targetPunchId: null,
        occurredAt: new Date("2026-11-20T10:30:00Z"),
      },
    ]);
    const [incident] = await service.forTeam(TENANT, NOW);
    expect(incident.pendingCorrection).toBe(true);
    expect(adjustments.list).toHaveBeenCalledWith(TENANT, {
      onlyPending: true,
    });
  });

  it("lleva los fichajes de la incidencia y la zona horaria, sin los de otros días", async () => {
    const arrival = new Date("2026-11-20T10:50:00Z"); // 11:50 en Madrid
    prisma.timePunch.findMany.mockResolvedValue([
      {
        id: "p0",
        employeeId: "e1",
        type: "OUT",
        occurredAt: new Date("2026-11-19T16:00:00Z"),
      },
      { id: "p1", employeeId: "e1", type: "IN", occurredAt: arrival },
    ]);
    const [incident] = await service.forTeam(TENANT, NOW);
    expect(incident.type).toBe("RETRASO");
    expect(incident.timezone).toBe("Europe/Madrid");
    expect(incident.punches).toEqual([{ type: "IN", occurredAt: arrival }]);
  });
});
