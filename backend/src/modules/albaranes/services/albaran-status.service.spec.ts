import { Test, TestingModule } from "@nestjs/testing";
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { AlbaranStatusService } from "./albaran-status.service";
import { AlbaranStockService } from "./albaran-stock.service";
import { OrderReconciliationService } from "../../compras/services/order-reconciliation.service";
import { PrismaService } from "../../../common/services/prisma.service";
import { AlbaranStatus, LineStatus } from "@prisma/client";

describe("AlbaranStatusService", () => {
  let service: AlbaranStatusService;

  const prisma = {
    albaran: { findFirst: jest.fn(), updateMany: jest.fn() },
    albaranReturn: { count: jest.fn().mockResolvedValue(0) },
  };
  const stockService = {
    syncReceivedStock: jest.fn(),
    processStockOnConfirmation: jest.fn(),
    findLinesNeedingUnitBasis: jest.fn().mockResolvedValue([]),
  };
  const reconciliationService = {
    reconcileFromAlbaran: jest.fn(),
    markReceivedOnArrival: jest.fn().mockResolvedValue(undefined),
    reopenIfReceivedOnlyOnArrival: jest.fn().mockResolvedValue(undefined),
    suggestOrders: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AlbaranStatusService,
        { provide: PrismaService, useValue: prisma },
        { provide: AlbaranStockService, useValue: stockService },
        {
          provide: OrderReconciliationService,
          useValue: reconciliationService,
        },
      ],
    }).compile();

    service = module.get<AlbaranStatusService>(AlbaranStatusService);
  });

  afterEach(() => jest.clearAllMocks());

  const buildAlbaran = (overrides = {}) => ({
    id: "alb-1",
    tenantId: "t1",
    status: AlbaranStatus.PENDIENTE,
    lines: [],
    ...overrides,
  });

  describe("transitionStatus", () => {
    it("no confirma con una devolución anotada en recepción sin aplicar", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        buildAlbaran({ status: AlbaranStatus.REVISADO }),
      );
      prisma.albaranReturn.count.mockResolvedValueOnce(1);
      await expect(
        service.transitionStatus("alb-1", "t1", AlbaranStatus.CONFIRMADO),
      ).rejects.toThrow("hay 1 devolución anotada");
      expect(prisma.albaran.updateMany).not.toHaveBeenCalled();
    });

    it("throws NotFound when the albaran does not exist", async () => {
      prisma.albaran.findFirst.mockResolvedValue(null);
      await expect(
        service.transitionStatus("x", "t1", AlbaranStatus.REVISADO),
      ).rejects.toThrow(NotFoundException);
    });

    it("throws BadRequest on an invalid transition", async () => {
      // PENDIENTE only allows -> REVISADO, not CONFIRMADO
      prisma.albaran.findFirst.mockResolvedValue(buildAlbaran());
      await expect(
        service.transitionStatus("alb-1", "t1", AlbaranStatus.CONFIRMADO),
      ).rejects.toThrow(BadRequestException);
    });

    it("throws BadRequest when transitioning from ARCHIVADO (none allowed)", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        buildAlbaran({ status: AlbaranStatus.ARCHIVADO }),
      );
      await expect(
        service.transitionStatus("alb-1", "t1", AlbaranStatus.PENDIENTE),
      ).rejects.toThrow(BadRequestException);
    });

    it("completes PENDIENTE -> REVISADO with no pending lines and skips stock", async () => {
      prisma.albaran.findFirst.mockResolvedValue(buildAlbaran());
      prisma.albaran.updateMany.mockResolvedValue({ count: 1 });
      await service.transitionStatus("alb-1", "t1", AlbaranStatus.REVISADO);
      expect(prisma.albaran.updateMany).toHaveBeenCalledWith({
        where: {
          id: "alb-1",
          tenantId: "t1",
          status: AlbaranStatus.PENDIENTE,
        },
        data: { status: AlbaranStatus.REVISADO, receivedAt: expect.any(Date) },
      });
      expect(stockService.processStockOnConfirmation).not.toHaveBeenCalled();
    });

    it("PENDIENTE -> REVISADO con pedido vinculado marca el pedido recibido", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        buildAlbaran({ purchaseOrderId: "po-1", internalNumber: "ALB-0200" }),
      );
      prisma.albaran.updateMany.mockResolvedValue({ count: 1 });

      await service.transitionStatus("alb-1", "t1", AlbaranStatus.REVISADO);

      expect(reconciliationService.markReceivedOnArrival).toHaveBeenCalledWith(
        "t1",
        "po-1",
        "ALB-0200",
        "alb-1",
      );
      expect(stockService.processStockOnConfirmation).not.toHaveBeenCalled();
    });

    it("un fallo al marcar el pedido no impide la mercancía recibida", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        buildAlbaran({ purchaseOrderId: "po-1", internalNumber: "ALB-0200" }),
      );
      prisma.albaran.updateMany.mockResolvedValue({ count: 1 });
      reconciliationService.markReceivedOnArrival.mockRejectedValueOnce(
        new Error("boom"),
      );

      await expect(
        service.transitionStatus("alb-1", "t1", AlbaranStatus.REVISADO),
      ).resolves.toBeUndefined();
    });

    it("allows PENDIENTE -> REVISADO with lines still PENDIENTE (mercancía recibida)", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        buildAlbaran({ lines: [{ lineStatus: LineStatus.PENDIENTE }] }),
      );
      prisma.albaran.updateMany.mockResolvedValue({ count: 1 });
      await service.transitionStatus("alb-1", "t1", AlbaranStatus.REVISADO);
      expect(prisma.albaran.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            status: AlbaranStatus.REVISADO,
            receivedAt: expect.any(Date),
          },
        }),
      );
    });

    it("al recibir entra el stock; si falla, no se queda recibido", async () => {
      prisma.albaran.findFirst.mockResolvedValue(buildAlbaran());
      prisma.albaran.updateMany.mockResolvedValue({ count: 1 });
      await service.transitionStatus("alb-1", "t1", AlbaranStatus.REVISADO);
      expect(stockService.syncReceivedStock).toHaveBeenCalledWith(
        "alb-1",
        "t1",
      );

      stockService.syncReceivedStock.mockRejectedValueOnce(new Error("sin BD"));
      await expect(
        service.transitionStatus("alb-1", "t1", AlbaranStatus.REVISADO),
      ).rejects.toThrow("sin BD");
      expect(prisma.albaran.updateMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: { status: AlbaranStatus.PENDIENTE, receivedAt: null },
        }),
      );
    });

    it("throws BadRequest on CONFIRMADO when a line is still PENDIENTE", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        buildAlbaran({
          status: AlbaranStatus.REVISADO,
          lines: [{ lineStatus: LineStatus.PENDIENTE }],
        }),
      );
      await expect(
        service.transitionStatus("alb-1", "t1", AlbaranStatus.CONFIRMADO),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.albaran.updateMany).not.toHaveBeenCalled();
    });

    it("throws BadRequest on CONFIRMADO when a confirmed line lacks a product", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        buildAlbaran({
          status: AlbaranStatus.REVISADO,
          lines: [
            { lineStatus: LineStatus.CONFIRMADO, matchedProductId: null },
          ],
        }),
      );
      await expect(
        service.transitionStatus("alb-1", "t1", AlbaranStatus.CONFIRMADO),
      ).rejects.toThrow(BadRequestException);
    });

    it("no confirma si alguna «ud» está sin aclarar (caja o unidad suelta)", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        buildAlbaran({
          status: AlbaranStatus.REVISADO,
          lines: [
            { lineStatus: LineStatus.CONFIRMADO, matchedProductId: "p1" },
          ],
        }),
      );
      stockService.findLinesNeedingUnitBasis.mockResolvedValueOnce([
        { id: "l1", description: "Garrafa AC Girasol 5L" },
      ]);

      await expect(
        service.transitionStatus("alb-1", "t1", AlbaranStatus.CONFIRMADO),
      ).rejects.toThrow(/indica qué es 1 ud.*Garrafa AC Girasol 5L/);
      expect(prisma.albaran.updateMany).not.toHaveBeenCalled();
      expect(stockService.processStockOnConfirmation).not.toHaveBeenCalled();
    });

    it("completes REVISADO -> CONFIRMADO, triggers stock processing and conciliación", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        buildAlbaran({
          status: AlbaranStatus.REVISADO,
          lines: [
            { lineStatus: LineStatus.CONFIRMADO, matchedProductId: "p1" },
          ],
        }),
      );
      prisma.albaran.updateMany.mockResolvedValue({ count: 1 });
      stockService.processStockOnConfirmation.mockResolvedValue(undefined);
      reconciliationService.reconcileFromAlbaran.mockResolvedValue(undefined);

      await service.transitionStatus("alb-1", "t1", AlbaranStatus.CONFIRMADO);

      expect(stockService.processStockOnConfirmation).toHaveBeenCalledWith(
        "alb-1",
        "t1",
      );
      // La conciliación es no-op si no hay purchaseOrderId — pero siempre se
      // invoca tras asentar el stock (el propio servicio decide si hace algo)
      expect(reconciliationService.reconcileFromAlbaran).toHaveBeenCalledWith(
        "alb-1",
        "t1",
      );
    });

    it("is idempotent: CONFIRMADO -> CONFIRMADO is a no-op (no stock, no write)", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        buildAlbaran({ status: AlbaranStatus.CONFIRMADO }),
      );
      await expect(
        service.transitionStatus("alb-1", "t1", AlbaranStatus.CONFIRMADO),
      ).resolves.toBeUndefined();
      expect(prisma.albaran.updateMany).not.toHaveBeenCalled();
      expect(stockService.processStockOnConfirmation).not.toHaveBeenCalled();
      expect(reconciliationService.reconcileFromAlbaran).not.toHaveBeenCalled();
    });

    it("throws Conflict and skips stock when another request already changed the status", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        buildAlbaran({ status: AlbaranStatus.REVISADO }),
      );
      prisma.albaran.updateMany.mockResolvedValue({ count: 0 });
      await expect(
        service.transitionStatus("alb-1", "t1", AlbaranStatus.CONFIRMADO),
      ).rejects.toThrow(ConflictException);
      expect(stockService.processStockOnConfirmation).not.toHaveBeenCalled();
    });

    it("reverts to REVISADO when stock processing fails, so the confirm can be retried", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        buildAlbaran({ status: AlbaranStatus.REVISADO }),
      );
      prisma.albaran.updateMany.mockResolvedValue({ count: 1 });
      stockService.processStockOnConfirmation.mockRejectedValue(
        new Error("Transaction already closed"),
      );

      await expect(
        service.transitionStatus("alb-1", "t1", AlbaranStatus.CONFIRMADO),
      ).rejects.toThrow("Transaction already closed");

      expect(prisma.albaran.updateMany).toHaveBeenLastCalledWith({
        where: {
          id: "alb-1",
          tenantId: "t1",
          status: AlbaranStatus.CONFIRMADO,
        },
        data: { status: AlbaranStatus.REVISADO },
      });
      expect(reconciliationService.reconcileFromAlbaran).not.toHaveBeenCalled();
    });

    it("reverts to REVISADO when conciliación fails after stock was posted", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        buildAlbaran({ status: AlbaranStatus.REVISADO }),
      );
      prisma.albaran.updateMany.mockResolvedValue({ count: 1 });
      stockService.processStockOnConfirmation.mockResolvedValue(undefined);
      reconciliationService.reconcileFromAlbaran.mockRejectedValue(
        new Error("boom"),
      );

      await expect(
        service.transitionStatus("alb-1", "t1", AlbaranStatus.CONFIRMADO),
      ).rejects.toThrow("boom");
      expect(prisma.albaran.updateMany).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: { status: AlbaranStatus.REVISADO } }),
      );
    });
  });

  describe("syncOrderLink", () => {
    it("vincular un albarán ya recibido marca el pedido nuevo y reabre el anterior", async () => {
      await service.syncOrderLink(
        "t1",
        {
          id: "alb-1",
          status: AlbaranStatus.REVISADO,
          internalNumber: "ALB-0200",
        },
        "po-old",
        "po-new",
      );
      expect(
        reconciliationService.reopenIfReceivedOnlyOnArrival,
      ).toHaveBeenCalledWith("t1", "po-old");
      expect(reconciliationService.markReceivedOnArrival).toHaveBeenCalledWith(
        "t1",
        "po-new",
        "ALB-0200",
        "alb-1",
      );
    });

    it("vincular un albarán PENDIENTE no marca el pedido", async () => {
      await service.syncOrderLink(
        "t1",
        {
          id: "alb-1",
          status: AlbaranStatus.PENDIENTE,
          internalNumber: "ALB-0200",
        },
        null,
        "po-new",
      );
      expect(
        reconciliationService.markReceivedOnArrival,
      ).not.toHaveBeenCalled();
    });
  });

  describe("findSingleOpenOrder", () => {
    const date = new Date("2026-11-05");

    it("devuelve el pedido si es el único pendiente del proveedor", async () => {
      reconciliationService.suggestOrders.mockResolvedValue([{ id: "po-1" }]);
      await expect(service.findSingleOpenOrder("t1", "s1", date)).resolves.toBe(
        "po-1",
      );
      expect(reconciliationService.suggestOrders).toHaveBeenCalledWith(
        "t1",
        "s1",
        date,
      );
    });

    it("con varios pedidos pendientes no elige ninguno", async () => {
      reconciliationService.suggestOrders.mockResolvedValue([
        { id: "po-1" },
        { id: "po-2" },
      ]);
      await expect(
        service.findSingleOpenOrder("t1", "s1", date),
      ).resolves.toBeNull();
    });

    it("un fallo al buscar no impide crear el albarán", async () => {
      reconciliationService.suggestOrders.mockRejectedValue(new Error("db"));
      await expect(
        service.findSingleOpenOrder("t1", "s1", date),
      ).resolves.toBeNull();
    });
  });
});
