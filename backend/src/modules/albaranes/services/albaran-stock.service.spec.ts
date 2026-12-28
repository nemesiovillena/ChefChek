import { Test, TestingModule } from "@nestjs/testing";
import { AlbaranStockService } from "./albaran-stock.service";
import { PrismaService } from "../../../common/services/prisma.service";
import { NotificationsService } from "../../core/notifications.service";
import { ProductSupplierOffersService } from "../../products/product-supplier-offers.service";
import { PriceAgreementService } from "../../compras/services/price-agreement.service";
import { LotService } from "./lot.service";
import { StorageWarehouseService } from "../../almacenes/storage-warehouse.service";
import { LineStatus, LineMatchStatus, AlbaranStatus } from "@prisma/client";
import { CostingConfigService } from "../../costing-config/costing-config.service";

/** Consultas de bloqueo y recuentos que hace todo asiento de stock. */
const withLedgerMocks = (tx: any) => {
  tx.$queryRaw ??= jest.fn();
  tx.inventoryItem ??= { findFirst: jest.fn().mockResolvedValue(null) };
  tx.inventory ??= { findFirst: jest.fn().mockResolvedValue(null) };
  tx.albaran ??= {};
  tx.albaran.update ??= jest.fn();
  tx.albaranLine ??= {};
  tx.albaranLine.update ??= jest.fn();
  return tx;
};

describe("AlbaranStockService", () => {
  let service: AlbaranStockService;
  let prisma: jest.Mocked<PrismaService>;
  let notifications: jest.Mocked<NotificationsService>;
  let productSupplierOffersService: jest.Mocked<ProductSupplierOffersService>;
  let priceAgreementService: { evaluateAndRecord: jest.Mock };
  let lotService: { createLotFromReception: jest.Mock };

  const mockTenantId = "tenant-123";
  const mockAlbaranId = "albaran-123";
  const mockProductId = "product-123";
  const mockWarehouseId = "warehouse-123";

  const getPriceChangeAlertPercentage = jest.fn();
  const resolveForLines = jest.fn();

  beforeEach(async () => {
    getPriceChangeAlertPercentage.mockResolvedValue(10);
    resolveForLines.mockResolvedValue(new Map());
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AlbaranStockService,
        {
          provide: PrismaService,
          useValue: {
            $transaction: jest.fn((fn) =>
              fn({
                stockMovement: {
                  findFirst: jest.fn(),
                  create: jest.fn(),
                },
                albaran: {
                  findFirst: jest.fn(),
                },
                product: {
                  findFirst: jest.fn(),
                  update: jest.fn(),
                  create: jest.fn(),
                },
                stock: {
                  findFirst: jest.fn(),
                  update: jest.fn(),
                  create: jest.fn(),
                },
                albaranLine: {
                  update: jest.fn(),
                },
                productPriceHistory: {
                  create: jest.fn(),
                },
                productSupplierOffer: {
                  findFirst: jest.fn().mockResolvedValue(null),
                },
              }),
            ),
          },
        },
        {
          provide: NotificationsService,
          useValue: {
            createNotification: jest.fn(),
            notifyPriceChange: jest.fn(),
          },
        },
        {
          provide: CostingConfigService,
          useValue: { getPriceChangeAlertPercentage },
        },
        {
          provide: ProductSupplierOffersService,
          useValue: {
            upsertOffer: jest.fn(),
          },
        },
        {
          provide: PriceAgreementService,
          useValue: {
            evaluateAndRecord: jest.fn(),
          },
        },
        {
          provide: StorageWarehouseService,
          useValue: { resolveForLines },
        },
        {
          provide: LotService,
          useValue: {
            createLotFromReception: jest.fn().mockResolvedValue(null),
          },
        },
      ],
    }).compile();

    service = module.get<AlbaranStockService>(AlbaranStockService);
    prisma = module.get(PrismaService);
    notifications = module.get(NotificationsService);
    productSupplierOffersService = module.get(ProductSupplierOffersService);
    priceAgreementService = module.get(PriceAgreementService);
    lotService = module.get(LotService);
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  describe("processStockOnConfirmation", () => {
    it("should skip if stock movements already exist (idempotency)", async () => {
      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue({ id: "existing" }),
        },
        albaran: {
          findFirst: jest
            .fn()
            .mockResolvedValue({ id: mockAlbaranId, lines: [] }),
        },
        product: { findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
        stock: { findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(mockTx.stockMovement.findFirst).toHaveBeenCalledWith({
        where: { reason: { contains: mockAlbaranId } },
      });
      expect(mockTx.product.findFirst).not.toHaveBeenCalled();
    });

    it("should handle albaran not found", async () => {
      const mockTx = {
        stockMovement: { findFirst: jest.fn().mockResolvedValue(null) },
        albaran: { findFirst: jest.fn().mockResolvedValue(null) },
        product: { findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
        stock: { findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(mockTx.albaran.findFirst).toHaveBeenCalledWith({
        where: { id: mockAlbaranId, tenantId: mockTenantId },
        include: { lines: true, supplier: true },
      });
    });

    it("should handle empty albaran with no confirmed lines", async () => {
      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-001",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.RECHAZADO,
            matchedProductId: null,
            description: "Rejected product",
            quantity: 10,
            unit: "kg",
            unitPrice: 5,
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: { findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
        stock: { findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(mockTx.product.findFirst).not.toHaveBeenCalled();
      expect(mockTx.stockMovement.create).not.toHaveBeenCalled();
    });

    it("should process CONFIRMADO line with matched product, upsert the supplier's offer and update stock", async () => {
      const mockProduct = {
        id: mockProductId,
        name: "Test Product",
        purchasePrice: 4.5,
        netPrice: 4.5,
        // Ya tiene proveedor asignado: evita disparar la asignación
        // automática de proveedor (product.update) y mantiene el foco de
        // este test en que el precio plano no se sobreescribe directamente.
        supplierId: "supplier-123",
        tracksInventory: true,
      };

      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-001",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            description: "Test Product",
            quantity: 10,
            unit: "kg",
            unitPrice: 5,
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(mockProduct),
          update: jest.fn().mockResolvedValue(mockProduct),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "stock-1" }),
          update: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
        productPriceHistory: { create: jest.fn() },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true, purchasePrice: 5 },
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(mockTx.product.findFirst).toHaveBeenCalled();
      expect(productSupplierOffersService.upsertOffer).toHaveBeenCalledWith(
        mockProductId,
        "supplier-123",
        mockTenantId,
        { purchasePrice: 5, netPrice: 5 },
        mockTx,
        mockAlbaranId,
        true,
      );
      // El precio plano ya no se sobreescribe directamente: lo hace
      // ProductSupplierOffersService cuando la oferta es la preferente.
      expect(mockTx.product.update).not.toHaveBeenCalled();
      expect(mockTx.stockMovement.create).toHaveBeenCalled();
      expect(mockTx.stock.create).toHaveBeenCalledWith({
        data: {
          tenantId: mockTenantId,
          productId: mockProductId,
          warehouseId: mockWarehouseId,
          quantity: 10,
        },
      });
    });

    it("entra en stock con el tamaño del proveedor que entrega, no con el del preferente", async () => {
      const mockProduct = {
        id: mockProductId,
        name: "Test Product",
        referenceUnit: "kilo",
        purchaseFormat: "Bote",
        unitsPerFormat: 1,
        referenceUnitSize: 1,
        unitSize: 1,
        purchasePrice: 6.95,
        netPrice: 6.95,
        supplierId: "supplier-preferente",
        tracksInventory: true,
      };

      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-001",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            description: "Test Product",
            quantity: 1,
            unit: "ud",
            unitPrice: 11.59,
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(mockProduct),
          update: jest.fn().mockResolvedValue(mockProduct),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "stock-1" }),
          update: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: {
          findFirst: jest.fn().mockResolvedValue({
            id: "offer-1",
            isPreferred: false,
            purchaseFormat: "Bote",
            unitsPerFormat: 1,
            referenceUnitSize: 2,
            unitSize: 2,
            purchasePrice: 11.59,
          }),
        },
        productPriceHistory: { create: jest.fn() },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true, purchasePrice: 11.59 },
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(mockTx.stock.create).toHaveBeenCalledWith({
        data: {
          tenantId: mockTenantId,
          productId: mockProductId,
          warehouseId: mockWarehouseId,
          quantity: 2,
        },
      });
    });

    it("gift (0 €) and negative-net lines enter stock but never touch price, offer or price agreement", async () => {
      const mockProduct = {
        id: mockProductId,
        name: "Vino",
        purchasePrice: 85.8,
        netPrice: 85.8,
        supplierId: "supplier-123",
        tracksInventory: true,
      };
      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-001",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        applyDiscountToCost: true,
        lines: [
          // Regalo leído como dto. 100 %: precio 0
          {
            id: "gift",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            quantity: 4,
            unit: "ud",
            unitPrice: 0,
            totalPrice: null,
          },
          // Regalo leído como abono: neto negativo
          {
            id: "credit",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            quantity: 4,
            unit: "ud",
            unitPrice: 0,
            totalPrice: -71.4,
          },
        ],
      };
      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(mockProduct),
          update: jest.fn(),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          update: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: {
          findFirst: jest.fn().mockResolvedValue({ id: "offer-1" }),
        },
        productPriceHistory: { create: jest.fn() },
        supplierOcrHint: {
          upsert: jest.fn(),
          findFirst: jest.fn(),
          create: jest.fn(),
          update: jest.fn(),
        },
      };
      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(productSupplierOffersService.upsertOffer).not.toHaveBeenCalled();
      expect(priceAgreementService.evaluateAndRecord).not.toHaveBeenCalled();
      expect(mockTx.productPriceHistory.create).not.toHaveBeenCalled();
      expect(mockTx.stockMovement.create).toHaveBeenCalledTimes(2);
    });

    it("takes the paper net per line: a product with a fixed discount keeps its unit price without blocking the rest", async () => {
      const products: Record<string, any> = {
        barrel: {
          id: "barrel",
          name: "Barril 30L",
          purchasePrice: 57.4,
          discountPercentage: 0,
          supplierId: "supplier-123",
          tracksInventory: true,
        },
        radler: {
          id: "radler",
          name: "Radler",
          purchasePrice: 38.97,
          discountPercentage: 46,
          supplierId: "supplier-123",
          tracksInventory: true,
        },
      };
      const line = (
        productId: string,
        unitPrice: number,
        totalPrice: number,
      ) => ({
        id: `line-${productId}`,
        lineStatus: LineStatus.CONFIRMADO,
        matchedProductId: productId,
        quantity: 1,
        unit: "ud",
        unitPrice,
        totalPrice,
      });
      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
        },
        albaran: {
          findFirst: jest.fn().mockResolvedValue({
            id: mockAlbaranId,
            tenantId: mockTenantId,
            internalNumber: "ALB-001",
            supplierId: "supplier-123",
            warehouseId: mockWarehouseId,
            applyDiscountToCost: true,
            lines: [line("barrel", 135.22, 57.4), line("radler", 38.97, 21.04)],
          }),
        },
        product: {
          findFirst: jest.fn(({ where }) =>
            Promise.resolve(products[where.id]),
          ),
          update: jest.fn(),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
          update: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
        productPriceHistory: { create: jest.fn() },
        supplierOcrHint: {
          upsert: jest.fn(),
          findFirst: jest.fn(),
          create: jest.fn(),
          update: jest.fn(),
        },
      };
      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );
      const upsertOffer = productSupplierOffersService.upsertOffer as jest.Mock;
      upsertOffer.mockResolvedValue({ id: "offer-1" });

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(
        upsertOffer.mock.calls.map(([productId, , , data]) => [
          productId,
          data.purchasePrice,
        ]),
      ).toEqual([
        ["barrel", 57.4],
        ["radler", 38.97],
      ]);
    });

    it("converts the line price to per-format when the product was created inline from this same albaran (unit-priced line)", async () => {
      // Alta inline desde la revisión: la línea factura por unidad (72 ud ×
      // 1,3221 €) y el formulario guardó el artículo por formato (caja de 24
      // → purchasePrice 31,7304 €/caja, unitSize 24). La confirmación debe
      // escalar el precio de línea al formato; en crudo dejaría el €/ud
      // dividido entre 24 (0,055 €/ud en vez de 1,3221 €/ud).
      const albaranCreatedAt = new Date("2026-10-09T10:00:00Z");
      const mockProduct = {
        id: mockProductId,
        name: "CERVEZA MAHOU 5 E. 24/3 RETORNABLE",
        purchasePrice: 1.3221 * 24,
        netPrice: 1.3221 * 24,
        supplierId: "supplier-123",
        tracksInventory: true,
        unitsPerFormat: 24,
        referenceUnitSize: 1,
        unitSize: 24,
        createdAt: new Date("2026-10-09T12:00:00Z"),
      };

      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "001-3968",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        createdAt: albaranCreatedAt,
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            description: "CERVEZA MAHOU 5 E. 24/3 RETORNABLE",
            quantity: 72,
            unit: "ud",
            unitPrice: 1.3221,
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(mockProduct),
          update: jest.fn().mockResolvedValue(mockProduct),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "stock-1" }),
          update: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
        productPriceHistory: { create: jest.fn() },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true },
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(productSupplierOffersService.upsertOffer).toHaveBeenCalledWith(
        mockProductId,
        "supplier-123",
        mockTenantId,
        { purchasePrice: 1.3221 * 24, netPrice: 1.3221 * 24 },
        mockTx,
        mockAlbaranId,
        true,
      );
      // Precio idéntico al plano del artículo → sin notificación de cambio.
      expect(notifications.notifyPriceChange).not.toHaveBeenCalled();
    });

    it("keeps the raw line price for a pre-existing catalog product (not created from this albaran)", async () => {
      // Artículo de catálogo anterior al albarán: no hay forma de saber la
      // base del precio de línea → comportamiento histórico (precio crudo).
      const mockProduct = {
        id: mockProductId,
        name: "EG CERVEZA ESPECIAL 24/3 RET LN",
        purchasePrice: 21.942,
        netPrice: 21.942,
        supplierId: "supplier-123",
        tracksInventory: true,
        unitsPerFormat: 24,
        referenceUnitSize: 1,
        unitSize: 24,
        createdAt: new Date("2026-09-01T10:00:00Z"),
      };

      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-002",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        createdAt: new Date("2026-10-09T10:00:00Z"),
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            description: "EG CERVEZA ESPECIAL 24/3 RET LN",
            quantity: 2,
            unit: "ud",
            unitPrice: 32.75,
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(mockProduct),
          update: jest.fn().mockResolvedValue(mockProduct),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "stock-1" }),
          update: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
        productPriceHistory: { create: jest.fn() },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true },
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(productSupplierOffersService.upsertOffer).toHaveBeenCalledWith(
        mockProductId,
        "supplier-123",
        mockTenantId,
        { purchasePrice: 32.75, netPrice: 32.75 },
        mockTx,
        mockAlbaranId,
        true,
      );
    });

    it("caja 3 × 5 L facturada por litro: guarda el precio de la caja, no el del litro", async () => {
      // Aceite jet: la ficha va por caja (34,50 € = 2,30 €/L) y el proveedor
      // factura 30 l a 2,30 €. Copiar 2,30 como precio de la caja dejaba el
      // litro a 0,15 € en los escandallos.
      const mockProduct = {
        id: mockProductId,
        name: "Aceite de girasol alto oleico jet 3x5l",
        purchasePrice: 34.5,
        netPrice: 34.5,
        supplierId: "supplier-123",
        tracksInventory: true,
        referenceUnit: "litro",
        purchaseFormat: "Caja 3x5 l",
        unitsPerFormat: 3,
        referenceUnitSize: 5,
        unitSize: 15,
        createdAt: new Date("2026-08-01T10:00:00Z"),
      };
      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-003",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        createdAt: new Date("2026-12-17T10:00:00Z"),
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            description: "ACEITE DE GIRASOL ALTO OLEICO JET 3X5L",
            quantity: 30,
            unit: "l",
            unitPrice: 2.3,
            unitBasis: null,
          },
        ],
      };
      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(mockProduct),
          update: jest.fn().mockResolvedValue(mockProduct),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "stock-1" }),
          update: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
        productPriceHistory: { create: jest.fn() },
      };
      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true },
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(productSupplierOffersService.upsertOffer).toHaveBeenCalledWith(
        mockProductId,
        "supplier-123",
        mockTenantId,
        { purchasePrice: 34.5, netPrice: 34.5 },
        mockTx,
        mockAlbaranId,
        true,
      );
      // El stock entra en litros, como antes.
      expect(mockTx.stock.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ quantity: 30 }),
        }),
      );
    });

    it("«ud» que el usuario marcó como garrafa: precio y stock por garrafa", async () => {
      const mockProduct = {
        id: mockProductId,
        name: "Aceite de girasol (Ruiz)",
        purchasePrice: 24.25,
        netPrice: 24.25,
        supplierId: "supplier-123",
        tracksInventory: true,
        referenceUnit: "litro",
        purchaseFormat: "Caja 3x5 l",
        unitsPerFormat: 3,
        referenceUnitSize: 5,
        unitSize: 15,
        createdAt: new Date("2026-08-01T10:00:00Z"),
      };
      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-004",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        createdAt: new Date("2026-12-09T10:00:00Z"),
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            description: "Garrafa AC Girasol 5L",
            quantity: 18,
            unit: "ud",
            unitPrice: 15,
            unitBasis: "SINGLE",
          },
        ],
      };
      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(mockProduct),
          update: jest.fn().mockResolvedValue(mockProduct),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "stock-1" }),
          update: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
        productPriceHistory: { create: jest.fn() },
      };
      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true },
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      // 15 € la garrafa → 45 € la caja de 3.
      expect(productSupplierOffersService.upsertOffer).toHaveBeenCalledWith(
        mockProductId,
        "supplier-123",
        mockTenantId,
        { purchasePrice: 45, netPrice: 45 },
        mockTx,
        mockAlbaranId,
        true,
      );
      expect(mockTx.stock.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ quantity: 90 }),
        }),
      );
    });

    it("keeps the raw line price when the inline-created product was saved with format-based price (no conversion)", async () => {
      // Alta inline con base "por formato": purchasePrice ya es el de la
      // línea tal cual (32,75 €/caja) — aplicar el factor lo inflaría ×24.
      const mockProduct = {
        id: mockProductId,
        name: "EG CERVEZA 0.0 R 24/3 LN",
        purchasePrice: 37.67,
        netPrice: 37.67,
        supplierId: "supplier-123",
        tracksInventory: true,
        unitsPerFormat: 24,
        referenceUnitSize: 1,
        unitSize: 24,
        createdAt: new Date("2026-10-09T12:00:00Z"),
      };

      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-003",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        createdAt: new Date("2026-10-09T10:00:00Z"),
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            description: "EG CERVEZA 0.0 R 24/3 LN",
            quantity: 1,
            unit: "ud",
            unitPrice: 37.67,
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(mockProduct),
          update: jest.fn().mockResolvedValue(mockProduct),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "stock-1" }),
          update: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
        productPriceHistory: { create: jest.fn() },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true },
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(productSupplierOffersService.upsertOffer).toHaveBeenCalledWith(
        mockProductId,
        "supplier-123",
        mockTenantId,
        { purchasePrice: 37.67, netPrice: 37.67 },
        mockTx,
        mockAlbaranId,
        true,
      );
    });

    it("should skip Lot/StockMovement/Stock for products without inventory tracking (service charges)", async () => {
      const mockProduct = {
        id: mockProductId,
        name: "Portes y logística",
        purchasePrice: 5,
        netPrice: 5,
        supplierId: "supplier-123",
        // Cargo de servicio: la línea cuenta en el albarán y en precio/oferta,
        // pero no es inventario físico.
        tracksInventory: false,
      };

      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-001",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            description: "Portes y logística",
            quantity: 1,
            unit: "und",
            unitPrice: 5,
            lot: "LOT-9",
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(mockProduct),
          update: jest.fn().mockResolvedValue(mockProduct),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "stock-1" }),
          update: jest.fn(),
        },
        albaranLine: {
          update: jest.fn(),
          findMany: jest.fn().mockResolvedValue([]),
        },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
        productPriceHistory: { create: jest.fn() },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true },
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      // El precio/oferta de la línea sí se procesa...
      expect(productSupplierOffersService.upsertOffer).toHaveBeenCalledTimes(1);
      // ...pero nada de stock: ni lote, ni movimiento, ni registro.
      expect(lotService.createLotFromReception).not.toHaveBeenCalled();
      expect(mockTx.stockMovement.create).not.toHaveBeenCalled();
      expect(mockTx.stock.findFirst).not.toHaveBeenCalled();
      expect(mockTx.stock.create).not.toHaveBeenCalled();
    });

    it("promotes the delivering supplier's offer to preferred even if it wasn't before, and still notifies on a real price change", async () => {
      const mockProduct = {
        id: mockProductId,
        name: "Mozzarella",
        purchasePrice: 10,
        netPrice: 10,
        // Ya tiene proveedor asignado (uno distinto a Dialvi): evita
        // disparar la asignación automática de proveedor (product.update).
        supplierId: "supplier-original",
      };

      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-001",
        supplierId: "supplier-dialvi",
        warehouseId: mockWarehouseId,
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            description: "Mozzarella",
            quantity: 10,
            unit: "kg",
            unitPrice: 6.53,
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(mockProduct),
          update: jest.fn(),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "stock-1" }),
          update: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
        productPriceHistory: { create: jest.fn() },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );
      // Toda compra confirmada pasa `promoteToPreferred: true` — es
      // ProductSupplierOffersService (mockeado aquí) quien decide isPreferred
      // internamente; el resultado siempre lo marca preferente.
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true, purchasePrice: 6.53 },
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(productSupplierOffersService.upsertOffer).toHaveBeenCalledWith(
        mockProductId,
        "supplier-dialvi",
        mockTenantId,
        { purchasePrice: 6.53, netPrice: 6.53 },
        mockTx,
        mockAlbaranId,
        true,
      );
      // AlbaranStockService nunca toca Product.purchasePrice directamente en
      // este flujo: lo hace ProductSupplierOffersService (mockeado).
      expect(mockTx.product.update).not.toHaveBeenCalled();
      // 10 → 6.53 = -34.7%, por encima del umbral de notificación (10%).
      expect(notifications.notifyPriceChange).toHaveBeenCalledWith(
        mockTenantId,
        "Mozzarella",
        10,
        6.53,
        expect.any(Number),
        mockProductId,
      );
    });

    it("falls back to a direct Product update when the albarán has no supplier assigned", async () => {
      const mockProduct = {
        id: mockProductId,
        name: "Test Product",
        purchasePrice: 4.5,
        netPrice: 4.5,
        unitSize: 1,
      };

      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-001",
        supplierId: null,
        warehouseId: mockWarehouseId,
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            description: "Test Product",
            quantity: 10,
            unit: "kg",
            unitPrice: 5,
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(mockProduct),
          update: jest.fn().mockResolvedValue(mockProduct),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "stock-1" }),
          update: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
        productPriceHistory: { create: jest.fn() },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(productSupplierOffersService.upsertOffer).not.toHaveBeenCalled();
      expect(mockTx.product.update).toHaveBeenCalledWith({
        where: { id: mockProductId },
        data: { previousPurchasePrice: 4.5, purchasePrice: 5, netPrice: 5 },
      });
      expect(mockTx.productPriceHistory.create).toHaveBeenCalledWith({
        data: {
          tenantId: mockTenantId,
          productId: mockProductId,
          supplierId: null,
          albaranId: mockAlbaranId,
          previousPrice: 4.5,
          newPrice: 5,
          // Esta rama no toca unitSize: antes/después es el mismo snapshot.
          previousUnitSize: 1,
          newUnitSize: 1,
        },
      });
    });

    it("should update existing stock record instead of creating new one", async () => {
      const mockProduct = {
        id: mockProductId,
        name: "Test Product",
        purchasePrice: 5,
        netPrice: 5,
        // Producto físico: los cargos de servicio (tracksInventory=false)
        // omiten Lot/StockMovement/Stock en processStockOnConfirmation.
        tracksInventory: true,
      };

      const mockExistingStock = {
        id: "stock-123",
        productId: mockProductId,
        warehouseId: mockWarehouseId,
        quantity: 50,
      };

      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-001",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            description: "Test Product",
            quantity: 10,
            unit: "kg",
            unitPrice: 5,
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(mockProduct),
          update: jest.fn().mockResolvedValue(mockProduct),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(mockExistingStock),
          update: jest
            .fn()
            .mockResolvedValue({ ...mockExistingStock, quantity: 60 }),
          create: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
        productPriceHistory: { create: jest.fn() },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true, purchasePrice: 5 },
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(mockTx.stock.update).toHaveBeenCalledWith({
        where: { id: "stock-123" },
        data: { quantity: { increment: 10 } },
      });
      expect(mockTx.stock.create).not.toHaveBeenCalled();
    });

    it("should create new product for CONFIRMADO line without matchedProductId", async () => {
      const mockNewProduct = {
        id: "new-product-123",
        name: "New Product",
        purchasePrice: 7.5,
        netPrice: 7.5,
      };

      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-001",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: null,
            description: "New Product",
            quantity: 5,
            unit: "L",
            unitPrice: 7.5,
            vatPercent: 21,
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn(),
          update: jest.fn(),
          create: jest.fn().mockResolvedValue(mockNewProduct),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "stock-1" }),
          update: jest.fn(),
        },
        albaranLine: {
          update: jest.fn().mockResolvedValue({}),
        },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(mockTx.product.create).toHaveBeenCalledWith({
        data: {
          tenantId: mockTenantId,
          name: "New Product",
          description: "Creado desde albarán ALB-001",
          purchaseFormat: "L",
          referenceUnit: "litro",
          unitsPerFormat: 1,
          referenceUnitSize: 1,
          unitSize: 1,
          purchasePrice: 7.5,
          netPrice: 7.5,
          iva: 21,
          supplierId: "supplier-123",
          wastePercentage: 0,
          yieldFactor: 1.0,
          allergens: [],
          lot: null,
        },
      });

      expect(mockTx.albaranLine.update).toHaveBeenCalledWith({
        where: { id: "line-1" },
        data: {
          matchedProductId: "new-product-123",
          matchStatus: LineMatchStatus.MATCH_ALTO,
        },
      });
    });

    it("should notify price change >10%", async () => {
      const mockProduct = {
        id: mockProductId,
        name: "Test Product",
        purchasePrice: 4,
        netPrice: 4,
      };

      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-001",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            description: "Test Product",
            quantity: 10,
            unit: "kg",
            unitPrice: 5,
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(mockProduct),
          update: jest.fn().mockResolvedValue(mockProduct),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "stock-1" }),
          update: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
        productPriceHistory: { create: jest.fn() },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true, purchasePrice: 5 },
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(notifications.notifyPriceChange).toHaveBeenCalledWith(
        mockTenantId,
        "Test Product",
        4,
        5,
        25,
        mockProductId,
      );
    });

    it("should send ERROR notification for price change >25%", async () => {
      const mockProduct = {
        id: mockProductId,
        name: "Test Product",
        purchasePrice: 3,
        netPrice: 3,
      };

      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-001",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            description: "Test Product",
            quantity: 10,
            unit: "kg",
            unitPrice: 5,
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(mockProduct),
          update: jest.fn().mockResolvedValue(mockProduct),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "stock-1" }),
          update: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
        productPriceHistory: { create: jest.fn() },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true, purchasePrice: 5 },
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(notifications.notifyPriceChange).toHaveBeenCalledWith(
        mockTenantId,
        "Test Product",
        3,
        5,
        expect.closeTo(66.67, 1),
        mockProductId,
      );
    });

    it("should skip product not found", async () => {
      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-001",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "non-existent-product",
            description: "Missing Product",
            quantity: 10,
            unit: "kg",
            unitPrice: 5,
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({}),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(null),
          update: jest.fn(),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn(),
          update: jest.fn(),
          create: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(mockTx.stockMovement.create).not.toHaveBeenCalled();
      expect(mockTx.stock.create).not.toHaveBeenCalled();
    });

    it("should process multiple confirmed lines", async () => {
      const mockProduct1 = {
        id: "product-1",
        name: "Product 1",
        purchasePrice: 5,
        netPrice: 5,
        tracksInventory: true,
      };

      const mockProduct2 = {
        id: "product-2",
        name: "Product 2",
        purchasePrice: 10,
        netPrice: 10,
        tracksInventory: true,
      };

      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-001",
        supplierId: "supplier-123",
        warehouseId: mockWarehouseId,
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "product-1",
            description: "Product 1",
            quantity: 10,
            unit: "kg",
            unitPrice: 5,
          },
          {
            id: "line-2",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: "product-2",
            description: "Product 2",
            quantity: 5,
            unit: "L",
            unitPrice: 10,
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest
            .fn()
            .mockResolvedValueOnce(mockProduct1)
            .mockResolvedValueOnce(mockProduct2),
          update: jest.fn(),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "stock-1" }),
          update: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
        productPriceHistory: { create: jest.fn() },
      };

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true },
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect(mockTx.stockMovement.create).toHaveBeenCalledTimes(2);
      expect(mockTx.stock.create).toHaveBeenCalledTimes(2);
    });

    it("assigns the default warehouse to an albarán without one", async () => {
      const mockProduct = {
        id: mockProductId,
        name: "Test Product",
        purchasePrice: 5,
        netPrice: 5,
        // Producto físico: los cargos de servicio (tracksInventory=false)
        // omiten Lot/StockMovement/Stock en processStockOnConfirmation.
        tracksInventory: true,
      };

      const mockAlbaran = {
        id: mockAlbaranId,
        tenantId: mockTenantId,
        internalNumber: "ALB-001",
        supplierId: "supplier-123",
        warehouseId: null,
        lines: [
          {
            id: "line-1",
            lineStatus: LineStatus.CONFIRMADO,
            matchedProductId: mockProductId,
            description: "Test Product",
            quantity: 10,
            unit: "kg",
            unitPrice: 5,
          },
        ],
      };

      const mockTx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "movement-1" }),
        },
        albaran: { findFirst: jest.fn().mockResolvedValue(mockAlbaran) },
        product: {
          findFirst: jest.fn().mockResolvedValue(mockProduct),
          update: jest.fn().mockResolvedValue(mockProduct),
          create: jest.fn(),
        },
        stock: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn().mockResolvedValue({ id: "stock-1" }),
          update: jest.fn(),
        },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
        productPriceHistory: { create: jest.fn() },
        warehouse: {
          findFirst: jest.fn().mockResolvedValue({ id: "w-general" }),
          create: jest.fn(),
        },
      };
      (mockTx.albaran as any).update = jest.fn();

      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(mockTx)),
      );
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true, purchasePrice: 5 },
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      expect((mockTx.albaran as any).update).toHaveBeenCalledWith({
        where: { id: mockAlbaranId },
        data: { warehouseId: "w-general" },
      });
      expect(mockTx.stock.findFirst).toHaveBeenCalledWith({
        where: {
          productId: mockProductId,
          warehouseId: "w-general",
          tenantId: mockTenantId,
          state: "RAW",
        },
      });
      expect(mockTx.stock.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ warehouseId: "w-general" }),
      });
    });
  });

  describe("linePricePreviews", () => {
    const jet = {
      id: "jet",
      purchasePrice: 34.5,
      referenceUnit: "litro",
      purchaseFormat: "Caja 3x5 l",
      unitsPerFormat: 3,
      referenceUnitSize: 5,
      unitSize: 15,
      avgUnitWeight: null,
      discountPercentage: 0,
      createdAt: new Date("2026-08-01T10:00:00Z"),
    };
    const albaranWith = (lines: any[]) => ({
      createdAt: new Date("2026-12-17T10:00:00Z"),
      supplierId: null,
      applyDiscountToCost: true,
      lines,
    });

    it("litros con neto del papel: precio de la caja y sin pregunta", async () => {
      const previews = await service.linePricePreviews(
        albaranWith([
          {
            id: "l1",
            lineStatus: LineStatus.PENDIENTE,
            matchedProductId: "jet",
            matchedProduct: jet,
            quantity: 30,
            unit: "l",
            unitPrice: 2.3,
            totalPrice: 66.93,
            unitBasis: null,
          },
        ]),
        mockTenantId,
      );
      expect(previews.l1).toEqual({
        formatPrice: 33.465,
        currentPrice: 34.5,
        needsBasis: false,
        purchaseFormat: "Caja 3x5 l",
        unitsPerFormat: 3,
        referenceUnitSize: 5,
        unitSize: 15,
        referenceUnit: "litro",
      });
    });

    it("«ud» dudosa: pregunta, y con la respuesta ya da el precio", async () => {
      const line = {
        id: "l1",
        lineStatus: LineStatus.PENDIENTE,
        matchedProductId: "jet",
        matchedProduct: jet,
        quantity: 6,
        unit: "ud",
        unitPrice: 20,
        totalPrice: null,
        unitBasis: "SINGLE",
      };
      const previews = await service.linePricePreviews(
        albaranWith([
          line,
          { ...line, id: "rechazada", lineStatus: LineStatus.RECHAZADO },
        ]),
        mockTenantId,
      );
      expect(previews.l1.needsBasis).toBe(true);
      expect(previews.l1.formatPrice).toBe(60);
      expect(previews.rechazada).toBeUndefined();
    });
  });

  describe("findLinesNeedingUnitBasis", () => {
    const caja = {
      id: "aceite",
      referenceUnit: "litro",
      purchaseFormat: "Caja 3x5 l",
      unitsPerFormat: 3,
      referenceUnitSize: 5,
      unitSize: 15,
      avgUnitWeight: null,
      purchasePrice: 34.5,
      discountPercentage: 0,
      createdAt: new Date("2026-08-01T10:00:00Z"),
    };
    const withLines = (lines: any[]) => {
      (prisma as any).albaran = {
        findFirst: jest.fn().mockResolvedValue({
          supplierId: null,
          applyDiscountToCost: true,
          createdAt: new Date("2026-12-17T10:00:00Z"),
          lines,
        }),
      };
    };
    const line = (
      unit: string,
      unitPrice: number,
      extra: Record<string, unknown> = {},
    ) => ({
      id: `l-${unit}-${unitPrice}`,
      description: "Aceite girasol",
      quantity: 6,
      unit,
      unitPrice,
      totalPrice: null,
      unitBasis: null,
      lineStatus: LineStatus.CONFIRMADO,
      matchedProductId: "aceite",
      matchedProduct: caja,
      ...extra,
    });

    it("solo devuelve la «ud» confirmada y sin resolver cuyo precio no se parece ni a la caja ni a la garrafa", async () => {
      withLines([
        line("ud", 20),
        line("ud", 34.5),
        line("ud", 11.5),
        line("l", 2.3),
        line("ud", 21, { unitBasis: "SINGLE" }),
        line("ud", 22, { lineStatus: LineStatus.PENDIENTE }),
      ]);
      await expect(
        service.findLinesNeedingUnitBasis(mockAlbaranId, mockTenantId),
      ).resolves.toEqual([{ id: "l-ud-20", description: "Aceite girasol" }]);
    });

    it("compara el coste neto: tarifa alta con descuento no es dudosa", async () => {
      // 6 cajas a 50 € de tarifa, 207 € netos en el papel = 34,50 €/caja.
      withLines([line("ud", 50, { totalPrice: 207 })]);
      await expect(
        service.findLinesNeedingUnitBasis(mockAlbaranId, mockTenantId),
      ).resolves.toEqual([]);
    });
  });

  describe("processAddedLine", () => {
    // Línea añadida a mano a un albarán YA confirmado (tasa/cargo que el OCR
    // no leyó). Recibe el tx abierto por AlbaranesService.addLine: aquí no hay
    // chequeo de idempotencia por albarán (ya existen los movimientos de la
    // confirmación) ni lectura del albarán — llega todo por parámetro.
    const confirmedAlbaran = {
      id: mockAlbaranId,
      tenantId: mockTenantId,
      internalNumber: "ALB-001",
      supplierId: "supplier-123",
      supplier: { id: "supplier-123", name: "Proveedor" },
      warehouseId: mockWarehouseId,
      applyDiscountToCost: false,
      createdAt: new Date("2026-10-01"),
    };

    const addedLine = (overrides = {}) => ({
      id: "line-added",
      lineStatus: LineStatus.CONFIRMADO,
      matchedProductId: mockProductId,
      description: "CLPPV Art 78 LEY 37/92",
      quantity: 1,
      unit: "und",
      unitPrice: 1.4,
      totalPrice: null,
      lot: null,
      ...overrides,
    });

    const buildTxLedger = (product: any) => withLedgerMocks(buildTx(product));
    const buildTx = (product: any) => ({
      stockMovement: { create: jest.fn().mockResolvedValue({ id: "m-1" }) },
      product: {
        findFirst: jest.fn().mockResolvedValue(product),
        update: jest.fn().mockResolvedValue(product),
        create: jest.fn(),
      },
      stock: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: "stock-1" }),
        update: jest.fn(),
      },
      albaranLine: {
        update: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
      },
      productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
      productPriceHistory: { create: jest.fn() },
    });

    it("cargo de servicio (sin control de stock): oferta al día, ni lote ni movimiento ni stock", async () => {
      const product = {
        id: mockProductId,
        name: "Tasa CLPPV",
        purchasePrice: 1.4,
        netPrice: 1.4,
        supplierId: "supplier-123",
        tracksInventory: false,
        unitSize: 1,
      };
      const tx = buildTxLedger(product);
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true },
      );

      await service.processAddedLine(
        tx,
        confirmedAlbaran,
        addedLine(),
        mockTenantId,
      );

      expect(productSupplierOffersService.upsertOffer).toHaveBeenCalledWith(
        mockProductId,
        "supplier-123",
        mockTenantId,
        { purchasePrice: 1.4, netPrice: 1.4 },
        tx,
        mockAlbaranId,
        true,
      );
      expect(lotService.createLotFromReception).not.toHaveBeenCalled();
      expect(tx.stockMovement.create).not.toHaveBeenCalled();
      expect(tx.stock.findFirst).not.toHaveBeenCalled();
      expect(tx.stock.create).not.toHaveBeenCalled();
    });

    it.each([
      ["el importe habitual de este proveedor no avisa", 1.5, false],
      ["un importe nuevo de este proveedor avisa con su nombre", 1.2, true],
    ])("cargo compartido entre proveedores: %s", async (_, previous, warns) => {
      const product = {
        id: mockProductId,
        name: "Gastos de logística",
        // Precio del último proveedor que entregó, no del de este albarán.
        purchasePrice: 0.8,
        netPrice: 0.8,
        supplierId: "supplier-otro",
        tracksInventory: false,
        unitSize: 1,
      };
      const tx = buildTxLedger(product);
      tx.albaranLine.findMany.mockResolvedValue([
        {
          quantity: 1,
          unitPrice: previous,
          totalPrice: null,
          albaran: { applyDiscountToCost: false },
        },
      ]);

      await service.processAddedLine(
        tx,
        confirmedAlbaran,
        addedLine({ unitPrice: 1.5 }),
        mockTenantId,
      );

      const notify = notifications.notifyPriceChange as jest.Mock;
      if (warns) {
        expect(notify).toHaveBeenCalledWith(
          mockTenantId,
          "Gastos de logística",
          1.2,
          1.5,
          expect.closeTo(25, 5),
          mockProductId,
          "Proveedor",
        );
      } else {
        expect(notify).not.toHaveBeenCalled();
      }
      expect(priceAgreementService.evaluateAndRecord).not.toHaveBeenCalled();
    });

    it("artículo físico: entra en stock con su movimiento como en la confirmación", async () => {
      const product = {
        id: mockProductId,
        name: "Vaca",
        purchasePrice: 12,
        netPrice: 12,
        supplierId: "supplier-123",
        tracksInventory: true,
        unitSize: 1,
      };
      const tx = buildTxLedger(product);
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true },
      );

      await service.processAddedLine(
        tx,
        confirmedAlbaran,
        addedLine({ quantity: 3, unit: "kg", unitPrice: 12 }),
        mockTenantId,
      );

      expect(tx.stockMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          productId: mockProductId,
          type: "ENTRANCE",
          quantity: 3,
        }),
      });
      expect(tx.stock.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          productId: mockProductId,
          quantity: 3,
        }),
      });
    });

    it("el stock entra en la unidad de referencia: 4 «unidad» de bolsa de 0,5 kg son 2 kg", async () => {
      const product = {
        id: mockProductId,
        name: "Almendra laminada bolsa 500 g",
        purchasePrice: 5.3,
        netPrice: 5.3,
        supplierId: "supplier-123",
        tracksInventory: true,
        referenceUnit: "kilo",
        purchaseFormat: "Bolsa",
        unitsPerFormat: 1,
        referenceUnitSize: 0.5,
        unitSize: 0.5,
      };
      const tx = buildTxLedger(product);
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true },
      );

      await service.processAddedLine(
        tx,
        confirmedAlbaran,
        addedLine({ quantity: 4, unit: "unidad", unitPrice: 5.3 }),
        mockTenantId,
      );

      expect(tx.stockMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: "ENTRANCE",
          quantity: 2,
          unit: "kilo",
          originalQuantity: 4,
          originalUnit: "unidad",
          unitUncertain: false,
        }),
      });
      expect(tx.stock.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ quantity: 2 }),
      });
    });

    it("caja de 24 sin precio que aclare si eran cajas o latas: entra como cajas y queda en duda", async () => {
      const product = {
        id: mockProductId,
        name: "Coca-Cola lata",
        purchasePrice: 14.4,
        netPrice: 14.4,
        supplierId: "supplier-123",
        tracksInventory: true,
        referenceUnit: "unidad",
        purchaseFormat: "Caja",
        unitsPerFormat: 24,
        referenceUnitSize: 1,
        unitSize: 24,
      };
      const tx = buildTxLedger(product);
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { isPreferred: true },
      );

      await service.processAddedLine(
        tx,
        confirmedAlbaran,
        addedLine({ quantity: 2, unit: "unidad", unitPrice: 5 }),
        mockTenantId,
      );

      expect(tx.stockMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ quantity: 48, unitUncertain: true }),
      });
    });
  });

  describe("almacén de cada línea", () => {
    it("cada línea entra en su sitio y se deja fijado en la línea", async () => {
      const lineOf = (id: string, warehouseId: string | null) => ({
        id,
        matchedProductId: id,
        lineStatus: LineStatus.CONFIRMADO,
        description: id,
        quantity: 2,
        unit: "kg",
        unitPrice: 5,
        lot: "L1",
        warehouseId,
      });
      const tx = {
        stockMovement: {
          findFirst: jest.fn().mockResolvedValue(null),
          create: jest.fn(),
        },
        albaran: {
          findFirst: jest.fn().mockResolvedValue({
            id: mockAlbaranId,
            internalNumber: "ALB-1",
            warehouseId: mockWarehouseId,
            supplierId: null,
            createdAt: new Date("2026-12-17"),
            lines: [
              lineOf("salmon", null),
              lineOf("bacalao", "w-cong1"),
              lineOf("aceite", null),
            ],
          }),
        },
        product: {
          findFirst: jest.fn(async ({ where }: any) => ({
            id: where.id,
            name: where.id,
            referenceUnit: "kilo",
            purchasePrice: 5,
            unitSize: 1,
            tracksInventory: true,
            createdAt: new Date("2026-01-01"),
          })),
          update: jest.fn(),
        },
        stock: { findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
        albaranLine: { update: jest.fn() },
        productSupplierOffer: { findFirst: jest.fn() },
      };
      (prisma.$transaction as jest.Mock).mockImplementation((fn) =>
        fn(withLedgerMocks(tx)),
      );
      resolveForLines.mockResolvedValue(
        new Map([
          ["salmon", { warehouseId: "w-cong", source: "CATEGORY" }],
          ["bacalao", { warehouseId: "w-cong1", source: "LINE" }],
        ]),
      );

      await service.processStockOnConfirmation(mockAlbaranId, mockTenantId);

      const expected = [
        ["salmon", "w-cong"],
        ["bacalao", "w-cong1"],
        ["aceite", mockWarehouseId],
      ];
      const pairs = (fn: jest.Mock) =>
        fn.mock.calls.map(([{ data }]) => [data.productId, data.warehouseId]);
      expect(pairs(tx.stockMovement.create)).toEqual(expected);
      expect(pairs(tx.stock.create)).toEqual(expected);
      expect(
        lotService.createLotFromReception.mock.calls.map(([, d]) => [
          d.productId,
          d.warehouseId,
        ]),
      ).toEqual(expected);
      // Solo se guarda lo que no estaba ya decidido en la línea o cabecera.
      expect(
        tx.albaranLine.update.mock.calls.filter(
          ([{ data }]: any) => "warehouseId" in data,
        ),
      ).toEqual([
        [{ where: { id: "salmon" }, data: { warehouseId: "w-cong" } }],
      ]);
    });
  });

  describe("devoluciones al proveedor", () => {
    const albaran = {
      id: mockAlbaranId,
      tenantId: mockTenantId,
      internalNumber: "ALB-001",
      albaranNumber: "ALV261120242",
      supplierId: "supplier-123",
      warehouseId: mockWarehouseId,
    };
    const buildTxLedger = (ret: any) => withLedgerMocks(buildTx(ret));
    const buildTx = (ret: any) => ({
      productSupplierOffer: { findFirst: jest.fn().mockResolvedValue(null) },
      albaranReturn: {
        findFirst: jest.fn().mockResolvedValue(ret),
        update: jest.fn(),
      },
      product: {
        findFirst: jest.fn().mockResolvedValue({
          id: mockProductId,
          name: "MAYONESA",
          tracksInventory: true,
        }),
      },
      albaranLine: {
        findUnique: jest.fn().mockResolvedValue({
          warehouseId: "w-congelador",
          albaran: { warehouseId: mockWarehouseId },
        }),
        update: jest.fn(),
      },
      lot: {
        findUnique: jest.fn().mockResolvedValue({ id: "lot-1" }),
        update: jest.fn(),
      },
      stockMovement: { create: jest.fn() },
      stock: {
        findFirst: jest.fn().mockResolvedValue({ id: "stock-1" }),
        update: jest.fn(),
        create: jest.fn(),
      },
      sictedSupplierIncident: { updateMany: jest.fn() },
    });
    const returnLine = {
      id: "neg-1",
      matchedProductId: mockProductId,
      quantity: -1,
      unit: "ud",
      unitPrice: 14.95,
    };

    it("la línea de devolución resta stock y lote de la original, sin tocar precios", async () => {
      const tx = buildTxLedger({
        id: "r1",
        appliedLineId: "neg-1",
        creditNoteLineId: null,
        lineId: "l1",
        settlement: "IN_ALBARAN",
        sictedIncidentId: "inc1",
      });
      await service.processAddedLine(tx, albaran, returnLine, mockTenantId);

      expect(tx.lot.findUnique).toHaveBeenCalledWith({
        where: { albaranLineId: "l1" },
      });
      expect(tx.lot.update).toHaveBeenCalledWith({
        where: { id: "lot-1" },
        data: { quantity: { increment: -1 } },
      });
      expect(tx.stockMovement.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          type: "ADJUSTMENT",
          quantity: -1,
          // Sale del congelador donde entró, no del almacén de la cabecera.
          warehouseId: "w-congelador",
        }),
      });
      expect(tx.stock.update).toHaveBeenCalledWith({
        where: { id: "stock-1" },
        data: { quantity: { increment: -1 } },
      });
      expect(productSupplierOffersService.upsertOffer).not.toHaveBeenCalled();
      expect(tx.sictedSupplierIncident.updateMany).toHaveBeenCalledWith({
        where: { id: "inc1", resolvedAt: null },
        data: expect.objectContaining({
          resolution: "Descontado en albarán ALV261120242",
        }),
      });
    });

    it("con abono aparte la incidencia sigue abierta", async () => {
      const tx = buildTxLedger({
        id: "r1",
        appliedLineId: "neg-1",
        creditNoteLineId: null,
        lineId: "l1",
        settlement: "CREDIT_NOTE",
        sictedIncidentId: "inc1",
      });
      await service.processAddedLine(tx, albaran, returnLine, mockTenantId);
      expect(tx.stockMovement.create).toHaveBeenCalled();
      expect(tx.sictedSupplierIncident.updateMany).not.toHaveBeenCalled();
    });

    it("la línea del abono que cubre la devolución no mueve stock y la da por abonada", async () => {
      const tx = buildTxLedger({
        id: "r1",
        appliedLineId: "neg-0",
        creditNoteLineId: "neg-1",
        settlement: "CREDIT_NOTE",
        sictedIncidentId: "inc1",
      });
      await service.processAddedLine(tx, albaran, returnLine, mockTenantId);
      expect(tx.stockMovement.create).not.toHaveBeenCalled();
      expect(tx.stock.update).not.toHaveBeenCalled();
      expect(tx.albaranReturn.update).toHaveBeenCalledWith({
        where: { id: "r1" },
        data: { creditNoteSettledAt: expect.any(Date) },
      });
      expect(tx.sictedSupplierIncident.updateMany).toHaveBeenCalledWith({
        where: { id: "inc1", resolvedAt: null },
        data: expect.objectContaining({
          resolution: "Abonado en albarán ALV261120242",
        }),
      });
    });
  });

  describe("applyQuantityCorrection", () => {
    const makeTxLedger = () => withLedgerMocks(makeTx());
    const makeTx = () => ({
      product: { findFirst: jest.fn() },
      lot: { findUnique: jest.fn(), update: jest.fn() },
      stockMovement: { create: jest.fn() },
      stock: { findFirst: jest.fn(), update: jest.fn(), create: jest.fn() },
    });
    const alb = {
      id: mockAlbaranId,
      internalNumber: "ALB-0256",
      warehouseId: mockWarehouseId,
      supplierId: null as string | null,
    };
    const line = { id: "line-1", matchedProductId: mockProductId, unit: "kg" };

    it("apunta solo la diferencia en movimiento, stock y lote", async () => {
      const tx = makeTxLedger();
      tx.product.findFirst.mockResolvedValue({
        id: mockProductId,
        tracksInventory: true,
      });
      tx.lot.findUnique.mockResolvedValue({ id: "lot-1" });
      tx.stock.findFirst.mockResolvedValue({ id: "stock-1" });

      await service.applyQuantityCorrection(
        tx,
        alb,
        line,
        11.2,
        10,
        mockTenantId,
      );

      expect(tx.lot.update).toHaveBeenCalledWith({
        where: { id: "lot-1" },
        data: { quantity: 10 },
      });
      const movement = tx.stockMovement.create.mock.calls[0][0].data;
      expect(movement).toMatchObject({
        productId: mockProductId,
        lotId: "lot-1",
        type: "ADJUSTMENT",
        unit: "kilo",
      });
      expect(movement.quantity).toBeCloseTo(-1.2);
      expect(
        tx.stock.update.mock.calls[0][0].data.quantity.increment,
      ).toBeCloseTo(-1.2);
    });

    it("corrige en el almacén de la línea, no en el de la cabecera", async () => {
      const tx = makeTxLedger();
      tx.product.findFirst.mockResolvedValue({
        id: mockProductId,
        tracksInventory: true,
      });
      tx.stock.findFirst.mockResolvedValue({ id: "stock-1" });
      await service.applyQuantityCorrection(
        tx,
        alb,
        { ...line, warehouseId: "w-congelador" },
        5,
        4,
        mockTenantId,
      );
      expect(tx.stockMovement.create.mock.calls[0][0].data.warehouseId).toBe(
        "w-congelador",
      );
      expect(tx.stock.findFirst.mock.calls[0][0].where.warehouseId).toBe(
        "w-congelador",
      );
    });

    it("no toca stock en artículos sin inventario", async () => {
      const tx = makeTxLedger();
      tx.product.findFirst.mockResolvedValue({
        id: mockProductId,
        tracksInventory: false,
      });

      await service.applyQuantityCorrection(tx, alb, line, 1, 2, mockTenantId);

      expect(tx.stockMovement.create).not.toHaveBeenCalled();
      expect(tx.stock.update).not.toHaveBeenCalled();
      expect(tx.stock.create).not.toHaveBeenCalled();
    });
  });
});
