import { Test } from "@nestjs/testing";
import { PrismaService } from "../../../common/services/prisma.service";
import { NotificationsService } from "../../core/notifications.service";
import { DoubtfulOfferFormatAlertService } from "./doubtful-offer-format-alert.service";

describe("DoubtfulOfferFormatAlertService", () => {
  let service: DoubtfulOfferFormatAlertService;
  const prismaMock = {
    productSupplierOffer: { findMany: jest.fn() },
    alert: { findMany: jest.fn(), updateMany: jest.fn() },
  };
  const notifications = { createNotification: jest.fn() };

  const offer = (
    productId: string,
    supplier: string,
    purchasePrice: number,
    unitSize = 1,
  ) => ({
    tenantId: "t1",
    productId,
    purchasePrice,
    unitSize,
    product: { name: `Artículo ${productId}`, referenceUnit: "kilo" },
    supplier: { name: supplier },
  });

  beforeEach(async () => {
    jest.resetAllMocks();
    prismaMock.alert.findMany.mockResolvedValue([]);
    const module = await Test.createTestingModule({
      providers: [
        DoubtfulOfferFormatAlertService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: NotificationsService, useValue: notifications },
      ],
    }).compile();
    service = module.get(DoubtfulOfferFormatAlertService);
  });

  it("avisa con el precio de cada proveedor, del más barato al más caro", async () => {
    prismaMock.productSupplierOffer.findMany.mockResolvedValue([
      offer("arroz", "Ruiz", 15.98),
      offer("arroz", "Dialvi", 1.62),
    ]);
    await service.checkOfferFormats();
    expect(notifications.createNotification).toHaveBeenCalledTimes(1);
    expect(notifications.createNotification).toHaveBeenCalledWith(
      "t1",
      expect.objectContaining({
        title: "Formato dudoso: Artículo arroz",
        message: expect.stringContaining(
          "Dialvi 1,62 €/kilo, Ruiz 15,98 €/kilo",
        ),
        entityType: "PRODUCT_OFFERS",
        entityId: "arroz",
      }),
    );
  });

  it("no avisa con un solo proveedor ni con diferencias creíbles por kilo", async () => {
    prismaMock.productSupplierOffer.findMany.mockResolvedValue([
      offer("solo", "Ruiz", 3),
      offer("queso", "Nicolás", 6.95),
      offer("queso", "Jet", 11.59, 2),
    ]);
    await service.checkOfferFormats();
    expect(notifications.createNotification).not.toHaveBeenCalled();
  });

  it("no repite el aviso de un artículo ya avisado, aunque esté leído", async () => {
    prismaMock.productSupplierOffer.findMany.mockResolvedValue([
      offer("lejia", "Bioquim", 2.78),
      offer("lejia", "Dialvi", 0.47),
    ]);
    prismaMock.alert.findMany.mockResolvedValue([
      { id: "a1", entityId: "lejia", isRead: true },
    ]);
    await service.checkOfferFormats();
    expect(notifications.createNotification).not.toHaveBeenCalled();
    expect(prismaMock.alert.updateMany).not.toHaveBeenCalled();
  });

  it("al corregir el formato resuelve el aviso y lo quita de los pendientes", async () => {
    prismaMock.productSupplierOffer.findMany.mockResolvedValue([]);
    prismaMock.alert.findMany.mockResolvedValue([
      { id: "a1", entityId: "arroz", isRead: false },
      { id: "a2", entityId: "ajo", isRead: true },
    ]);
    await service.checkOfferFormats();
    expect(prismaMock.alert.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["a1", "a2"] } },
      data: expect.objectContaining({ isResolved: true }),
    });
    expect(prismaMock.alert.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["a1"] } },
      data: expect.objectContaining({ isRead: true }),
    });
  });

  it("si falla el aviso de un artículo sigue con los demás", async () => {
    prismaMock.productSupplierOffer.findMany.mockResolvedValue([
      offer("a", "X", 10),
      offer("a", "Y", 1),
      offer("b", "X", 10),
      offer("b", "Y", 1),
    ]);
    notifications.createNotification.mockRejectedValueOnce(new Error("bd"));
    await service.checkOfferFormats();
    expect(notifications.createNotification).toHaveBeenCalledTimes(2);
  });
});
