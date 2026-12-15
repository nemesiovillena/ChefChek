import { ChecklistRunService } from "./checklist-run.service";

/**
 * Trazabilidad de las mediciones: si se guardó el valor habitual con el que
 * viene rellena la hoja diaria o si lo escribió quien registra.
 */
describe("ChecklistRunService: medición con el valor habitual sin cambiar", () => {
  let prisma: any;
  let service: ChecklistRunService;

  function setup(mode: "MEASUREMENT" | "EXECUTION") {
    prisma = {
      user: {
        findFirst: jest.fn(async () => ({
          id: "juan",
          name: "Juan",
          tenantId: "t1",
          isActive: true,
          isSharedAccount: false,
        })),
      },
      checklistRun: {
        findFirst: jest.fn(async () => ({
          id: "r1",
          status: "OPEN",
          supervisedAt: null,
          snapshot: {
            mode,
            items: [
              {
                id: "i1",
                label: "Cámara de carne",
                isRequired: true,
                expectedRangeMin: 0,
                expectedRangeMax: 5,
              },
            ],
          },
          entries: [],
        })),
        update: jest.fn(async ({ data }) => data),
      },
      checklistEntry: { createMany: jest.fn() },
    };
    service = new ChecklistRunService(prisma, {} as any);
    jest.spyOn(service, "getRun").mockResolvedValue({} as any);
  }

  const savedEntry = () =>
    prisma.checklistEntry.createMany.mock.calls[0][0].data[0];

  it("guarda que el valor habitual se dejó sin cambiar", async () => {
    setup("MEASUREMENT");
    await service.addEntries("t1", "sicted", "r1", "juan", [
      { itemId: "i1", value: 3, keptDefaultValue: true } as any,
    ]);
    expect(savedEntry()).toMatchObject({ value: 3, keptDefaultValue: true });
  });

  it("guarda que el valor lo escribió quien registra", async () => {
    setup("MEASUREMENT");
    await service.addEntries("t1", "sicted", "r1", "juan", [
      { itemId: "i1", value: 4, keptDefaultValue: false } as any,
    ]);
    expect(savedEntry()).toMatchObject({ value: 4, keptDefaultValue: false });
  });

  it("sin dato del cliente queda «no consta», no «escrito a mano»", async () => {
    setup("MEASUREMENT");
    await service.addEntries("t1", "sicted", "r1", "juan", [
      { itemId: "i1", value: 4 } as any,
    ]);
    expect(savedEntry().keptDefaultValue).toBeNull();
  });

  it("en marcas que no son de medición no se guarda", async () => {
    setup("EXECUTION");
    await service.addEntries("t1", "sicted", "r1", "juan", [
      { itemId: "i1", outcome: "DONE", keptDefaultValue: true } as any,
    ]);
    expect(savedEntry().keptDefaultValue).toBeNull();
  });
});
