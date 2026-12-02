import { Test, TestingModule } from "@nestjs/testing";
import { WebSocketService } from "./websocket.service";
import { WebSocketGateway } from "./websocket.gateway";

const NOTIFICATION_SIGNAL = {
  id: expect.any(String),
  createdAt: expect.any(Date),
};

describe("WebSocketService", () => {
  let service: WebSocketService;
  let gateway: {
    broadcastToTenant: jest.Mock;
    broadcastToKitchen: jest.Mock;
    broadcastToDashboard: jest.Mock;
    sendToUser: jest.Mock;
  };

  beforeEach(async () => {
    gateway = {
      broadcastToTenant: jest.fn(),
      broadcastToKitchen: jest.fn(),
      broadcastToDashboard: jest.fn(),
      sendToUser: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WebSocketService,
        { provide: WebSocketGateway, useValue: gateway },
      ],
    }).compile();

    service = module.get<WebSocketService>(WebSocketService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  describe("Order Events", () => {
    const createdAt = new Date("2026-12-02T10:00:00Z");
    const mockOrder = {
      id: "o1",
      orderNumber: "ORD-123",
      supplierName: "Proveedor",
      status: "PENDING",
      totalAmount: 812.4,
      items: [{ productId: "p1", productName: "Harina", quantity: 3 }],
      createdAt,
      tenantId: "t1",
    } as any;
    const orderSignal = { id: "o1", status: "PENDING", createdAt };

    it("should broadcast orderCreated to kitchen and tenant notification", () => {
      service.broadcastOrderCreated(mockOrder);
      expect(gateway.broadcastToKitchen).toHaveBeenCalledWith(
        "t1",
        "orderCreated",
        orderSignal,
      );
      expect(gateway.broadcastToTenant).toHaveBeenCalledWith(
        "t1",
        "notification",
        NOTIFICATION_SIGNAL,
      );
    });

    it("should broadcast orderUpdated to kitchen and dashboard", () => {
      service.broadcastOrderUpdated(mockOrder);
      expect(gateway.broadcastToKitchen).toHaveBeenCalledWith(
        "t1",
        "orderUpdated",
        orderSignal,
      );
      expect(gateway.broadcastToDashboard).toHaveBeenCalledWith(
        "t1",
        "orderUpdated",
        orderSignal,
      );
    });

    it("should broadcast orderApproved to kitchen and tenant notification", () => {
      service.broadcastOrderApproved(mockOrder);
      expect(gateway.broadcastToKitchen).toHaveBeenCalledWith(
        "t1",
        "orderApproved",
        orderSignal,
      );
      expect(gateway.broadcastToTenant).toHaveBeenCalledWith(
        "t1",
        "notification",
        NOTIFICATION_SIGNAL,
      );
    });

    it("should broadcast orderRejected to kitchen and tenant notification", () => {
      service.broadcastOrderRejected(mockOrder);
      expect(gateway.broadcastToKitchen).toHaveBeenCalledWith(
        "t1",
        "orderRejected",
        orderSignal,
      );
      expect(gateway.broadcastToTenant).toHaveBeenCalledWith(
        "t1",
        "notification",
        NOTIFICATION_SIGNAL,
      );
    });

    it("no envía proveedor, artículos ni importes del pedido", () => {
      service.broadcastOrderCreated(mockOrder);
      const sent = JSON.stringify([
        gateway.broadcastToKitchen.mock.calls,
        gateway.broadcastToTenant.mock.calls,
      ]);
      expect(sent).not.toContain("Proveedor");
      expect(sent).not.toContain("812.4");
      expect(sent).not.toContain("Harina");
      expect(sent).not.toContain("ORD-123");
    });
  });

  describe("Production Events", () => {
    const mockProdOrder = { id: "p1", tenantId: "t1" } as any;
    const mockTask = { id: "tk1", tenantId: "t1" } as any;
    const mockAlert = {
      id: "al1",
      severity: "CRITICAL",
      message: "Error",
      tenantId: "t1",
    } as any;

    it("should broadcast productionOrderCreated to kitchen and dashboard", () => {
      service.broadcastProductionOrderCreated(mockProdOrder);
      expect(gateway.broadcastToKitchen).toHaveBeenCalledWith(
        "t1",
        "productionOrderCreated",
        mockProdOrder,
      );
      expect(gateway.broadcastToDashboard).toHaveBeenCalledWith(
        "t1",
        "productionOrderCreated",
        mockProdOrder,
      );
    });

    it("should broadcast productionOrderUpdated to kitchen and dashboard", () => {
      service.broadcastProductionOrderUpdated(mockProdOrder);
      expect(gateway.broadcastToKitchen).toHaveBeenCalledWith(
        "t1",
        "productionOrderUpdated",
        mockProdOrder,
      );
      expect(gateway.broadcastToDashboard).toHaveBeenCalledWith(
        "t1",
        "productionOrderUpdated",
        mockProdOrder,
      );
    });

    it("should broadcast productionTaskCompleted to kitchen and dashboard", () => {
      service.broadcastProductionTaskCompleted(mockTask);
      expect(gateway.broadcastToKitchen).toHaveBeenCalledWith(
        "t1",
        "productionTaskCompleted",
        mockTask,
      );
      expect(gateway.broadcastToDashboard).toHaveBeenCalledWith(
        "t1",
        "productionTaskCompleted",
        mockTask,
      );
    });

    it("should broadcast productionAlert to kitchen, dashboard and notify on CRITICAL severity", () => {
      service.broadcastProductionAlert(mockAlert);
      expect(gateway.broadcastToKitchen).toHaveBeenCalledWith(
        "t1",
        "productionAlert",
        mockAlert,
      );
      expect(gateway.broadcastToDashboard).toHaveBeenCalledWith(
        "t1",
        "productionAlert",
        mockAlert,
      );
      expect(gateway.broadcastToTenant).toHaveBeenCalledWith(
        "t1",
        "notification",
        NOTIFICATION_SIGNAL,
      );
    });
  });

  describe("Stock Events", () => {
    const mockStockAlert = {
      id: "s1",
      productId: "p1",
      productName: "Harina",
      currentQuantity: 2,
      minimumStock: 10,
      tenantId: "t1",
    } as any;

    it("should broadcastStockLow to dashboard and tenant notification", () => {
      service.broadcastStockLow(mockStockAlert);
      expect(gateway.broadcastToDashboard).toHaveBeenCalledWith(
        "t1",
        "stockLow",
        mockStockAlert,
      );
      expect(gateway.broadcastToTenant).toHaveBeenCalledWith(
        "t1",
        "notification",
        NOTIFICATION_SIGNAL,
      );
    });

    it("should broadcastStockCritical to kitchen, dashboard and tenant notification", () => {
      service.broadcastStockCritical(mockStockAlert);
      expect(gateway.broadcastToKitchen).toHaveBeenCalledWith(
        "t1",
        "stockCritical",
        mockStockAlert,
      );
      expect(gateway.broadcastToDashboard).toHaveBeenCalledWith(
        "t1",
        "stockCritical",
        mockStockAlert,
      );
      expect(gateway.broadcastToTenant).toHaveBeenCalledWith(
        "t1",
        "notification",
        NOTIFICATION_SIGNAL,
      );
    });

    it("should broadcastStockUpdated to dashboard", () => {
      const mockStockUpdate = { productId: "p1", tenantId: "t1" } as any;
      service.broadcastStockUpdated(mockStockUpdate);
      expect(gateway.broadcastToDashboard).toHaveBeenCalledWith(
        "t1",
        "stockUpdated",
        mockStockUpdate,
      );
    });
  });

  describe("Other events", () => {
    it("should broadcastQRScan to dashboard", () => {
      const mockScan = { tenantId: "t1" } as any;
      service.broadcastQRScan(mockScan);
      expect(gateway.broadcastToDashboard).toHaveBeenCalledWith(
        "t1",
        "qrScan",
        mockScan,
      );
    });

    it("should broadcastMenuUpdated to tenant", () => {
      const mockMenu = { tenantId: "t1" } as any;
      service.broadcastMenuUpdated(mockMenu);
      expect(gateway.broadcastToTenant).toHaveBeenCalledWith(
        "t1",
        "menuUpdated",
        mockMenu,
      );
    });

    it("should broadcastMenuPublished to tenant and send notification", () => {
      const mockMenu = { id: "m1", name: "Menu Dia", tenantId: "t1" } as any;
      service.broadcastMenuPublished(mockMenu);
      expect(gateway.broadcastToTenant).toHaveBeenCalledWith(
        "t1",
        "menuPublished",
        mockMenu,
      );
      expect(gateway.broadcastToTenant).toHaveBeenCalledWith(
        "t1",
        "notification",
        NOTIFICATION_SIGNAL,
      );
    });

    const fullNotification = {
      id: "a1",
      type: "WARNING",
      title: "Cambio de precio: Harina",
      message: "De 1.20€ a 1.50€.",
      entityType: "PURCHASE_ORDER",
      entityId: "o1",
      createdAt: new Date("2026-12-02T10:00:00Z"),
      tenantId: "t1",
    } as any;

    it("el aviso a todo el restaurante solo lleva id y fecha", () => {
      service.broadcastNotification(fullNotification);
      expect(gateway.broadcastToTenant).toHaveBeenCalledWith(
        "t1",
        "notification",
        { id: "a1", createdAt: fullNotification.createdAt },
      );
    });

    it("el aviso a un usuario tampoco lleva el contenido", () => {
      service.sendNotificationToUser("u1", fullNotification);
      expect(gateway.sendToUser).toHaveBeenCalledWith("u1", "notification", {
        id: "a1",
        createdAt: fullNotification.createdAt,
      });
    });

    it("should broadcastError to tenant", () => {
      const mockError = { message: "Error" };
      service.broadcastError("t1", mockError);
      expect(gateway.broadcastToTenant).toHaveBeenCalledWith(
        "t1",
        "error",
        mockError,
      );
    });
  });

  describe("Check-In presence", () => {
    it("avisa al tenant sin datos de la persona", () => {
      service.notifyCheckInPresenceChanged("t1");
      expect(gateway.broadcastToTenant).toHaveBeenCalledWith(
        "t1",
        "checkInPresenceChanged",
        { at: expect.any(String) },
      );
    });

    it("un fallo del socket no rompe el fichaje", () => {
      gateway.broadcastToTenant.mockImplementation(() => {
        throw new Error("sin servidor");
      });
      expect(() => service.notifyCheckInPresenceChanged("t1")).not.toThrow();
    });
  });
});
