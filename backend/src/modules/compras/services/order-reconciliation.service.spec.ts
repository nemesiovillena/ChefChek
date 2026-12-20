import { Test } from "@nestjs/testing";
import { LineStatus, PurchaseOrderStatus } from "@prisma/client";
import { OrderReconciliationService } from "./order-reconciliation.service";
import { PurchaseOrderStatusService } from "./purchase-order-status.service";
import { PrismaService } from "../../../common/services/prisma.service";

describe("OrderReconciliationService", () => {
  let service: OrderReconciliationService;

  const prismaMock = {
    albaran: { findFirst: jest.fn(), count: jest.fn() },
    albaranLine: { findMany: jest.fn() },
    purchaseOrder: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    purchaseOrderLine: {
      update: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
    product: { findMany: jest.fn(), update: jest.fn() },
    purchaseOrderEvent: {
      findFirst: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      create: jest.fn(),
    },
    $transaction: jest.fn(async (ops: unknown[]) => Promise.all(ops as any)),
  };
  const statusServiceMock = {
    transition: jest.fn(),
    notifyPartialReception: jest.fn(),
    reopenAsSent: jest.fn(),
  };

  const tenantId = "t1";

  beforeEach(async () => {
    jest.clearAllMocks();
    // Por defecto sin unitsPerFormat registrado → fallback a 1 (sin
    // conversión), para no romper los tests que no cubren formato de compra.
    prismaMock.product.findMany.mockResolvedValue([]);
    const module = await Test.createTestingModule({
      providers: [
        OrderReconciliationService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: PurchaseOrderStatusService, useValue: statusServiceMock },
      ],
    }).compile();
    service = module.get(OrderReconciliationService);
  });

  describe("suggestOrders", () => {
    it("filtra por proveedor, estado ENVIADO/RECIBIDO_PARCIAL y ventana ±7 días", async () => {
      prismaMock.purchaseOrder.findMany.mockResolvedValue([]);
      await service.suggestOrders(tenantId, "sup-1", new Date("2026-07-15"));

      const args = prismaMock.purchaseOrder.findMany.mock.calls[0][0];
      expect(args.where.supplierId).toBe("sup-1");
      expect(args.where.status.in).toEqual([
        PurchaseOrderStatus.ENVIADO,
        PurchaseOrderStatus.RECIBIDO_PARCIAL,
      ]);
      expect(args.where.sentAt.gte).toEqual(new Date("2026-07-08"));
      expect(args.where.sentAt.lte).toEqual(new Date("2026-07-22"));
    });
  });

  describe("reconcileFromAlbaran", () => {
    it("no vuelve a sumar un albarán ya conciliado (confirmar de nuevo tras un fallo)", async () => {
      prismaMock.albaran.findFirst.mockResolvedValue({
        id: "a1",
        purchaseOrderId: "o1",
        internalNumber: "ALB-0001",
        lines: [
          {
            lineStatus: "CONFIRMADO",
            matchedProductId: "p1",
            quantity: 8,
            unit: "ud",
            unitPrice: 5,
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        orderNumber: "PED-0066",
        status: "RECIBIDO",
        lines: [
          {
            id: "l1",
            productId: "p1",
            quantity: 8,
            unit: "Manojo",
            receivedQuantity: 8,
          },
        ],
      });
      prismaMock.purchaseOrderEvent.count.mockResolvedValueOnce(1);

      await service.reconcileFromAlbaran("a1", "t1");

      expect(prismaMock.purchaseOrderEvent.count).toHaveBeenCalledWith({
        where: {
          orderId: "o1",
          type: "ALBARAN_RECONCILED",
          payload: { path: ["albaranId"], equals: "a1" },
        },
      });
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it("no-op si el albarán no tiene purchaseOrderId (flujo sin pedido intacto)", async () => {
      prismaMock.albaran.findFirst.mockResolvedValue({
        id: "a1",
        purchaseOrderId: null,
        lines: [],
      });
      await service.reconcileFromAlbaran("a1", tenantId);
      expect(prismaMock.purchaseOrder.findFirst).not.toHaveBeenCalled();
    });

    it("no-op si ninguna línea confirmada coincide con productos del pedido", async () => {
      prismaMock.albaran.findFirst.mockResolvedValue({
        id: "a1",
        purchaseOrderId: "o1",
        lines: [
          {
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "p-otro",
            quantity: 5,
            unitPrice: 10,
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        orderNumber: "PED-0001",
        status: PurchaseOrderStatus.ENVIADO,
        lines: [
          { id: "l1", productId: "p1", quantity: 5, receivedQuantity: null },
        ],
      });
      await service.reconcileFromAlbaran("a1", tenantId);
      expect(prismaMock.purchaseOrderLine.update).not.toHaveBeenCalled();
      expect(statusServiceMock.transition).not.toHaveBeenCalled();
    });

    it("recepción completa en un solo albarán → RECIBIDO", async () => {
      prismaMock.albaran.findFirst.mockResolvedValue({
        id: "a1",
        purchaseOrderId: "o1",
        lines: [
          {
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "p1",
            quantity: 10,
            unitPrice: 12,
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        orderNumber: "PED-0001",
        status: PurchaseOrderStatus.ENVIADO,
        lines: [
          { id: "l1", productId: "p1", quantity: 10, receivedQuantity: null },
        ],
      });
      prismaMock.purchaseOrderLine.update.mockResolvedValue({});
      prismaMock.purchaseOrderLine.findMany.mockResolvedValue([
        { id: "l1", quantity: 10, receivedQuantity: 10, receivedPrice: 12 },
      ]);
      prismaMock.purchaseOrder.update.mockResolvedValue({});
      statusServiceMock.transition.mockResolvedValue({});

      await service.reconcileFromAlbaran("a1", tenantId);

      expect(prismaMock.purchaseOrderLine.update).toHaveBeenCalledWith({
        where: { id: "l1" },
        data: {
          receivedQuantity: 10,
          receivedPrice: 12,
          receivedSourceQuantity: null,
          receivedSourceUnit: null,
        },
      });
      expect(prismaMock.purchaseOrder.update).toHaveBeenCalledWith({
        where: { id: "o1" },
        data: { receivedTotal: 120, staleAlertSentAt: null },
      });
      expect(statusServiceMock.transition).toHaveBeenCalledWith(
        tenantId,
        "o1",
        PurchaseOrderStatus.RECIBIDO,
        undefined,
      );
    });

    it("recepción parcial → RECIBIDO_PARCIAL; segundo albarán acumula hasta RECIBIDO", async () => {
      // Primer albarán: 4 de 10
      prismaMock.albaran.findFirst.mockResolvedValueOnce({
        id: "a1",
        purchaseOrderId: "o1",
        lines: [
          {
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "p1",
            quantity: 4,
            unitPrice: 12,
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValueOnce({
        id: "o1",
        orderNumber: "PED-0001",
        status: PurchaseOrderStatus.ENVIADO,
        lines: [
          { id: "l1", productId: "p1", quantity: 10, receivedQuantity: null },
        ],
      });
      prismaMock.purchaseOrderLine.findMany.mockResolvedValueOnce([
        { id: "l1", quantity: 10, receivedQuantity: 4, receivedPrice: 12 },
      ]);

      await service.reconcileFromAlbaran("a1", tenantId);
      expect(statusServiceMock.transition).toHaveBeenCalledWith(
        tenantId,
        "o1",
        PurchaseOrderStatus.RECIBIDO_PARCIAL,
        undefined,
      );

      // Segundo albarán: completa con 6 más (acumulando sobre receivedQuantity=4)
      jest.clearAllMocks();
      prismaMock.albaran.findFirst.mockResolvedValueOnce({
        id: "a2",
        purchaseOrderId: "o1",
        lines: [
          {
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "p1",
            quantity: 6,
            unitPrice: 13,
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValueOnce({
        id: "o1",
        orderNumber: "PED-0001",
        status: PurchaseOrderStatus.RECIBIDO_PARCIAL,
        lines: [
          { id: "l1", productId: "p1", quantity: 10, receivedQuantity: 4 },
        ],
      });
      prismaMock.purchaseOrderLine.findMany.mockResolvedValueOnce([
        { id: "l1", quantity: 10, receivedQuantity: 10, receivedPrice: 13 },
      ]);

      await service.reconcileFromAlbaran("a2", tenantId);

      expect(prismaMock.purchaseOrderLine.update).toHaveBeenCalledWith({
        where: { id: "l1" },
        data: {
          receivedQuantity: 10,
          receivedPrice: 13,
          receivedSourceQuantity: null,
          receivedSourceUnit: null,
        },
      });
      expect(statusServiceMock.transition).toHaveBeenCalledWith(
        tenantId,
        "o1",
        PurchaseOrderStatus.RECIBIDO,
        undefined,
      );
    });

    it("convierte unidades reales del albarán a formato de compra (1 caja de 10 uds pedida, 10 uds facturadas)", async () => {
      prismaMock.product.findMany.mockResolvedValue([
        { id: "p1", unitsPerFormat: 10 },
      ]);
      prismaMock.albaran.findFirst.mockResolvedValue({
        id: "a1",
        purchaseOrderId: "o1",
        lines: [
          {
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "p1",
            quantity: 10, // 10 uds facturadas por el proveedor
            unitPrice: 0.5, // precio por ud
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        orderNumber: "PED-0003",
        status: PurchaseOrderStatus.ENVIADO,
        lines: [
          { id: "l1", productId: "p1", quantity: 1, receivedQuantity: null }, // 1 caja pedida
        ],
      });
      prismaMock.purchaseOrderLine.findMany.mockResolvedValue([
        { id: "l1", quantity: 1, receivedQuantity: 1, receivedPrice: 5 },
      ]);

      await service.reconcileFromAlbaran("a1", tenantId);

      expect(prismaMock.purchaseOrderLine.update).toHaveBeenCalledWith({
        where: { id: "l1" },
        data: {
          receivedQuantity: 1,
          receivedPrice: 5, // 10/10 uds = 1 caja; 0.5€ × 10 = 5€/caja
          receivedSourceQuantity: null,
          receivedSourceUnit: null,
        },
      });
      expect(statusServiceMock.transition).toHaveBeenCalledWith(
        tenantId,
        "o1",
        PurchaseOrderStatus.RECIBIDO,
        undefined,
      );
    });

    it("albarán sin columna de unidad que factura por caja con descuento → 1:1 y precio neto", async () => {
      // Albarán real: 2 cajas de pan C/24U a 20,50 € −12% = 36,08 € neto,
      // pedido de 2 cajas a 18,04 €. Antes: 0,083 cajas a 492 €.
      prismaMock.product.findMany.mockResolvedValue([
        {
          id: "p1",
          unitsPerFormat: 24,
          referenceUnit: "ud",
          avgUnitWeight: 0.26,
        },
      ]);
      prismaMock.albaran.findFirst.mockResolvedValue({
        id: "a1",
        purchaseOrderId: "o1",
        lines: [
          {
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "p1",
            quantity: 2,
            unit: "ud", // valor por defecto: el papel no trae unidad
            unitPrice: 20.5, // bruto
            totalPrice: 36.08, // neto con −12%
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        orderNumber: "PED-0010",
        status: PurchaseOrderStatus.ENVIADO,
        lines: [
          {
            id: "l1",
            productId: "p1",
            quantity: 2,
            unit: "Caja",
            expectedPrice: 18.04,
            receivedQuantity: null,
          },
        ],
      });
      prismaMock.purchaseOrderLine.findMany.mockResolvedValue([
        {
          id: "l1",
          quantity: 2,
          unit: "Caja",
          receivedQuantity: 2,
          receivedPrice: 18.04,
        },
      ]);

      await service.reconcileFromAlbaran("a1", tenantId);

      const { data } = prismaMock.purchaseOrderLine.update.mock.calls[0][0];
      expect(data.receivedQuantity).toBe(2);
      expect(data.receivedPrice).toBeCloseTo(18.04);
      expect(prismaMock.product.update).not.toHaveBeenCalled();
      expect(statusServiceMock.transition).toHaveBeenCalledWith(
        tenantId,
        "o1",
        PurchaseOrderStatus.RECIBIDO,
        undefined,
      );
    });

    it("pedido en ud + albarán en kg con peso medio aprendido → convierte y marca RECIBIDO", async () => {
      prismaMock.product.findMany.mockResolvedValue([
        {
          id: "p1",
          unitsPerFormat: 1,
          referenceUnit: "kilo",
          avgUnitWeight: 0.37,
        },
      ]);
      prismaMock.albaran.findFirst.mockResolvedValue({
        id: "a1",
        purchaseOrderId: "o1",
        lines: [
          {
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "p1",
            quantity: 7.4, // kg servidos
            unit: "kg",
            unitPrice: 5, // €/kg
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        orderNumber: "PED-0004",
        status: PurchaseOrderStatus.ENVIADO,
        lines: [
          {
            id: "l1",
            productId: "p1",
            quantity: 20,
            unit: "ud",
            expectedPrice: 1.85,
            receivedQuantity: null,
          },
        ],
      });
      prismaMock.purchaseOrderLine.findMany.mockResolvedValue([
        {
          id: "l1",
          quantity: 20,
          unit: "ud",
          receivedQuantity: 20,
          receivedPrice: 1.85,
          receivedSourceUnit: "kg",
        },
      ]);

      await service.reconcileFromAlbaran("a1", tenantId);

      const updateArgs = prismaMock.purchaseOrderLine.update.mock.calls[0][0];
      expect(updateArgs.data.receivedQuantity).toBeCloseTo(20); // 7,4 kg ÷ 0,37
      expect(updateArgs.data.receivedPrice).toBeCloseTo(1.85); // 5 €/kg × 0,37
      expect(updateArgs.data.receivedSourceQuantity).toBeCloseTo(7.4);
      expect(updateArgs.data.receivedSourceUnit).toBe("kg");
      expect(prismaMock.product.update).not.toHaveBeenCalled(); // ya había peso: no se toca
      expect(statusServiceMock.transition).toHaveBeenCalledWith(
        tenantId,
        "o1",
        PurchaseOrderStatus.RECIBIDO,
        undefined,
      );
    });

    it("primera recepción cruzada sin peso → aprende del ratio de precios y cuadra en el mismo run", async () => {
      prismaMock.product.findMany.mockResolvedValue([
        {
          id: "p1",
          unitsPerFormat: 1,
          referenceUnit: "kilo",
          avgUnitWeight: null,
        },
      ]);
      prismaMock.albaran.findFirst.mockResolvedValue({
        id: "a1",
        purchaseOrderId: "o1",
        lines: [
          {
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "p1",
            quantity: 7.4,
            unit: "kg",
            unitPrice: 5,
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        orderNumber: "PED-0005",
        status: PurchaseOrderStatus.ENVIADO,
        lines: [
          {
            id: "l1",
            productId: "p1",
            quantity: 20,
            unit: "ud",
            expectedPrice: 1.85,
            receivedQuantity: null,
          },
        ],
      });
      prismaMock.purchaseOrderLine.findMany.mockResolvedValue([
        {
          id: "l1",
          quantity: 20,
          unit: "ud",
          receivedQuantity: 20,
          receivedPrice: 1.85,
          receivedSourceUnit: "kg",
        },
      ]);

      await service.reconcileFromAlbaran("a1", tenantId);

      const productArgs = prismaMock.product.update.mock.calls[0][0];
      expect(productArgs.where.id).toBe("p1");
      expect(productArgs.data.avgUnitWeight).toBeCloseTo(0.37); // 1,85 €/ud ÷ 5 €/kg
      const updateArgs = prismaMock.purchaseOrderLine.update.mock.calls[0][0];
      expect(updateArgs.data.receivedQuantity).toBeCloseTo(20);
      expect(statusServiceMock.transition).toHaveBeenCalledWith(
        tenantId,
        "o1",
        PurchaseOrderStatus.RECIBIDO,
        undefined,
      );
    });

    it("sin peso y sin precios fiables → comportamiento histórico (kg crudos como uds, sin aprender)", async () => {
      prismaMock.product.findMany.mockResolvedValue([
        {
          id: "p1",
          unitsPerFormat: 1,
          referenceUnit: "kilo",
          avgUnitWeight: null,
        },
      ]);
      prismaMock.albaran.findFirst.mockResolvedValue({
        id: "a1",
        purchaseOrderId: "o1",
        lines: [
          {
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "p1",
            quantity: 7.4,
            unit: "kg",
            unitPrice: 5,
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        orderNumber: "PED-0006",
        status: PurchaseOrderStatus.ENVIADO,
        lines: [
          {
            id: "l1",
            productId: "p1",
            quantity: 20,
            unit: "ud",
            expectedPrice: null,
            receivedQuantity: null,
          },
        ],
      });
      prismaMock.purchaseOrderLine.findMany.mockResolvedValue([
        {
          id: "l1",
          quantity: 20,
          unit: "ud",
          receivedQuantity: 7.4,
          receivedPrice: 5,
          receivedSourceUnit: null,
        },
      ]);

      await service.reconcileFromAlbaran("a1", tenantId);

      expect(prismaMock.product.update).not.toHaveBeenCalled();
      const updateArgs = prismaMock.purchaseOrderLine.update.mock.calls[0][0];
      expect(updateArgs.data.receivedQuantity).toBeCloseTo(7.4); // sin puente: número crudo
      expect(statusServiceMock.transition).toHaveBeenCalledWith(
        tenantId,
        "o1",
        PurchaseOrderStatus.RECIBIDO_PARCIAL,
        undefined,
      );
    });

    it("pedido en kilos + albarán en uds (inverso) → convierte con el peso aprendido", async () => {
      prismaMock.product.findMany.mockResolvedValue([
        {
          id: "p1",
          unitsPerFormat: 1,
          referenceUnit: "kilo",
          avgUnitWeight: 0.37,
        },
      ]);
      prismaMock.albaran.findFirst.mockResolvedValue({
        id: "a1",
        purchaseOrderId: "o1",
        lines: [
          {
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "p1",
            quantity: 20, // uds servidas
            unit: "ud",
            unitPrice: 1.85,
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        orderNumber: "PED-0007",
        status: PurchaseOrderStatus.ENVIADO,
        lines: [
          {
            id: "l1",
            productId: "p1",
            quantity: 7.4,
            unit: "kilo",
            expectedPrice: 5,
            receivedQuantity: null,
          },
        ],
      });
      prismaMock.purchaseOrderLine.findMany.mockResolvedValue([
        {
          id: "l1",
          quantity: 7.4,
          unit: "kilo",
          receivedQuantity: 7.4,
          receivedPrice: 5,
          receivedSourceUnit: "ud",
        },
      ]);

      await service.reconcileFromAlbaran("a1", tenantId);

      const updateArgs = prismaMock.purchaseOrderLine.update.mock.calls[0][0];
      expect(updateArgs.data.receivedQuantity).toBeCloseTo(7.4); // 20 ud × 0,37
      expect(updateArgs.data.receivedPrice).toBeCloseTo(5); // 1,85 €/ud ÷ 0,37 kg/ud
      expect(updateArgs.data.receivedSourceQuantity).toBeCloseTo(20);
      expect(updateArgs.data.receivedSourceUnit).toBe("ud");
      expect(statusServiceMock.transition).toHaveBeenCalledWith(
        tenantId,
        "o1",
        PurchaseOrderStatus.RECIBIDO,
        undefined,
      );
    });

    it("cobertura con tolerancia del 10% en líneas convertidas cruzadas (18,5/20 ud → RECIBIDO)", async () => {
      prismaMock.product.findMany.mockResolvedValue([
        {
          id: "p1",
          unitsPerFormat: 1,
          referenceUnit: "kilo",
          avgUnitWeight: 0.37,
        },
      ]);
      prismaMock.albaran.findFirst.mockResolvedValue({
        id: "a1",
        purchaseOrderId: "o1",
        lines: [
          {
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "p1",
            quantity: 6.85,
            unit: "kg",
            unitPrice: 5,
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        orderNumber: "PED-0008",
        status: PurchaseOrderStatus.ENVIADO,
        lines: [
          {
            id: "l1",
            productId: "p1",
            quantity: 20,
            unit: "ud",
            expectedPrice: 1.85,
            receivedQuantity: null,
          },
        ],
      });
      // 6,85 kg ÷ 0,37 = 18,51 ud: 7,4% por debajo de 20 → dentro del ±10%
      prismaMock.purchaseOrderLine.findMany.mockResolvedValue([
        {
          id: "l1",
          quantity: 20,
          unit: "ud",
          receivedQuantity: 18.51,
          receivedPrice: 1.85,
          receivedSourceUnit: "kg",
        },
      ]);

      await service.reconcileFromAlbaran("a1", tenantId);

      expect(statusServiceMock.transition).toHaveBeenCalledWith(
        tenantId,
        "o1",
        PurchaseOrderStatus.RECIBIDO,
        undefined,
      );
    });

    it("no transiciona si el estado calculado no cambia (recepción ya registrada)", async () => {
      prismaMock.albaran.findFirst.mockResolvedValue({
        id: "a1",
        purchaseOrderId: "o1",
        lines: [
          {
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "p1",
            quantity: 3,
            unitPrice: 12,
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        orderNumber: "PED-0001",
        status: PurchaseOrderStatus.RECIBIDO_PARCIAL,
        lines: [
          { id: "l1", productId: "p1", quantity: 10, receivedQuantity: 4 },
        ],
      });
      prismaMock.purchaseOrderLine.findMany.mockResolvedValue([
        { id: "l1", quantity: 10, receivedQuantity: 7, receivedPrice: 12 },
      ]);

      await service.reconcileFromAlbaran("a1", tenantId);

      expect(statusServiceMock.transition).not.toHaveBeenCalled();
    });

    it("pedido cerrado anticipado (RECIBIDO con líneas incompletas) + albarán tardío parcial → acumula sin tocar el estado", async () => {
      // Cierre RECIBIDO_PARCIAL → RECIBIDO aceptando 4/10; llega otro albarán
      // con 3 más. El recálculo daría RECIBIDO_PARCIAL, transición que no
      // existe desde RECIBIDO y cuyo 400 tumbaba la confirmación del albarán.
      prismaMock.albaran.findFirst.mockResolvedValue({
        id: "a2",
        purchaseOrderId: "o1",
        lines: [
          {
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "p1",
            quantity: 3,
            unitPrice: 12,
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        orderNumber: "PED-0009",
        status: PurchaseOrderStatus.RECIBIDO,
        lines: [
          { id: "l1", productId: "p1", quantity: 10, receivedQuantity: 4 },
        ],
      });
      prismaMock.purchaseOrderLine.findMany.mockResolvedValue([
        { id: "l1", quantity: 10, receivedQuantity: 7, receivedPrice: 12 },
      ]);

      // Lo cerró un usuario a mano: no se avisa de faltas.
      prismaMock.purchaseOrderEvent.findFirst.mockResolvedValue({
        userId: "u1",
        payload: { from: "RECIBIDO_PARCIAL", to: "RECIBIDO" },
      });

      await service.reconcileFromAlbaran("a2", tenantId);

      expect(statusServiceMock.notifyPartialReception).not.toHaveBeenCalled();
      // Las cantidades/importes sí se acumulan (el stock ya está asentado)…
      expect(prismaMock.purchaseOrderLine.update).toHaveBeenCalledWith({
        where: { id: "l1" },
        data: {
          receivedQuantity: 7,
          receivedPrice: 12,
          receivedSourceQuantity: null,
          receivedSourceUnit: null,
        },
      });
      expect(prismaMock.purchaseOrder.update).toHaveBeenCalledWith({
        where: { id: "o1" },
        data: { receivedTotal: 84, staleAlertSentAt: null },
      });
      // …pero el estado terminal no se toca (sin RECIBIDO → RECIBIDO_PARCIAL).
      expect(statusServiceMock.transition).not.toHaveBeenCalled();
    });

    it("pedido CANCELADO + albarán confirmado → acumula sin intentar transición", async () => {
      prismaMock.albaran.findFirst.mockResolvedValue({
        id: "a3",
        purchaseOrderId: "o1",
        lines: [
          {
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "p1",
            quantity: 5,
            unitPrice: 12,
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        orderNumber: "PED-0010",
        status: PurchaseOrderStatus.CANCELADO,
        lines: [
          { id: "l1", productId: "p1", quantity: 10, receivedQuantity: null },
        ],
      });
      prismaMock.purchaseOrderLine.findMany.mockResolvedValue([
        { id: "l1", quantity: 10, receivedQuantity: 5, receivedPrice: 12 },
      ]);

      await service.reconcileFromAlbaran("a3", tenantId);

      expect(prismaMock.purchaseOrderLine.update).toHaveBeenCalled();
      expect(statusServiceMock.transition).not.toHaveBeenCalled();
    });

    it("pedido RECIBIDO al llegar la mercancía + albarán confirmado con faltas → avisa sin tocar el estado", async () => {
      prismaMock.albaran.findFirst.mockResolvedValue({
        id: "a4",
        purchaseOrderId: "o1",
        lines: [
          {
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "p1",
            quantity: 6,
            unitPrice: 12,
          },
        ],
      });
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        orderNumber: "PED-0011",
        status: PurchaseOrderStatus.RECIBIDO,
        lines: [
          { id: "l1", productId: "p1", quantity: 10, receivedQuantity: null },
        ],
      });
      prismaMock.purchaseOrderLine.findMany.mockResolvedValue([
        { id: "l1", quantity: 10, receivedQuantity: 6, receivedPrice: 12 },
      ]);
      prismaMock.purchaseOrderEvent.findFirst.mockResolvedValue({
        userId: null,
        payload: { from: "ENVIADO", to: "RECIBIDO" },
      });

      await service.reconcileFromAlbaran("a4", tenantId);

      expect(statusServiceMock.transition).not.toHaveBeenCalled();
      expect(statusServiceMock.notifyPartialReception).toHaveBeenCalledWith(
        tenantId,
        "o1",
      );
    });
  });

  describe("markReceivedOnArrival", () => {
    it.each([
      PurchaseOrderStatus.ENVIADO,
      PurchaseOrderStatus.RECIBIDO_PARCIAL,
    ])("pedido %s → RECIBIDO como transición del sistema", async (status) => {
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        status,
      });

      await service.markReceivedOnArrival(tenantId, "o1", "ALB-0200");

      expect(statusServiceMock.transition).toHaveBeenCalledWith(
        tenantId,
        "o1",
        PurchaseOrderStatus.RECIBIDO,
        undefined,
        "Mercancía recibida (albarán ALB-0200)",
      );
    });

    it.each([
      PurchaseOrderStatus.BORRADOR,
      PurchaseOrderStatus.RECIBIDO,
      PurchaseOrderStatus.CANCELADO,
    ])("pedido %s → no se toca", async (status) => {
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        status,
      });

      await service.markReceivedOnArrival(tenantId, "o1", "ALB-0200");

      expect(statusServiceMock.transition).not.toHaveBeenCalled();
    });

    it("avisa en el acto de los artículos del pedido que no vienen en el albarán", async () => {
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        status: PurchaseOrderStatus.ENVIADO,
      });
      prismaMock.albaranLine.findMany.mockResolvedValue([
        { matchedProductId: "p-azucar" },
      ]);
      prismaMock.purchaseOrderLine.findMany.mockResolvedValue([
        {
          productId: "p-azucar",
          quantity: 1,
          unit: "Caja",
          receivedQuantity: null,
          receivedSourceUnit: null,
          product: { name: "Azúcar" },
        },
        {
          productId: "p-tomillo",
          quantity: 1,
          unit: "Bote",
          receivedQuantity: null,
          receivedSourceUnit: null,
          product: { name: "Tomillo" },
        },
      ]);

      await service.markReceivedOnArrival(tenantId, "o1", "ALB-0359", "alb-1");

      expect(prismaMock.albaranLine.findMany.mock.calls[0][0].where).toEqual(
        expect.objectContaining({
          albaranId: "alb-1",
          lineStatus: { not: LineStatus.RECHAZADO },
        }),
      );
      expect(statusServiceMock.notifyPartialReception).toHaveBeenCalledWith(
        tenantId,
        "o1",
        [{ name: "Tomillo", quantity: 1, unit: "Bote", received: null }],
        "No ha llegado todo el pedido",
      );
    });

    it("cuenta como llegado el artículo sugerido aunque la línea aún no esté vinculada", async () => {
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        status: PurchaseOrderStatus.ENVIADO,
      });
      prismaMock.albaranLine.findMany.mockResolvedValue([
        { matchedProductId: null, suggestedProductId: "p-apio" },
        { matchedProductId: null, suggestedProductId: null },
      ]);
      prismaMock.purchaseOrderLine.findMany.mockResolvedValue([
        {
          productId: "p-apio",
          quantity: 1,
          unit: "Manojo",
          receivedQuantity: null,
          receivedSourceUnit: null,
          product: { name: "Apio" },
        },
        {
          productId: "p-chirivia",
          quantity: 1,
          unit: "Bolsa",
          receivedQuantity: null,
          receivedSourceUnit: null,
          product: { name: "Chirivías" },
        },
      ]);

      await service.markReceivedOnArrival(tenantId, "o1", "ALB-0397", "alb-1");

      expect(statusServiceMock.notifyPartialReception).toHaveBeenCalledWith(
        tenantId,
        "o1",
        [{ name: "Chirivías", quantity: 1, unit: "Bolsa", received: null }],
        "No ha llegado todo el pedido",
      );
    });

    it("no avisa si el albarán trae todos los artículos del pedido", async () => {
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({
        id: "o1",
        status: PurchaseOrderStatus.ENVIADO,
      });
      prismaMock.albaranLine.findMany.mockResolvedValue([
        { matchedProductId: "p-azucar" },
      ]);
      prismaMock.purchaseOrderLine.findMany.mockResolvedValue([
        {
          productId: "p-azucar",
          quantity: 1,
          unit: "Caja",
          receivedQuantity: null,
          receivedSourceUnit: null,
          product: { name: "Azúcar" },
        },
      ]);

      await service.markReceivedOnArrival(tenantId, "o1", "ALB-0359", "alb-1");

      expect(statusServiceMock.notifyPartialReception).not.toHaveBeenCalled();
    });
  });

  describe("reopenIfReceivedOnlyOnArrival", () => {
    beforeEach(() => {
      prismaMock.purchaseOrder.findFirst.mockResolvedValue({ id: "o1" });
    });

    it("sin otro albarán ni cantidades recibidas → vuelve a ENVIADO", async () => {
      prismaMock.albaran.count.mockResolvedValue(0);
      prismaMock.purchaseOrderLine.findFirst.mockResolvedValue(null);

      await service.reopenIfReceivedOnlyOnArrival(tenantId, "o1");

      expect(statusServiceMock.reopenAsSent).toHaveBeenCalledWith(
        tenantId,
        "o1",
        expect.any(String),
      );
    });

    it("con recepción real registrada → no se reabre", async () => {
      prismaMock.albaran.count.mockResolvedValue(0);
      prismaMock.purchaseOrderLine.findFirst.mockResolvedValue({ id: "l1" });

      await service.reopenIfReceivedOnlyOnArrival(tenantId, "o1");

      expect(statusServiceMock.reopenAsSent).not.toHaveBeenCalled();
    });

    it("con otro albarán vinculado → no se reabre", async () => {
      prismaMock.albaran.count.mockResolvedValue(1);
      prismaMock.purchaseOrderLine.findFirst.mockResolvedValue(null);

      await service.reopenIfReceivedOnlyOnArrival(tenantId, "o1");

      expect(statusServiceMock.reopenAsSent).not.toHaveBeenCalled();
    });
  });
});
