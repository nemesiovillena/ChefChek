import { Test } from "@nestjs/testing";
import { NotFoundException } from "@nestjs/common";
import { PriceDeviationStatus } from "@prisma/client";
import { PriceAgreementService } from "./price-agreement.service";
import { NotificationsService } from "../../core/notifications.service";
import { PrismaService } from "../../../common/services/prisma.service";

describe("PriceAgreementService", () => {
  let service: PriceAgreementService;

  const prismaMock = {
    configuration: { findUnique: jest.fn(), upsert: jest.fn() },
    productSupplierOffer: { findFirst: jest.fn() },
    priceDeviation: {
      create: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
    },
  };
  const notificationsMock = { createNotification: jest.fn() };

  const tenantId = "t1";

  beforeEach(async () => {
    jest.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        PriceAgreementService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: NotificationsService, useValue: notificationsMock },
      ],
    }).compile();
    service = module.get(PriceAgreementService);
  });

  describe("detectDeviation (pura)", () => {
    it("sin agreedPrice → null (comportamiento actual intacto)", () => {
      expect(
        PriceAgreementService.detectDeviation(
          { agreedPrice: null, agreedUntil: null },
          12,
          0,
        ),
      ).toBeNull();
    });

    it("pactado 0 (oferta creada sin precio) → null, no divide por 0", () => {
      expect(
        PriceAgreementService.detectDeviation(
          { agreedPrice: 0, agreedUntil: null },
          1.9,
          0,
        ),
      ).toBeNull();
    });

    it("pactado caducado (agreedUntil pasado) → null, no evalúa", () => {
      const now = new Date("2026-07-15");
      const result = PriceAgreementService.detectDeviation(
        { agreedPrice: 10, agreedUntil: new Date("2026-07-01") },
        12,
        0,
        now,
      );
      expect(result).toBeNull();
    });

    it("pactado vigente (agreedUntil futuro) sí evalúa", () => {
      const now = new Date("2026-07-15");
      const result = PriceAgreementService.detectDeviation(
        { agreedPrice: 10, agreedUntil: new Date("2026-08-01") },
        12,
        0,
        now,
      );
      expect(result).not.toBeNull();
    });

    it("recibido dentro de tolerancia → null", () => {
      // pactado 10, tolerancia 5% → umbral 10.5; recibido 10.4 no desvía
      expect(
        PriceAgreementService.detectDeviation(
          { agreedPrice: 10, agreedUntil: null },
          10.4,
          5,
        ),
      ).toBeNull();
    });

    it("recibido supera tolerancia → devuelve % de desviación", () => {
      const result = PriceAgreementService.detectDeviation(
        { agreedPrice: 10, agreedUntil: null },
        12,
        0,
      );
      expect(result?.deviationPercent).toBeCloseTo(20, 5);
    });

    it("recibido igual al umbral exacto → null (no estrictamente mayor)", () => {
      expect(
        PriceAgreementService.detectDeviation(
          { agreedPrice: 10, agreedUntil: null },
          10.5,
          5,
        ),
      ).toBeNull();
    });

    it.each([
      ["neto de 8 barriles repartido por unidad", 57.4, 57.4025],
      ["neto de 15 cajas repartido por unidad", 17.15, 257.26 / 15],
      ["residuo de coma flotante", 9.95, 9.950000000000001],
    ])("ignora el redondeo: %s", (_case, agreedPrice, receivedPrice) => {
      expect(
        PriceAgreementService.detectDeviation(
          { agreedPrice, agreedUntil: null },
          receivedPrice,
          0,
        ),
      ).toBeNull();
    });

    it.each([
      ["un céntimo justo", 2.64, 2.65],
      ["un céntimo justo en un precio alto", 21.04, 21.05],
      ["menos de un céntimo en un artículo muy barato", 0.02, 0.0233],
      ["un artículo muy barato que cuadruplica su precio", 0.002, 0.008],
    ])("sigue avisando de %s", (_case, agreedPrice, receivedPrice) => {
      expect(
        PriceAgreementService.detectDeviation(
          { agreedPrice, agreedUntil: null },
          receivedPrice,
          0,
        ),
      ).not.toBeNull();
    });
  });

  describe("evaluateAndRecord", () => {
    it("sin oferta encontrada → no-op (no crea desviación ni notifica)", async () => {
      prismaMock.productSupplierOffer.findFirst.mockResolvedValue(null);
      await service.evaluateAndRecord(tenantId, "offer-1", 12, {
        productName: "Salmón",
        supplierName: "Doria",
      });
      expect(prismaMock.priceDeviation.create).not.toHaveBeenCalled();
      expect(notificationsMock.createNotification).not.toHaveBeenCalled();
    });

    it("sin agreedPrice → no-op", async () => {
      prismaMock.productSupplierOffer.findFirst.mockResolvedValue({
        agreedPrice: null,
        agreedUntil: null,
      });
      await service.evaluateAndRecord(tenantId, "offer-1", 12, {
        productName: "Salmón",
        supplierName: "Doria",
      });
      expect(prismaMock.priceDeviation.create).not.toHaveBeenCalled();
    });

    it("desviación real: crea PriceDeviation + notifica con mensaje accionable", async () => {
      prismaMock.productSupplierOffer.findFirst.mockResolvedValue({
        agreedPrice: 10.4,
        agreedUntil: null,
      });
      prismaMock.configuration.findUnique.mockResolvedValue(null); // tolerancia default 0
      prismaMock.priceDeviation.create.mockResolvedValue({ id: "dev-1" });

      await service.evaluateAndRecord(tenantId, "offer-1", 12, {
        albaranId: "alb-1",
        productName: "Salmón",
        supplierName: "Doria",
        albaranLabel: "ALB-23",
      });

      expect(prismaMock.priceDeviation.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          tenantId,
          offerId: "offer-1",
          albaranId: "alb-1",
          agreedPrice: 10.4,
          receivedPrice: 12,
        }),
      });
      expect(notificationsMock.createNotification).toHaveBeenCalledWith(
        tenantId,
        expect.objectContaining({ type: "PRICE_AGREEMENT_DEVIATION" }),
      );
      const [, payload] = notificationsMock.createNotification.mock.calls[0];
      expect(payload.message).toContain("10.40€");
      expect(payload.message).toContain("12.00€");
      expect(payload.message).toContain("ALB-23");
    });

    it("caja 3 × 5 l: compara el precio de la caja pasado a €/l con el pacto en €/l", async () => {
      prismaMock.productSupplierOffer.findFirst.mockResolvedValue({
        agreedPrice: 2.25,
        agreedUntil: null,
        unitSize: 15,
        referenceUnit: "litro",
      });
      prismaMock.configuration.findUnique.mockResolvedValue(null);
      prismaMock.priceDeviation.create.mockResolvedValue({ id: "dev-1" });

      // 34,50 €/caja = 2,30 €/l frente a 2,25 €/l pactado.
      await service.evaluateAndRecord(tenantId, "offer-1", 34.5, {
        productName: "Aceite jet",
        supplierName: "Jet Extramar",
      });

      expect(prismaMock.priceDeviation.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          agreedPrice: 2.25,
          receivedPrice: 2.3,
        }),
      });
      const [, payload] = notificationsMock.createNotification.mock.calls[0];
      expect(payload.message).toContain("pactado 2.25€/l");
      expect(payload.message).toContain("recibido 2.30€/l");
    });

    it("dentro del pacto en €/l no registra nada aunque el precio de la caja sea alto", async () => {
      prismaMock.productSupplierOffer.findFirst.mockResolvedValue({
        agreedPrice: 2.3,
        agreedUntil: null,
        unitSize: 15,
        referenceUnit: "litro",
      });
      prismaMock.configuration.findUnique.mockResolvedValue(null);

      await service.evaluateAndRecord(tenantId, "offer-1", 34.5, {
        productName: "Aceite jet",
        supplierName: "Jet Extramar",
      });

      expect(prismaMock.priceDeviation.create).not.toHaveBeenCalled();
    });

    it("usa el client `tx` cuando se pasa (lee su propia escritura dentro de la misma transacción)", async () => {
      const txMock = {
        productSupplierOffer: {
          findFirst: jest
            .fn()
            .mockResolvedValue({ agreedPrice: 5, agreedUntil: null }),
        },
        configuration: { findUnique: jest.fn().mockResolvedValue(null) },
        priceDeviation: {
          create: jest.fn().mockResolvedValue({ id: "dev-2" }),
        },
      };

      await service.evaluateAndRecord(
        tenantId,
        "offer-1",
        8,
        { productName: "Salmón", supplierName: "Doria" },
        txMock as any,
      );

      expect(txMock.productSupplierOffer.findFirst).toHaveBeenCalled();
      expect(txMock.priceDeviation.create).toHaveBeenCalled();
      expect(prismaMock.productSupplierOffer.findFirst).not.toHaveBeenCalled();
    });
  });

  describe("getTolerance / setTolerance", () => {
    it("sin configuración → tolerancia por defecto 0", async () => {
      prismaMock.configuration.findUnique.mockResolvedValue(null);
      await expect(service.getTolerance(tenantId)).resolves.toBe(0);
    });

    it("con configuración guardada → devuelve el valor numérico", async () => {
      prismaMock.configuration.findUnique.mockResolvedValue({ value: "5" });
      await expect(service.getTolerance(tenantId)).resolves.toBe(5);
    });

    it("setTolerance hace upsert con la clave de tolerancia", async () => {
      prismaMock.configuration.upsert.mockResolvedValue({});
      await service.setTolerance(tenantId, 7, "user-1");
      expect(prismaMock.configuration.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            tenantId_key: { tenantId, key: "compras.price_tolerance_percent" },
          },
        }),
      );
    });
  });

  describe("updateStatus", () => {
    it("404 si la desviación no es del tenant", async () => {
      prismaMock.priceDeviation.findFirst.mockResolvedValue(null);
      await expect(
        service.updateStatus(tenantId, "dev-1", {
          status: PriceDeviationStatus.RESUELTA,
        }),
      ).rejects.toThrow(NotFoundException);
    });

    it("persiste el nuevo estado y la nota", async () => {
      prismaMock.priceDeviation.findFirst.mockResolvedValue({ id: "dev-1" });
      prismaMock.priceDeviation.update.mockResolvedValue({ id: "dev-1" });

      await service.updateStatus(tenantId, "dev-1", {
        status: PriceDeviationStatus.RECLAMADA,
        note: "Enviado email al proveedor",
      });

      expect(prismaMock.priceDeviation.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "dev-1" },
          data: {
            status: PriceDeviationStatus.RECLAMADA,
            note: "Enviado email al proveedor",
          },
        }),
      );
    });
  });

  describe("findAll", () => {
    it("filtra por supplierId vía la relación offer", async () => {
      prismaMock.priceDeviation.findMany.mockResolvedValue([]);
      await service.findAll(tenantId, { supplierId: "sup-1" } as any);
      expect(prismaMock.priceDeviation.findMany.mock.calls[0][0].where).toEqual(
        expect.objectContaining({
          tenantId,
          offer: { supplierId: "sup-1" },
        }),
      );
    });
  });
});
