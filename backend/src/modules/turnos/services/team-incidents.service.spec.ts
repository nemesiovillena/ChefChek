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

const overview = (
  incidents: unknown[],
  requests: unknown[] = [],
  reviewPunches: unknown[] = [],
  weeks: unknown[] = [],
) =>
  new TeamIncidentsService(
    { forTeam: jest.fn().mockResolvedValue(incidents) } as any,
    { list: jest.fn().mockResolvedValue(requests) } as any,
    { listForReview: jest.fn().mockResolvedValue(reviewPunches) } as any,
    { forTenant: jest.fn().mockResolvedValue(weeks) } as any,
  ).getOverview("t1");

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
