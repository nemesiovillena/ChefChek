import { ChecklistRunService } from "./checklist-run.service";

const at = (iso: string) => new Date(iso);

describe("ChecklistRunService — hojas de hoy con tareas mal", () => {
  let prisma: any;
  let service: ChecklistRunService;

  beforeEach(() => {
    prisma = {
      checklistRun: {
        findMany: jest.fn(async () => [
          {
            id: "r1",
            status: "OPEN",
            closedAt: null,
            template: { frequency: "DAILY" },
          },
          {
            id: "r2",
            status: "OPEN",
            closedAt: null,
            template: { frequency: "DAILY" },
          },
        ]),
      },
      checklistEntry: {
        groupBy: jest.fn(async () => []),
        findMany: jest.fn(async () => [
          // r1: «mal» corregido después a «bien» → ya no cuenta.
          {
            runId: "r1",
            itemId: "a",
            recordedAt: at("2026-12-08T09:00:00Z"),
            outcome: "BAD",
            withinRange: null,
          },
          {
            runId: "r1",
            itemId: "a",
            recordedAt: at("2026-12-08T10:00:00Z"),
            outcome: "OK",
            withinRange: null,
          },
          // r2: una tarea «mal» y una medida fuera de rango.
          {
            runId: "r2",
            itemId: "b",
            recordedAt: at("2026-12-08T09:00:00Z"),
            outcome: "BAD",
            withinRange: null,
          },
          {
            runId: "r2",
            itemId: "c",
            recordedAt: at("2026-12-08T09:00:00Z"),
            outcome: null,
            withinRange: false,
          },
          {
            runId: "r2",
            itemId: "d",
            recordedAt: at("2026-12-08T09:00:00Z"),
            outcome: "DONE",
            withinRange: null,
          },
        ]),
      },
    };
    const closureCalendar = {
      load: jest.fn(async () => ({ closedWeekdays: [], exceptions: [] })),
    };
    service = new ChecklistRunService(prisma, closureCalendar as any);
  });

  it("cuenta por hoja las tareas cuya marca vigente es «mal» o fuera de rango", async () => {
    const runs = await service.listCurrentRuns(
      "t1",
      "SICTED" as any,
      at("2026-12-08T12:00:00Z"),
    );
    const byId = Object.fromEntries(
      runs.map((r: any) => [r.id, r.issuesCount]),
    );
    expect(byId).toEqual({ r1: 0, r2: 2 });
  });
});
