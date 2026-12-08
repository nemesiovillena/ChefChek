import { Test, TestingModule } from "@nestjs/testing";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../src/common/services/prisma.service";
import { ChecklistTemplateService } from "../../src/modules/checklists/services/checklist-template.service";
import { ChecklistClosureCalendarService } from "../../src/modules/checklists/services/checklist-closure-calendar.service";
import { ChecklistRunService } from "../../src/modules/checklists/services/checklist-run.service";
import { ChecklistOpenTodayService } from "../../src/modules/checklists/services/checklist-open-today.service";
import {
  NotificationsService,
  SICTED_CLOSED_DAY_PUNCH_ALERT_TYPE,
} from "../../src/modules/core/notifications.service";
import { ModulesService } from "../../src/modules/modules/modules.service";
import { WebSocketService } from "../../src/websocket/websocket.service";

/**
 * «Hoy abrimos»: abrir un día de cierre desde las hojas de hoy, deshacerlo y
 * el aviso a encargados cuando alguien ficha un día de cierre. Contra
 * Postgres real (`chefchek_test`), como el resto del motor de hojas. Solo se
 * sustituyen el envío en vivo y el interruptor de módulos.
 */

const KITCHEN_ID = "e2e-opt-cocina";
const ANA_ID = "e2e-opt-ana";

/** Lunes 5/10/2026 a mediodía en Madrid; lunes y martes son de descanso. */
const MONDAY = new Date("2026-10-05T10:00:00Z");
const WEDNESDAY = new Date("2026-10-07T10:00:00Z");

describe("E2E - Abrir hoy un día de cierre", () => {
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let templates: ChecklistTemplateService;
  let calendar: ChecklistClosureCalendarService;
  let runs: ChecklistRunService;
  let openToday: ChecklistOpenTodayService;
  let tenantId: string;
  let sictedEnabled = true;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      providers: [
        PrismaService,
        ChecklistTemplateService,
        ChecklistRunService,
        ChecklistClosureCalendarService,
        ChecklistOpenTodayService,
        NotificationsService,
        {
          provide: WebSocketService,
          useValue: {
            broadcastNotification: jest.fn(),
            sendNotificationToUser: jest.fn(),
          },
        },
        {
          provide: ModulesService,
          useValue: { isModuleEnabled: async () => sictedEnabled },
        },
      ],
    }).compile();
    prisma = moduleRef.get(PrismaService);
    templates = moduleRef.get(ChecklistTemplateService);
    calendar = moduleRef.get(ChecklistClosureCalendarService);
    runs = moduleRef.get(ChecklistRunService);
    openToday = moduleRef.get(ChecklistOpenTodayService);

    const tenant = await prisma.tenant.create({
      data: {
        name: "Open Today E2E Tenant",
        slug: "e2e-checklist-open-today",
        isActive: true,
      },
    });
    tenantId = tenant.id;
    await prisma.user.createMany({
      data: [
        { id: KITCHEN_ID, name: "Cocina", isSharedAccount: true },
        { id: ANA_ID, name: "Ana", isSharedAccount: false },
      ].map((u) => ({
        ...u,
        tenantId,
        email: `${u.id}@e2e.test`,
        passwordHash: "x",
      })),
    });
    await templates.create(tenantId, "sicted", ANA_ID, {
      name: "Diaria de prueba",
      kind: "CLEANING",
      mode: "EXECUTION",
      area: "Cocina",
      frequency: "DAILY",
      items: [{ label: "Encimeras limpias", isRequired: true }],
    });
  });

  beforeEach(async () => {
    sictedEnabled = true;
    await calendar.setClosedWeekdays(tenantId, [1, 2]);
  });

  afterEach(async () => {
    await prisma.tenantCalendarException.deleteMany({ where: { tenantId } });
    await prisma.alert.deleteMany({ where: { tenantId } });
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `SET LOCAL chefchek.allow_evidence_purge = 'on'`,
      );
      await tx.checklistEntry.deleteMany({ where: { tenantId } });
      await tx.checklistRun.deleteMany({ where: { tenantId } });
    });
  });

  afterAll(async () => {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        `SET LOCAL chefchek.allow_evidence_purge = 'on'`,
      );
      await tx.checklistTemplateItem.deleteMany({ where: { tenantId } });
      await tx.checklistTemplate.deleteMany({ where: { tenantId } });
      await tx.$executeRaw`DELETE FROM users WHERE "tenantId" = ${tenantId}`;
    });
    await prisma.tenant.delete({ where: { id: tenantId } });
    await prisma.$disconnect();
    await moduleRef.close();
  });

  it("un día de descanso figura cerrado y sin hojas", async () => {
    const status = await openToday.getStatus(tenantId, MONDAY);
    expect(status).toMatchObject({
      day: "2026-10-05",
      closed: true,
      openedToday: null,
      canUndo: false,
    });
    expect(await runs.listCurrentRuns(tenantId, "sicted", MONDAY)).toEqual([]);
  });

  it("desde la cuenta compartida hay que elegir quién abre", async () => {
    await expect(
      openToday.openToday(tenantId, "sicted", KITCHEN_ID, undefined, MONDAY),
    ).rejects.toThrow(BadRequestException);
    expect(
      await prisma.tenantCalendarException.count({ where: { tenantId } }),
    ).toBe(0);
  });

  it("«Hoy abrimos» apunta quién abre y saca las hojas de hoy", async () => {
    const status = await openToday.openToday(
      tenantId,
      "sicted",
      KITCHEN_ID,
      ANA_ID,
      MONDAY,
    );
    expect(status.closed).toBe(false);
    expect(status.openedToday?.openedByName).toBe("Ana");
    expect(status.canUndo).toBe(true);

    const today = await runs.listCurrentRuns(tenantId, "sicted", MONDAY);
    expect(today.map((r) => r.periodKey)).toEqual(["2026-10-05"]);
  });

  it("abrir dos veces no duplica la apertura", async () => {
    await openToday.openToday(tenantId, "sicted", ANA_ID, undefined, MONDAY);
    await openToday.openToday(tenantId, "sicted", ANA_ID, undefined, MONDAY);
    expect(
      await prisma.tenantCalendarException.count({ where: { tenantId } }),
    ).toBe(1);
  });

  it("deshacer sin marcas vuelve a cerrar el día", async () => {
    await openToday.openToday(tenantId, "sicted", ANA_ID, undefined, MONDAY);
    const status = await openToday.undoOpenToday(tenantId, MONDAY);
    expect(status).toMatchObject({ closed: true, openedToday: null });
    expect(await runs.listCurrentRuns(tenantId, "sicted", MONDAY)).toEqual([]);
  });

  it("con alguna tarea marcada ya no se puede deshacer", async () => {
    await openToday.openToday(tenantId, "sicted", ANA_ID, undefined, MONDAY);
    const [run] = await runs.listCurrentRuns(tenantId, "sicted", MONDAY);
    const detail = await runs.getRun(tenantId, "sicted", run.id);
    await runs.addEntries(tenantId, "sicted", run.id, ANA_ID, [
      { itemId: (detail as any).snapshot.items[0].id, outcome: "DONE" } as any,
    ]);

    expect((await openToday.getStatus(tenantId, MONDAY)).canUndo).toBe(false);
    await expect(openToday.undoOpenToday(tenantId, MONDAY)).rejects.toThrow(
      ConflictException,
    );
  });

  it("una apertura planificada en Configuración no se deshace desde las hojas", async () => {
    await calendar.addException(tenantId, ANA_ID, {
      kind: "OPEN",
      fromDay: "2026-10-05",
      toDay: "2026-10-05",
      reason: "Festivo",
    });
    const status = await openToday.getStatus(tenantId, MONDAY);
    expect(status).toMatchObject({ closed: false, openedToday: null });
    await expect(openToday.undoOpenToday(tenantId, MONDAY)).rejects.toThrow(
      NotFoundException,
    );
  });

  describe("aviso por fichaje en día de cierre", () => {
    const alerts = () =>
      prisma.alert.findMany({
        where: { tenantId, type: SICTED_CLOSED_DAY_PUNCH_ALERT_TYPE },
      });

    it("avisa una sola vez por día, con quién ha fichado", async () => {
      await openToday.alertPunchOnClosedDay(tenantId, "Ana", MONDAY);
      await openToday.alertPunchOnClosedDay(tenantId, "Bea", MONDAY);
      const sent = await alerts();
      expect(sent).toHaveLength(1);
      expect(sent[0].entityId).toBe("2026-10-05");
      expect(sent[0].message).toContain(
        "Ana ha fichado la entrada a las 12:00",
      );
    });

    it("no avisa un día abierto, ni tras pulsar «Hoy abrimos», ni sin SICTED", async () => {
      await openToday.alertPunchOnClosedDay(tenantId, "Ana", WEDNESDAY);
      await openToday.openToday(tenantId, "sicted", ANA_ID, undefined, MONDAY);
      await openToday.alertPunchOnClosedDay(tenantId, "Ana", MONDAY);
      await openToday.undoOpenToday(tenantId, MONDAY);
      sictedEnabled = false;
      await openToday.alertPunchOnClosedDay(tenantId, "Ana", MONDAY);
      expect(await alerts()).toHaveLength(0);
    });
  });
});
