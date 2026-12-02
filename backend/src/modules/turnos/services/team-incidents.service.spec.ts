import { GUARDS_METADATA } from "@nestjs/common/constants";
import { CheckInManagerGuard } from "../../check-in/guards/check-in-manager.guard";
import { ROLES_KEY } from "../../../guards/roles.guard";
import { IncidentsController } from "../incidents.controller";
import { TeamIncidentsService } from "./team-incidents.service";

const incident = (type: string, extra = {}) => ({
  type,
  ongoing: false,
  pendingCorrection: false,
  punchIds: [],
  ...extra,
});

const prismaWith = (reviewedKeys: string[] = []) => ({
  attendanceIncidentReview: {
    findMany: jest
      .fn()
      .mockResolvedValue(reviewedKeys.map((incidentKey) => ({ incidentKey }))),
    upsert: jest.fn().mockResolvedValue({}),
  },
});

const service = (
  incidents: unknown[],
  requests: unknown[] = [],
  reviewPunches: unknown[] = [],
  weeks: unknown[] = [],
  prisma = prismaWith(),
) =>
  new TeamIncidentsService(
    { forTeam: jest.fn().mockResolvedValue(incidents) } as any,
    { list: jest.fn().mockResolvedValue(requests) } as any,
    { listForReview: jest.fn().mockResolvedValue(reviewPunches) } as any,
    { forTenant: jest.fn().mockResolvedValue(weeks) } as any,
    prisma as any,
  );

const overview = (
  incidents: unknown[],
  requests: unknown[] = [],
  reviewPunches: unknown[] = [],
  weeks: unknown[] = [],
) => service(incidents, requests, reviewPunches, weeks).getOverview("t1");

describe("TeamIncidentsService", () => {
  it("separa lo que pasa ahora de lo que hay que corregir", async () => {
    const result = await overview([
      incident("SIN_ENTRADA", { ongoing: true }),
      incident("SALIDA_PENDIENTE"),
      incident("TRAMO_LARGO"),
    ]);
    expect(result.current.map((i) => i.type)).toEqual(["SIN_ENTRADA"]);
    expect(result.toFix.map((i) => i.type)).toEqual([
      "SALIDA_PENDIENTE",
      "TRAMO_LARGO",
    ]);
    expect(result.counts).toEqual({
      missingEntry: 1,
      missingExit: 1,
      other: 1,
      toApprove: 0,
      unpublishedWeeks: 0,
      late: 0,
      total: 3,
    });
  });

  it("el retraso solo se ve mientras dura y nunca suma", async () => {
    const result = await overview([
      incident("RETRASO", { ongoing: true }),
      incident("RETRASO"),
    ]);
    expect(result.current).toHaveLength(1);
    expect(result.toFix).toEqual([]);
    expect(result.counts).toMatchObject({ late: 1, total: 0 });
  });

  it("lo que ya tiene corrección pedida se ve, pero se cuenta una vez", async () => {
    const result = await overview(
      [incident("SALIDA_PENDIENTE", { pendingCorrection: true })],
      [{ id: "a1" }],
    );
    expect(result.toFix).toHaveLength(1);
    expect(result.counts).toMatchObject({
      missingExit: 0,
      toApprove: 1,
      total: 1,
    });
  });

  it("lo que se dio por bueno sale de la lista y no cuenta", async () => {
    const result = await service(
      [
        incident("TRAMO_LARGO", { employeeId: "e1", key: "LARGO:p1" }),
        incident("TRAMO_LARGO", { employeeId: "e2", key: "LARGO:p2" }),
      ],
      [],
      [],
      [],
      prismaWith(["e1:LARGO:p1"]),
    ).getOverview("t1");
    expect(result.toFix.map((i) => i.employeeId)).toEqual(["e2"]);
    expect(result.counts).toMatchObject({ other: 1, total: 1 });
  });

  it("dar por buena lo que está pasando ahora no la quita", async () => {
    const result = await service(
      [
        incident("SALIDA_PENDIENTE", {
          ongoing: true,
          employeeId: "e1",
          key: "SALIDA:p1:-",
        }),
      ],
      [],
      [],
      [],
      prismaWith(["e1:SALIDA:p1:-"]),
    ).getOverview("t1");
    expect(result.current).toHaveLength(1);
    expect(result.counts).toMatchObject({ missingExit: 1, total: 1 });
  });

  it("guarda como revisada una incidencia de la lista", async () => {
    const prisma = prismaWith();
    await service(
      [incident("TRAMO_LARGO", { employeeId: "e1", key: "LARGO:p1" })],
      [],
      [],
      [],
      prisma,
    ).markReviewed("t1", "u1", "e1", "LARGO:p1");
    expect(prisma.attendanceIncidentReview.upsert).toHaveBeenCalledWith({
      where: {
        tenantId_incidentKey: { tenantId: "t1", incidentKey: "e1:LARGO:p1" },
      },
      create: {
        tenantId: "t1",
        incidentKey: "e1:LARGO:p1",
        reviewedById: "u1",
      },
      update: {},
    });
  });

  it("no guarda lo que no está en «Por corregir»", async () => {
    const prisma = prismaWith();
    const svc = service(
      [
        incident("SALIDA_PENDIENTE", {
          ongoing: true,
          employeeId: "e1",
          key: "SALIDA:p1:-",
        }),
        incident("RETRASO", { employeeId: "e1", key: "ENTRADA:x" }),
      ],
      [],
      [],
      [],
      prisma,
    );
    await expect(
      svc.markReviewed("t1", "u1", "e1", "SALIDA:p1:-"),
    ).rejects.toThrow("ya no está en la lista");
    await expect(
      svc.markReviewed("t1", "u1", "e1", "ENTRADA:x"),
    ).rejects.toThrow();
    await expect(
      svc.markReviewed("t1", "u1", "e2", "LARGO:otra"),
    ).rejects.toThrow();
    expect(prisma.attendanceIncidentReview.upsert).not.toHaveBeenCalled();
  });

  it("cada semana sin publicar suma una", async () => {
    const result = await overview([], [], [], [{ weekStart: "2026-11-23" }]);
    expect(result.unpublishedWeeks).toHaveLength(1);
    expect(result.counts).toMatchObject({ unpublishedWeeks: 1, total: 1 });
  });

  it("no repite como secuencia un fichaje que ya está a revisar", async () => {
    const result = await overview(
      [incident("SECUENCIA", { punchIds: ["p1"] })],
      [],
      [{ id: "p1" }],
    );
    expect(result.toFix).toEqual([]);
    expect(result.counts).toMatchObject({ toApprove: 1, total: 1 });
  });
});

describe("IncidentsController", () => {
  it("exige rol de gerencia y cuenta personal", () => {
    expect(Reflect.getMetadata(ROLES_KEY, IncidentsController)).toEqual([
      "ADMIN",
      "GESTION",
    ]);
    expect(Reflect.getMetadata(GUARDS_METADATA, IncidentsController)).toContain(
      CheckInManagerGuard,
    );
  });
});
