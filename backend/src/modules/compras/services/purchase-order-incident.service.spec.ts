import { Test } from "@nestjs/testing";
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { PurchaseOrderIncidentService } from "./purchase-order-incident.service";
import { PrismaService } from "../../../common/services/prisma.service";
import { NotificationsService } from "../../core/notifications.service";

describe("PurchaseOrderIncidentService", () => {
  let service: PurchaseOrderIncidentService;

  const prismaMock = {
    purchaseOrder: { findFirst: jest.fn() },
    purchaseOrderEvent: { create: jest.fn((args) => args) },
    purchaseOrderIncident: {
      create: jest.fn((args) => args),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn((args) => args),
      updateMany: jest.fn(),
    },
    $transaction: jest.fn(async (ops: unknown[]) => ops),
  };
  const notificationsMock = { createNotification: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        PurchaseOrderIncidentService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: NotificationsService, useValue: notificationsMock },
      ],
    }).compile();
    service = module.get(PurchaseOrderIncidentService);
  });

  const order = {
    id: "o1",
    lines: [
      { productId: "p-padron", product: { name: "Padrón" } },
      { productId: "p-perejil", product: { name: "Perejil" } },
    ],
  };

  describe("create", () => {
    it("404 si el pedido no es del tenant", async () => {
      prismaMock.purchaseOrder.findFirst.mockResolvedValue(null);
      await expect(
        service.create("t1", "o1", "u1", {
          productIds: ["p-padron"],
          kind: "NO_LLEGADO",
          resolution: "ABONO",
          note: null,
          photoUrl: null,
        }),
      ).rejects.toThrow(NotFoundException);
      expect(prismaMock.purchaseOrder.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "o1", tenantId: "t1" } }),
      );
    });

    it("rechaza productos que no son del pedido", async () => {
      prismaMock.purchaseOrder.findFirst.mockResolvedValue(order);
      await expect(
        service.create("t1", "o1", "u1", {
          productIds: ["p-ajeno"],
          kind: "NO_LLEGADO",
          resolution: null,
          note: null,
          photoUrl: null,
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it("crea una incidencia abierta por producto y lo anota en el historial", async () => {
      prismaMock.purchaseOrder.findFirst.mockResolvedValue(order);
      await service.create("t1", "o1", "u1", {
        productIds: ["p-padron", "p-perejil", "p-padron"],
        kind: "NO_LLEGADO",
        resolution: "LO_TRAEN",
        note: "Lo traen el jueves",
        photoUrl: null,
      });

      expect(prismaMock.purchaseOrderIncident.create).toHaveBeenCalledTimes(2);
      expect(prismaMock.purchaseOrderIncident.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          tenantId: "t1",
          orderId: "o1",
          productId: "p-padron",
          kind: "NO_LLEGADO",
          resolution: "LO_TRAEN",
          createdBy: "u1",
        }),
      });
      expect(prismaMock.purchaseOrderEvent.create).toHaveBeenCalledWith({
        data: {
          orderId: "o1",
          type: "INCIDENT_REPORTED",
          userId: "u1",
          payload: {
            description:
              "Padrón, Perejil: no ha llegado → lo traen más tarde. Lo traen el jueves",
            photoUrl: null,
          },
        },
      });
    });

    it("sin producto crea una incidencia general con la nota", async () => {
      prismaMock.purchaseOrder.findFirst.mockResolvedValue(order);
      await service.create("t1", "o1", "u1", {
        productIds: [],
        kind: "OTRO",
        resolution: null,
        note: "Llegó todo mezclado en una caja",
        photoUrl: "/uploads/foto.jpg",
      });
      expect(prismaMock.purchaseOrderIncident.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ productId: null, kind: "OTRO" }),
      });
    });
  });

  describe("update", () => {
    const open = {
      id: "i1",
      orderId: "o1",
      status: "ABIERTA",
      resolution: "LO_TRAEN",
      product: { name: "Padrón" },
    };

    it("404 si la incidencia no es de ese pedido y tenant", async () => {
      prismaMock.purchaseOrderIncident.findFirst.mockResolvedValue(null);
      await expect(
        service.update("t1", "o1", "i1", "u1", { close: true }),
      ).rejects.toThrow(NotFoundException);
      expect(prismaMock.purchaseOrderIncident.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "i1", orderId: "o1", tenantId: "t1" },
        }),
      );
    });

    it("no reabre ni cambia una incidencia cerrada", async () => {
      prismaMock.purchaseOrderIncident.findFirst.mockResolvedValue({
        ...open,
        status: "RESUELTA",
      });
      await expect(
        service.update("t1", "o1", "i1", "u1", { resolution: "ABONO" }),
      ).rejects.toThrow(BadRequestException);
    });

    it("cerrar guarda quién, cuándo y cómo", async () => {
      prismaMock.purchaseOrderIncident.findFirst.mockResolvedValue(open);
      await service.update("t1", "o1", "i1", "u1", {
        close: true,
        resolutionNote: "Ha llegado",
      });
      const { data } = prismaMock.purchaseOrderIncident.update.mock.calls[0][0];
      expect(data).toEqual(
        expect.objectContaining({
          status: "RESUELTA",
          resolvedBy: "u1",
          resolutionNote: "Ha llegado",
          resolution: "LO_TRAEN",
        }),
      );
      expect(data.resolvedAt).toBeInstanceOf(Date);
      expect(prismaMock.purchaseOrderEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: "INCIDENT_RESOLVED",
          payload: { description: "Padrón: cerrada (Ha llegado)" },
        }),
      });
    });

    it("cambiar la solución la deja abierta y reinicia el aviso", async () => {
      prismaMock.purchaseOrderIncident.findFirst.mockResolvedValue(open);
      await service.update("t1", "o1", "i1", "u1", { resolution: "ABONO" });
      expect(prismaMock.purchaseOrderIncident.update).toHaveBeenCalledWith({
        where: { id: "i1" },
        data: { resolution: "ABONO", reminderSentAt: null },
      });
      expect(prismaMock.purchaseOrderEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ type: "INCIDENT_UPDATED" }),
      });
    });
  });

  describe("remindOpenIncidents", () => {
    it("avisa una vez por pedido y marca las incidencias", async () => {
      const base = {
        tenantId: "t1",
        orderId: "o1",
        order: { orderNumber: "PED-0168", supplier: { name: "Candela" } },
      };
      prismaMock.purchaseOrderIncident.findMany.mockResolvedValue([
        { ...base, id: "i1", product: { name: "Padrón" } },
        { ...base, id: "i2", product: { name: "Perejil" } },
      ]);

      await service.remindOpenIncidents();

      expect(notificationsMock.createNotification).toHaveBeenCalledTimes(1);
      expect(notificationsMock.createNotification).toHaveBeenCalledWith(
        "t1",
        expect.objectContaining({
          type: "OPEN_ORDER_INCIDENT",
          title: "Incidencia de pedido sin cerrar: PED-0168 (Candela)",
          entityId: "o1",
          message: expect.stringContaining(
            "PED-0168 (Candela): Padrón, Perejil",
          ),
        }),
      );
      expect(prismaMock.purchaseOrderIncident.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ["i1", "i2"] } },
        data: { reminderSentAt: expect.any(Date) },
      });
      expect(prismaMock.purchaseOrderIncident.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: "ABIERTA",
            reminderSentAt: null,
          }),
        }),
      );
    });
  });
});
