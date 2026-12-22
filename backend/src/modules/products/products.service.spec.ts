import { Test, TestingModule } from "@nestjs/testing";
import { NotFoundException, BadRequestException } from "@nestjs/common";
import { ProductsService } from "./products.service";
import { PrismaService } from "../../common/services/prisma.service";
import { ProductSupplierOffersService } from "./product-supplier-offers.service";
import { NotificationsService } from "../core/notifications.service";

describe("ProductsService", () => {
  let service: ProductsService;
  let prismaService: any;
  let productSupplierOffersService: jest.Mocked<ProductSupplierOffersService>;
  let notificationsService: jest.Mocked<NotificationsService>;

  const mockPrismaService = {
    $queryRaw: jest.fn(),
    product: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      count: jest.fn(),
      groupBy: jest.fn(),
    },
    category: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
    },
    supplier: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
    supplierPriceHistory: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      create: jest.fn(),
      createMany: jest.fn(),
    },
    stock: {
      create: jest.fn(),
      update: jest.fn(),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      delete: jest.fn(),
    },
    // «w-general» es el predeterminado; cualquier otro id pedido existe.
    warehouse: {
      findFirst: jest.fn(async (args: any) =>
        args.where.isDefault ? { id: "w-general" } : { id: args.where.id },
      ),
      findMany: jest.fn(),
      create: jest.fn(),
    },
    recipeIngredient: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    productPriceHistory: {
      create: jest.fn(),
      updateMany: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      fields: { previousPrice: "previousPriceRef" },
    },
    productSupplierOffer: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
      delete: jest.fn(),
    },
    purchaseFormat: { updateMany: jest.fn() },
    stockMovement: { updateMany: jest.fn() },
    albaranLine: { updateMany: jest.fn() },
    lot: { updateMany: jest.fn() },
    purchaseOrderLine: { updateMany: jest.fn() },
    catalogImportLine: { updateMany: jest.fn() },
    recipeCaptureIngredient: { updateMany: jest.fn() },
    inventoryItem: { updateMany: jest.fn() },
    nutritionalInfo: { findUnique: jest.fn(), update: jest.fn() },
    purchaseListItem: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    supplierProductAlias: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };
  (mockPrismaService as any).$transaction = jest.fn((fn: any) =>
    fn(mockPrismaService),
  );

  const tenantId = "tenant-123";

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProductsService,
        {
          provide: PrismaService,
          useValue: mockPrismaService,
        },
        {
          provide: ProductSupplierOffersService,
          useValue: {
            upsertOffer: jest.fn(),
            setPreferred: jest.fn(),
          },
        },
        {
          provide: NotificationsService,
          useValue: {
            notifyPriceChange: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<ProductsService>(ProductsService);
    prismaService = mockPrismaService;
    productSupplierOffersService = module.get(ProductSupplierOffersService);
    notificationsService = module.get(NotificationsService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe("create", () => {
    it("should create a product successfully", async () => {
      const createDto = {
        name: "Tomate",
        description: "Tomate fresco",
        category: "cat-1",
        supplier: "supp-1",
        purchaseFormat: "Caja 10kg",
        referenceUnit: "kg",
        unitsPerFormat: 1,
        referenceUnitSize: 10,
        unitSize: 10,
        purchasePrice: 15.5,
        netPrice: 18.0,
        profitMargin: 10,
        wastePercentage: 5,
        yieldFactor: 0.95,
        allergens: [1, 2],
      };

      const mockProduct = {
        id: "prod-1",
        tenantId,
        name: "Tomate",
        description: "Tomate fresco",
        categoryId: "cat-1",
        supplierId: "supp-1",
        purchaseFormat: "Caja 10kg",
        referenceUnit: "kg",
        unitsPerFormat: 1,
        referenceUnitSize: 10,
        unitSize: 10,
        purchasePrice: 15.5,
        netPrice: 18.14,
        profitMargin: 10,
        wastePercentage: 5,
        yieldFactor: 0.95,
        allergens: [1, 2],
        isActive: true,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: { id: "cat-1", name: "Alimentación" },
        supplier: { id: "supp-1", name: "Proveedor A" },
        stocks: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      prismaService.product.create.mockResolvedValue(mockProduct);

      const result = await service.create(createDto, tenantId);

      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockProduct);
      expect(result.message).toBe("Product created successfully");
      expect(prismaService.product.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            tenantId,
            name: "Tomate",
            categoryId: "cat-1",
            supplierId: "supp-1",
            purchasePrice: 15.5,
          }),
        }),
      );
    });

    it("persists secondary conservation / shelf-life fields", async () => {
      prismaService.product.create.mockResolvedValue({
        id: "p1",
        tenantId,
        stocks: [],
      });

      await service.create(
        {
          name: "Lubina",
          purchasePrice: 12,
          secondaryShelfLifeDays: 3,
          shelfLifeFrozenDays: 90,
          storageCondition: "REFRIGERATED",
          storageTempMin: 0,
          storageTempMax: 4,
        } as any,
        tenantId,
      );

      expect(prismaService.product.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            secondaryShelfLifeDays: 3,
            shelfLifeFrozenDays: 90,
            storageCondition: "REFRIGERATED",
            storageTempMin: 0,
            storageTempMax: 4,
          }),
        }),
      );
    });

    it("should create product with minimal required fields", async () => {
      const createDto = {
        name: "Cebolla",
        category: "cat-2",
        purchaseFormat: "Saco 25kg",
        referenceUnit: "kg",
        unitsPerFormat: 1,
        referenceUnitSize: 25,
        unitSize: 25,
        purchasePrice: 20.0,
      };

      const mockProduct = {
        id: "prod-2",
        tenantId,
        name: "Cebolla",
        categoryId: "cat-2",
        purchaseFormat: "Saco 25kg",
        referenceUnit: "kg",
        unitsPerFormat: 1,
        referenceUnitSize: 25,
        unitSize: 25,
        purchasePrice: 20.0,
        netPrice: 20.0,
        profitMargin: 0,
        wastePercentage: 0,
        yieldFactor: 1.0,
        allergens: [],
        isActive: true,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      };

      prismaService.product.create.mockResolvedValue(mockProduct);

      const result = await service.create(createDto, tenantId);

      expect(result.success).toBe(true);
      expect(result.data.name).toBe("Cebolla");
    });

    it("should create product with nutritionalInfo", async () => {
      const createDto = {
        name: "Aceite",
        category: "cat-1",
        purchaseFormat: "l",
        referenceUnit: "L",
        unitsPerFormat: 1,
        referenceUnitSize: 1,
        unitSize: 1,
        purchasePrice: 5.0,
        nutritionalInfo: { fat: 100, saturatedFat: 14, energyKcal: 884 },
      };

      const mockProduct = {
        id: "prod-3",
        tenantId,
        name: "Aceite",
        purchasePrice: 5.0,
        purchaseFormats: [],
        nutritionalInfo: {
          id: "ni-1",
          fat: 100,
          saturatedFat: 14,
          energyKcal: 884,
        },
        stocks: [],
      };

      prismaService.product.create.mockResolvedValue(mockProduct);

      const result = await service.create(createDto, tenantId);

      expect(result.success).toBe(true);
      expect(prismaService.product.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            nutritionalInfo: {
              create: { fat: 100, saturatedFat: 14, energyKcal: 884 },
            },
          }),
        }),
      );
    });

    it("should create stock record when minimumStock or maximumStock provided", async () => {
      const createDto = {
        name: "Harina",
        category: "cat-1",
        purchaseFormat: "kg",
        referenceUnit: "kg",
        unitsPerFormat: 1,
        referenceUnitSize: 1,
        unitSize: 1,
        purchasePrice: 2.0,
        minimumStock: 5,
        maximumStock: 50,
      };

      const mockProduct = {
        id: "prod-4",
        tenantId,
        name: "Harina",
        purchasePrice: 2.0,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      };

      prismaService.product.create.mockResolvedValue(mockProduct);
      prismaService.stock.create.mockResolvedValue({ id: "stock-1" });

      const result = await service.create(createDto, tenantId);

      expect(result.success).toBe(true);
      expect(prismaService.stock.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          productId: "prod-4",
          warehouseId: "w-general",
          minimumStock: 5,
          maximumStock: 50,
          quantity: 0,
        }),
      });
    });

    it("should calculate unitSize from unitsPerFormat and referenceUnitSize on create", async () => {
      const createDto = {
        name: "Test Product",
        category: "cat-1",
        purchaseFormat: "Pack",
        referenceUnit: "kg",
        unitsPerFormat: 6,
        referenceUnitSize: 1.5,
        purchasePrice: 20.0,
      };

      const mockProduct = {
        id: "prod-5",
        tenantId,
        name: "Test Product",
        unitsPerFormat: 6,
        referenceUnitSize: 1.5,
        unitSize: 9,
        purchasePrice: 20.0,
        netPrice: 20.0,
        profitMargin: 0,
        wastePercentage: 0,
        yieldFactor: 1.0,
        allergens: [],
        isActive: true,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      };

      prismaService.product.create.mockResolvedValue(mockProduct);

      const result = await service.create(createDto, tenantId);

      expect(result.success).toBe(true);
      expect(result.data.unitSize).toBe(9);
      expect(prismaService.product.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            unitsPerFormat: 6,
            referenceUnitSize: 1.5,
            unitSize: 9,
          }),
        }),
      );
    });
  });

  describe("findAll", () => {
    // findAll ahora resuelve ids+total con $queryRaw (SQL crudo parametrizado,
    // ver products.service.ts) y solo hidrata los productos vía product.findMany
    // por id — los filtros (categoría/proveedor/búsqueda/activo) viven en el
    // WHERE de esa consulta cruda, no en el `where` de Prisma ORM.
    function mockIdsAndCount(ids: string[], total: number) {
      prismaService.$queryRaw
        .mockResolvedValueOnce(ids.map((id) => ({ id })))
        .mockResolvedValueOnce([{ count: BigInt(total) }]);
    }

    it("should return paginated products list", async () => {
      const mockProducts = [
        {
          id: "prod-1",
          name: "Tomate",
          categoryId: "cat-1",
          supplierId: "supp-1",
          purchaseFormat: "Caja 10kg",
          referenceUnit: "kg",
          unitsPerFormat: 1,
          referenceUnitSize: 10,
          unitSize: 10,
          purchasePrice: 15.5,
          netPrice: 18.14,
          isActive: true,
          allergens: [],
        },
        {
          id: "prod-2",
          name: "Cebolla",
          categoryId: "cat-2",
          supplierId: null,
          purchaseFormat: "Saco 25kg",
          referenceUnit: "kg",
          unitsPerFormat: 1,
          referenceUnitSize: 25,
          unitSize: 25,
          purchasePrice: 20.0,
          netPrice: 20.0,
          isActive: true,
          allergens: [],
        },
      ];

      mockIdsAndCount(["prod-1", "prod-2"], 2);
      prismaService.product.findMany.mockResolvedValue(mockProducts);

      const query = { page: 1, limit: 20 };
      const result = await service.findAll(query, tenantId);

      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(2);
      expect(result.meta.total).toBe(2);
      expect(result.meta.page).toBe(1);
      expect(result.meta.limit).toBe(20);
      expect(result.meta.totalPages).toBe(1);
    });

    it("should filter by category", async () => {
      mockIdsAndCount([], 0);
      prismaService.product.findMany.mockResolvedValue([]);

      const query = { category: "cat-1" };
      await service.findAll(query, tenantId);

      const idsQuery = prismaService.$queryRaw.mock.calls[0][0];
      expect(idsQuery.sql).toContain('p."categoryId" = ANY');
      expect(idsQuery.values).toContainEqual(["cat-1"]);
    });

    it("should filter by supplier", async () => {
      mockIdsAndCount([], 0);
      prismaService.product.findMany.mockResolvedValue([]);

      const query = { supplier: "supp-1" };
      await service.findAll(query, tenantId);

      const idsQuery = prismaService.$queryRaw.mock.calls[0][0];
      expect(idsQuery.sql).toContain('p."supplierId" = ');
      expect(idsQuery.values).toContain("supp-1");
    });

    it("should filter by search term including barcode and brand", async () => {
      mockIdsAndCount([], 0);
      prismaService.product.findMany.mockResolvedValue([]);

      const query = { search: "Tomate" };
      await service.findAll(query, tenantId);

      const idsQuery = prismaService.$queryRaw.mock.calls[0][0];
      expect(idsQuery.sql).toContain("coalesce(p.name, '')");
      expect(idsQuery.sql).toContain("coalesce(p.description, '')");
      expect(idsQuery.sql).toContain("coalesce(p.brand, '')");
      expect(idsQuery.sql).toContain("p.barcode ILIKE");
      expect(idsQuery.values).toContain("tomate");
    });

    it("should require every word of the search, ignoring separators", async () => {
      mockIdsAndCount(["p-1"], 1);
      prismaService.product.findMany.mockResolvedValue([{ id: "p-1" }]);

      await service.findAll({ search: "Coca-Cola  Zero" }, tenantId);

      const idsQuery = prismaService.$queryRaw.mock.calls[0][0];
      // Una condición por palabra, unidas con AND.
      expect(idsQuery.sql.match(/p\.barcode ILIKE/g)).toHaveLength(3);
      expect(idsQuery.values).toEqual(
        expect.arrayContaining(["coca", "cola", "zero"]),
      );
    });

    it("falls back to products sharing some word when none has all of them", async () => {
      mockIdsAndCount([], 0); // búsqueda estricta: nada
      mockIdsAndCount(["p-coca"], 1); // parecidos
      prismaService.product.findMany.mockResolvedValue([
        { id: "p-coca", name: "COCACOLA ZER VR35 C24" },
      ]);

      const result = await service.findAll(
        { search: "coca cola zero 350 cl" },
        tenantId,
      );

      expect(prismaService.$queryRaw).toHaveBeenCalledTimes(4);
      const fallbackQuery = prismaService.$queryRaw.mock.calls[2][0];
      // Palabras con alguna coincidencia (OR) y ordenadas por cuántas comparten.
      expect(fallbackQuery.sql).toContain(" OR (");
      expect(fallbackQuery.sql).toContain("CASE WHEN");
      // «cl» se descarta en modo parecidos por ser demasiado corta.
      expect(fallbackQuery.values).not.toContain("cl");
      expect(fallbackQuery.values).toEqual(
        expect.arrayContaining(["coca", "cola", "zero", "350"]),
      );
      expect(result.meta.total).toBe(1);
    });

    it("does not fall back when the strict search finds something", async () => {
      mockIdsAndCount(["p-1"], 1);
      prismaService.product.findMany.mockResolvedValue([{ id: "p-1" }]);

      await service.findAll({ search: "coca cola" }, tenantId);

      expect(prismaService.$queryRaw).toHaveBeenCalledTimes(2);
    });

    it("does not fall back for a single-word search", async () => {
      mockIdsAndCount([], 0);
      prismaService.product.findMany.mockResolvedValue([]);

      await service.findAll({ search: "inexistente" }, tenantId);

      expect(prismaService.$queryRaw).toHaveBeenCalledTimes(2);
    });

    it("should filter by isActive status", async () => {
      mockIdsAndCount([], 0);
      prismaService.product.findMany.mockResolvedValue([]);

      const query = { isActive: true };
      await service.findAll(query, tenantId);

      const idsQuery = prismaService.$queryRaw.mock.calls[0][0];
      expect(idsQuery.sql).toContain('p."isActive" = ');
      expect(idsQuery.values).toContain(true);
    });

    it("should sort by specified field and order", async () => {
      mockIdsAndCount([], 0);
      prismaService.product.findMany.mockResolvedValue([]);

      const query = { sortBy: "name", sortOrder: "desc" as const };
      await service.findAll(query, tenantId);

      const idsQuery = prismaService.$queryRaw.mock.calls[0][0];
      expect(idsQuery.sql).toContain("ORDER BY p.name DESC");
    });
  });

  describe("findOne", () => {
    it("should return a single product by id", async () => {
      const mockProduct = {
        id: "prod-1",
        tenantId,
        name: "Tomate",
        description: "Tomate fresco",
        categoryId: "cat-1",
        supplierId: "supp-1",
        purchaseFormat: "Caja 10kg",
        referenceUnit: "kg",
        unitsPerFormat: 1,
        referenceUnitSize: 10,
        unitSize: 10,
        purchasePrice: 15.5,
        netPrice: 18.14,
        profitMargin: 10,
        wastePercentage: 5,
        yieldFactor: 0.95,
        allergens: [],
        isActive: true,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      };

      prismaService.product.findFirst.mockResolvedValue(mockProduct);

      const result = await service.findOne("prod-1", tenantId);

      expect(result.success).toBe(true);
      // findOne deriva lastPurchaseDate/purchaseDateSource de albaranLines +
      // manualPurchaseDate (ambos ausentes aquí -> null/null).
      expect(result.data).toEqual({
        ...mockProduct,
        lastPurchaseDate: null,
        purchaseDateSource: null,
      });
      expect(result.message).toBe("Product retrieved successfully");
    });

    it("should throw NotFoundException when product not found", async () => {
      prismaService.product.findFirst.mockResolvedValue(null);

      await expect(service.findOne("nonexistent", tenantId)).rejects.toThrow(
        NotFoundException,
      );
    });

    it("should only return product belonging to tenant", async () => {
      const mockProduct = { id: "prod-1", tenantId, name: "Tomate" };

      prismaService.product.findFirst.mockResolvedValue(mockProduct);

      await service.findOne("prod-1", tenantId);

      expect(prismaService.product.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "prod-1", tenantId },
        }),
      );
    });
  });

  describe("update", () => {
    it("no quita «Puede guardarse limpio» mientras quede stock limpio", async () => {
      prismaService.product.findFirst.mockResolvedValue({
        id: "prod-1",
        tenantId,
        name: "Chipirón",
        storedClean: true,
        stocks: [
          { state: "RAW", quantity: 3 },
          { state: "CLEAN", quantity: 8 },
        ],
      });

      await expect(
        service.update("prod-1", { storedClean: false } as any, tenantId),
      ).rejects.toThrow("Aún hay stock limpio");
      expect(prismaService.product.update).not.toHaveBeenCalled();
    });

    it("should update product successfully", async () => {
      const existingProduct = {
        id: "prod-1",
        tenantId,
        name: "Tomate",
        purchasePrice: 15.5,
        netPrice: 18.14,
        profitMargin: 10,
        wastePercentage: 5,
        yieldFactor: 0.95,
        stocks: [],
      };

      const updateDto = { name: "Tomate Cherry", purchasePrice: 18.0 };

      const updatedProduct = {
        ...existingProduct,
        name: "Tomate Cherry",
        purchasePrice: 18.0,
        netPrice: 21.06,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      };

      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.product.update.mockResolvedValue(updatedProduct);

      const result = await service.update("prod-1", updateDto, tenantId);

      expect(result.success).toBe(true);
      expect(result.data.name).toBe("Tomate Cherry");
      expect(result.message).toBe("Product updated successfully");
    });

    describe("stock limits per warehouse", () => {
      const product = {
        id: "prod-1",
        tenantId,
        name: "Cerveza",
        purchasePrice: 1,
        netPrice: 1,
        stocks: [],
      };
      beforeEach(() => {
        prismaService.product.findFirst.mockResolvedValue(product);
        prismaService.product.update.mockResolvedValue({
          ...product,
          purchaseFormats: [],
        });
      });

      it("loose min/max go to the default warehouse", async () => {
        prismaService.stock.findFirst.mockResolvedValue({ id: "s-general" });

        await service.update("prod-1", { minimumStock: 24 } as any, tenantId);

        expect(prismaService.stock.findFirst).toHaveBeenCalledWith({
          where: {
            productId: "prod-1",
            tenantId,
            warehouseId: "w-general",
            state: "RAW",
          },
          select: { id: true },
        });
        expect(prismaService.stock.update).toHaveBeenCalledWith({
          where: { id: "s-general" },
          data: { minimumStock: 24 },
        });
      });

      it("stockLevels create the row of a warehouse the product is not in", async () => {
        prismaService.stock.findFirst.mockResolvedValue(null);

        await service.update(
          "prod-1",
          {
            stockLevels: [
              { warehouseId: "w-barra", minimumStock: 6, maximumStock: 12 },
            ],
          } as any,
          tenantId,
        );

        expect(prismaService.stock.create).toHaveBeenCalledWith({
          data: {
            tenantId,
            productId: "prod-1",
            warehouseId: "w-barra",
            minimumStock: 6,
            maximumStock: 12,
            quantity: 0,
          },
        });
      });

      it("rejects a warehouse from another tenant", async () => {
        prismaService.warehouse.findFirst.mockResolvedValueOnce(null);

        await expect(
          service.update(
            "prod-1",
            { stockLevels: [{ warehouseId: "ajeno", minimumStock: 1 }] } as any,
            tenantId,
          ),
        ).rejects.toThrow(BadRequestException);
      });
    });

    it("should throw NotFoundException when updating nonexistent product", async () => {
      prismaService.product.findFirst.mockResolvedValue(null);

      await expect(
        service.update("nonexistent", { name: "Test" }, tenantId),
      ).rejects.toThrow(NotFoundException);
    });

    it("should recalculate netPrice when purchasePrice changes", async () => {
      const existingProduct = {
        id: "prod-1",
        tenantId,
        purchasePrice: 15.5,
        wastePercentage: 5,
        profitMargin: 10,
        stocks: [],
      };

      const updateDto = { purchasePrice: 20.0 };

      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.product.update.mockResolvedValue({
        ...existingProduct,
        purchasePrice: 20.0,
        netPrice: 23.4,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      await service.update("prod-1", updateDto, tenantId);

      expect(prismaService.product.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            netPrice: expect.any(Number),
          }),
        }),
      );
    });

    it("mismo €/kg con distinto tamaño de caja NO registra historial ni notifica (sin proveedor)", async () => {
      const existingProduct = {
        id: "prod-1",
        tenantId,
        name: "Test Product",
        purchasePrice: 100,
        unitsPerFormat: 1,
        referenceUnitSize: 10,
        unitSize: 10, // 100€ / 10kg = 10€/kg
        wastePercentage: 0,
        profitMargin: 0,
        stocks: [],
      };

      // Caja más pequeña (10kg -> 5kg) a mitad de precio (100€ -> 50€): mismo
      // €/kg (10€/kg) — no debe crear fila de historial ni variación falsa.
      const updateDto = { purchasePrice: 50, referenceUnitSize: 5 };

      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.productSupplierOffer.findFirst.mockResolvedValue(null);
      prismaService.product.update.mockResolvedValue({
        ...existingProduct,
        purchasePrice: 50,
        referenceUnitSize: 5,
        unitSize: 5,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      await service.update("prod-1", updateDto, tenantId);

      expect(prismaService.productPriceHistory.create).not.toHaveBeenCalled();
      expect(notificationsService.notifyPriceChange).not.toHaveBeenCalled();
    });

    it("€/kg realmente distinto SÍ registra historial con unitSize snapshoteado y notifica (sin proveedor)", async () => {
      const existingProduct = {
        id: "prod-1",
        tenantId,
        name: "Test Product",
        purchasePrice: 100,
        unitsPerFormat: 1,
        referenceUnitSize: 10,
        unitSize: 10, // 100€ / 10kg = 10€/kg
        wastePercentage: 0,
        profitMargin: 0,
        stocks: [],
      };

      // 10€/kg -> 12€/kg: variación real, sí debe registrarse y notificarse.
      const updateDto = { purchasePrice: 60, referenceUnitSize: 5 };

      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.productSupplierOffer.findFirst.mockResolvedValue(null);
      prismaService.product.update.mockResolvedValue({
        ...existingProduct,
        purchasePrice: 60,
        referenceUnitSize: 5,
        unitSize: 5,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      await service.update("prod-1", updateDto, tenantId);

      expect(prismaService.productPriceHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            previousPrice: 100,
            newPrice: 60,
            previousUnitSize: 10,
            newUnitSize: 5,
          }),
        }),
      );
      // Precio normalizado €/kg: 10€/kg -> 12€/kg (+20%), no el crudo 100->60.
      expect(notificationsService.notifyPriceChange).toHaveBeenCalledWith(
        tenantId,
        "Test Product",
        10,
        12,
        20,
        "prod-1",
      );
    });

    it("should map category to categoryId", async () => {
      const existingProduct = {
        id: "prod-1",
        tenantId,
        purchasePrice: 10,
        wastePercentage: 0,
        profitMargin: 0,
        stocks: [],
      };

      const updateDto = { category: "cat-5" };

      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.product.update.mockResolvedValue({
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      await service.update("prod-1", updateDto, tenantId);

      expect(prismaService.product.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            categoryId: "cat-5",
          }),
        }),
      );
    });

    it("should upsert nutritionalInfo on update", async () => {
      const existingProduct = {
        id: "prod-1",
        tenantId,
        purchasePrice: 10,
        wastePercentage: 0,
        profitMargin: 0,
        stocks: [],
      };

      const updateDto = { nutritionalInfo: { fat: 20, protein: 5 } };

      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.product.update.mockResolvedValue({
        purchaseFormats: [],
        nutritionalInfo: { fat: 20, protein: 5 },
        category: null,
        supplier: null,
        stocks: [],
      });

      await service.update("prod-1", updateDto, tenantId);

      expect(prismaService.product.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            nutritionalInfo: {
              upsert: {
                create: { fat: 20, protein: 5 },
                update: { fat: 20, protein: 5 },
              },
            },
          }),
        }),
      );
    });

    it("should recalculate unitSize when unitsPerFormat or referenceUnitSize changes on update", async () => {
      const existingProduct = {
        id: "prod-1",
        tenantId,
        purchasePrice: 10,
        wastePercentage: 0,
        profitMargin: 0,
        unitsPerFormat: 1,
        referenceUnitSize: 1,
        unitSize: 1,
        stocks: [],
      };

      const updateDto = { unitsPerFormat: 4, referenceUnitSize: 2.5 };

      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.product.update.mockResolvedValue({
        ...existingProduct,
        unitsPerFormat: 4,
        referenceUnitSize: 2.5,
        unitSize: 10,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      const result = await service.update("prod-1", updateDto, tenantId);

      expect(result.success).toBe(true);
      expect(result.data.unitSize).toBe(10);
      expect(prismaService.product.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            unitsPerFormat: 4,
            referenceUnitSize: 2.5,
          }),
        }),
      );
    });

    it("guardar solo el formato (sin precio) lo propaga también a la oferta preferente", async () => {
      // Regresión: el formato quedaba solo en Product y el siguiente albarán
      // lo pisaba con el "" de la oferta preferente vía syncProductFromOffer.
      const existingProduct = {
        id: "prod-1",
        tenantId,
        purchasePrice: 10,
        wastePercentage: 0,
        profitMargin: 0,
        purchaseFormat: "",
        stocks: [],
      };

      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.product.update.mockResolvedValue({
        ...existingProduct,
        purchaseFormat: "Caja 6",
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
      });

      await service.update("prod-1", { purchaseFormat: "Caja 6" }, tenantId);

      expect(
        prismaService.productSupplierOffer.updateMany,
      ).toHaveBeenCalledWith({
        where: { productId: "prod-1", tenantId, isPreferred: true },
        data: { purchaseFormat: "Caja 6" },
      });
      expect(prismaService.product.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ purchaseFormat: "Caja 6" }),
        }),
      );
    });

    it("guardar solo las unidades (sin precio) también las lleva a la oferta preferente", async () => {
      // Regresión: el mascarpone pasado de caja de 6 a unidad suelta seguía
      // como caja de 6 en la oferta, y la siguiente compra lo devolvía a 6.
      const existingProduct = {
        id: "prod-1",
        tenantId,
        purchasePrice: 4.46,
        wastePercentage: 0,
        profitMargin: 0,
        unitsPerFormat: 6,
        referenceUnitSize: 0.5,
        unitSize: 3,
        stocks: [],
      };
      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.product.update.mockResolvedValue(existingProduct);

      await service.update("prod-1", { unitsPerFormat: 1 }, tenantId);

      expect(
        prismaService.productSupplierOffer.updateMany,
      ).toHaveBeenCalledWith({
        where: { productId: "prod-1", tenantId, isPreferred: true },
        data: { unitsPerFormat: 1, referenceUnitSize: 0.5, unitSize: 0.5 },
      });
    });

    it("no toca las ofertas si el DTO no trae formato", async () => {
      const existingProduct = {
        id: "prod-1",
        tenantId,
        purchasePrice: 10,
        wastePercentage: 0,
        profitMargin: 0,
        stocks: [],
      };

      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.product.update.mockResolvedValue({
        ...existingProduct,
        name: "X",
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
      });

      await service.update("prod-1", { name: "X" }, tenantId);

      expect(
        prismaService.productSupplierOffer.updateMany,
      ).not.toHaveBeenCalled();
    });

    it("delegates to ProductSupplierOffersService when supplier + purchasePrice are both provided, without writing price fields on Product directly", async () => {
      const existingProduct = {
        id: "prod-1",
        tenantId,
        purchasePrice: 10,
        netPrice: 10,
        supplierId: "supplier-a",
        wastePercentage: 0,
        profitMargin: 0,
        stocks: [],
      };

      const updateDto = { supplier: "supplier-dialvi", purchasePrice: 6.53 };

      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { id: "offer-dialvi", isPreferred: false },
      );
      prismaService.productSupplierOffer.findFirst.mockResolvedValue(null);
      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.product.update.mockResolvedValue({
        ...existingProduct,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      await service.update("prod-1", updateDto, tenantId);

      expect(productSupplierOffersService.upsertOffer).toHaveBeenCalledWith(
        "prod-1",
        "supplier-dialvi",
        tenantId,
        expect.objectContaining({ purchasePrice: 6.53 }),
      );
      // Dialvi no era la oferta preferente: se promueve explícitamente.
      expect(productSupplierOffersService.setPreferred).toHaveBeenCalledWith(
        "prod-1",
        "offer-dialvi",
        tenantId,
      );
      // El precio/proveedor ya lo sincronizó el offers service — el update
      // directo de Product no debe volver a escribir esos campos.
      expect(prismaService.product.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.not.objectContaining({
            purchasePrice: expect.anything(),
            supplierId: expect.anything(),
          }),
        }),
      );
    });

    it("does not call setPreferred when the offer is already the preferred one", async () => {
      const existingProduct = {
        id: "prod-1",
        tenantId,
        purchasePrice: 10,
        netPrice: 10,
        supplierId: "supplier-a",
        wastePercentage: 0,
        profitMargin: 0,
        stocks: [],
      };

      const updateDto = { supplier: "supplier-a", purchasePrice: 12 };

      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { id: "offer-a", isPreferred: true },
      );
      prismaService.productSupplierOffer.findFirst.mockResolvedValue(null);
      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.product.update.mockResolvedValue({
        ...existingProduct,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      await service.update("prod-1", updateDto, tenantId);

      expect(productSupplierOffersService.setPreferred).not.toHaveBeenCalled();
    });

    it("notifica cambio de precio normalizado cuando la edición se enruta a la oferta preferente", async () => {
      const existingProduct = {
        id: "prod-1",
        tenantId,
        name: "Test Product",
        purchasePrice: 10,
        unitSize: 1,
        netPrice: 10,
        supplierId: "supplier-a",
        wastePercentage: 0,
        profitMargin: 0,
        stocks: [],
      };

      const updateDto = { supplier: "supplier-a", purchasePrice: 12 };

      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { id: "offer-a", isPreferred: true, purchasePrice: 12, unitSize: 1 },
      );
      prismaService.productSupplierOffer.findFirst.mockResolvedValue(null);
      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.product.update.mockResolvedValue({
        ...existingProduct,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      await service.update("prod-1", updateDto, tenantId);

      expect(notificationsService.notifyPriceChange).toHaveBeenCalledWith(
        tenantId,
        "Test Product",
        10,
        12,
        20,
        "prod-1",
      );
    });

    it("NO notifica cuando la edición vía oferta preferente mantiene el mismo €/kg (solo cambia el formato)", async () => {
      const existingProduct = {
        id: "prod-1",
        tenantId,
        name: "Test Product",
        purchasePrice: 100,
        unitSize: 10, // 10€/kg
        netPrice: 100,
        supplierId: "supplier-a",
        wastePercentage: 0,
        profitMargin: 0,
        stocks: [],
      };

      const updateDto = { supplier: "supplier-a", purchasePrice: 50 };

      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { id: "offer-a", isPreferred: true, purchasePrice: 50, unitSize: 5 }, // 50/5 = 10€/kg, sin cambio
      );
      prismaService.productSupplierOffer.findFirst.mockResolvedValue(null);
      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.product.update.mockResolvedValue({
        ...existingProduct,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      await service.update("prod-1", updateDto, tenantId);

      expect(notificationsService.notifyPriceChange).not.toHaveBeenCalled();
    });

    it("routes a price edit to the CURRENTLY preferred offer, ignoring a stale supplier in the DTO (regression: modal reverting the preferred supplier on save)", async () => {
      const existingProduct = {
        id: "prod-1",
        tenantId,
        purchasePrice: 6.53,
        netPrice: 6.53,
        supplierId: "supplier-dialvi",
        wastePercentage: 0,
        profitMargin: 0,
        stocks: [],
      };

      // El DTO trae el proveedor que estaba seleccionado cuando se abrió el
      // modal ("supplier-a"), pero mientras tanto el usuario marcó Dialvi
      // como preferente desde la pestaña Proveedor y Stock (acción
      // independiente e inmediata). El precio editado en "Formato y Precio"
      // debe aplicarse a Dialvi (el preferente real ahora), no a supplier-a.
      const updateDto = { supplier: "supplier-a", purchasePrice: 6.9 };

      prismaService.productSupplierOffer.findFirst.mockResolvedValue({
        id: "offer-dialvi",
        supplierId: "supplier-dialvi",
        isPreferred: true,
      });
      (productSupplierOffersService.upsertOffer as jest.Mock).mockResolvedValue(
        { id: "offer-dialvi", isPreferred: true },
      );
      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.product.update.mockResolvedValue({
        ...existingProduct,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      await service.update("prod-1", updateDto, tenantId);

      expect(productSupplierOffersService.upsertOffer).toHaveBeenCalledWith(
        "prod-1",
        "supplier-dialvi",
        tenantId,
        expect.objectContaining({ purchasePrice: 6.9 }),
      );
      expect(productSupplierOffersService.setPreferred).not.toHaveBeenCalled();
    });
  });

  describe("remove", () => {
    it("should delete product successfully", async () => {
      const mockProduct = { id: "prod-1", tenantId, name: "Tomate" };

      prismaService.product.findFirst.mockResolvedValue(mockProduct);
      prismaService.product.delete.mockResolvedValue(mockProduct);

      const result = await service.remove("prod-1", tenantId);

      expect(result.success).toBe(true);
      expect(result.data).toBeNull();
      expect(result.message).toBe("Product deleted successfully");
      expect(prismaService.product.delete).toHaveBeenCalledWith({
        where: { id: "prod-1" },
      });
    });

    it("should throw NotFoundException when deleting nonexistent product", async () => {
      prismaService.product.findFirst.mockResolvedValue(null);

      await expect(service.remove("nonexistent", tenantId)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe("merge", () => {
    const source = { id: "prod-src", tenantId, name: "Tomate Duplicado" };
    const target = { id: "prod-tgt", tenantId, name: "Tomate" };

    beforeEach(() => {
      prismaService.product.findFirst.mockImplementation(({ where }: any) => {
        if (where.id === source.id) {
          return Promise.resolve(source);
        }
        if (where.id === target.id) {
          return Promise.resolve(target);
        }
        return Promise.resolve(null);
      });
      prismaService.purchaseFormat.updateMany.mockResolvedValue({ count: 0 });
      prismaService.stockMovement.updateMany.mockResolvedValue({ count: 0 });
      prismaService.albaranLine.updateMany.mockResolvedValue({ count: 0 });
      prismaService.lot.updateMany.mockResolvedValue({ count: 0 });
      prismaService.productPriceHistory.updateMany.mockResolvedValue({
        count: 0,
      });
      prismaService.purchaseOrderLine.updateMany.mockResolvedValue({
        count: 0,
      });
      prismaService.catalogImportLine.updateMany.mockResolvedValue({
        count: 0,
      });
      prismaService.recipeCaptureIngredient.updateMany.mockResolvedValue({
        count: 0,
      });
      prismaService.inventoryItem.updateMany.mockResolvedValue({ count: 0 });
      prismaService.nutritionalInfo.findUnique.mockResolvedValue(null);
      prismaService.stock.findMany.mockResolvedValue([]);
      prismaService.recipeIngredient.findMany.mockResolvedValue([]);
      prismaService.purchaseListItem.findMany.mockResolvedValue([]);
      prismaService.supplierProductAlias.findMany.mockResolvedValue([]);
      prismaService.productSupplierOffer.findMany.mockResolvedValue([]);
      prismaService.product.update.mockResolvedValue({});
    });

    it("should throw BadRequestException when merging a product with itself", async () => {
      await expect(
        service.merge(source.id, source.id, tenantId),
      ).rejects.toThrow(BadRequestException);
    });

    it("should throw NotFoundException when source product does not exist", async () => {
      await expect(
        service.merge("nonexistent", target.id, tenantId),
      ).rejects.toThrow(NotFoundException);
    });

    it("should throw NotFoundException when target product does not exist", async () => {
      await expect(
        service.merge(source.id, "nonexistent", tenantId),
      ).rejects.toThrow(NotFoundException);
    });

    it("should reassign simple FK tables and soft-delete the source product", async () => {
      const result = await service.merge(source.id, target.id, tenantId);

      expect(prismaService.purchaseFormat.updateMany).toHaveBeenCalledWith({
        where: { productId: source.id },
        data: { productId: target.id },
      });
      expect(prismaService.albaranLine.updateMany).toHaveBeenCalledWith({
        where: { matchedProductId: source.id },
        data: { matchedProductId: target.id },
      });
      expect(
        prismaService.recipeCaptureIngredient.updateMany,
      ).toHaveBeenCalledWith({
        where: { matchedProductId: expect.any(String) },
        data: { matchedProductId: expect.any(String) },
      });
      expect(prismaService.product.update).toHaveBeenCalledWith({
        where: { id: source.id },
        data: { deletedAt: expect.any(Date) },
      });
      expect(result.success).toBe(true);
      expect(result.data.mergedInto).toBe(target.id);
      expect(result.message).toContain(source.name);
      expect(result.message).toContain(target.name);
    });

    it("should sum stock quantities when both products have stock in the same warehouse", async () => {
      prismaService.stock.findMany.mockResolvedValue([
        {
          id: "stock-src",
          productId: source.id,
          warehouseId: "wh-1",
          quantity: 5,
          reservedStock: 1,
        },
      ]);
      prismaService.stock.findFirst.mockResolvedValue({
        id: "stock-tgt",
        productId: target.id,
        warehouseId: "wh-1",
        quantity: 10,
        reservedStock: 2,
      });

      await service.merge(source.id, target.id, tenantId);

      expect(prismaService.stock.update).toHaveBeenCalledWith({
        where: { id: "stock-tgt" },
        data: { quantity: 15, reservedStock: 3 },
      });
      expect(prismaService.stock.delete).toHaveBeenCalledWith({
        where: { id: "stock-src" },
      });
    });

    it("should sum purchase list item quantities when both products are on the same list", async () => {
      prismaService.purchaseListItem.findMany.mockResolvedValue([
        {
          id: "item-src",
          listId: "list-1",
          productId: source.id,
          defaultQuantity: 2,
          draftQuantity: 2,
        },
      ]);
      prismaService.purchaseListItem.findFirst.mockResolvedValue({
        id: "item-tgt",
        listId: "list-1",
        productId: target.id,
        defaultQuantity: 3,
        draftQuantity: null,
      });

      await service.merge(source.id, target.id, tenantId);

      expect(prismaService.purchaseListItem.update).toHaveBeenCalledWith({
        where: { id: "item-tgt" },
        data: { defaultQuantity: 5, draftQuantity: 2 },
      });
      expect(prismaService.purchaseListItem.delete).toHaveBeenCalledWith({
        where: { id: "item-src" },
      });
    });

    it("should warn and keep the target nutritional info when both products already have one", async () => {
      prismaService.nutritionalInfo.findUnique.mockImplementation(
        ({ where }: any) => {
          if (where.productId === source.id) {
            return Promise.resolve({ id: "ni-src", productId: source.id });
          }
          return Promise.resolve({ id: "ni-tgt", productId: target.id });
        },
      );

      const result = await service.merge(source.id, target.id, tenantId);

      expect(prismaService.nutritionalInfo.update).not.toHaveBeenCalled();
      expect(
        result.data.warnings.some((w: string) => w.includes("nutricional")),
      ).toBe(true);
    });

    it("should sum recipe ingredient quantities when the same recipe already uses the target with matching unit", async () => {
      prismaService.recipeIngredient.findMany.mockResolvedValue([
        {
          id: "ri-src",
          recipeId: "recipe-1",
          productId: source.id,
          quantity: 2,
          unit: "kg",
          recipe: { name: "Ensalada" },
        },
      ]);
      prismaService.recipeIngredient.findFirst.mockResolvedValue({
        id: "ri-tgt",
        recipeId: "recipe-1",
        productId: target.id,
        quantity: 3,
        unit: "kg",
      });

      await service.merge(source.id, target.id, tenantId);

      expect(prismaService.recipeIngredient.update).toHaveBeenCalledWith({
        where: { id: "ri-tgt" },
        data: { quantity: 5 },
      });
      expect(prismaService.recipeIngredient.delete).toHaveBeenCalledWith({
        where: { id: "ri-src" },
      });
    });

    it("should warn and discard the source quantity when the same recipe uses a different unit", async () => {
      prismaService.recipeIngredient.findMany.mockResolvedValue([
        {
          id: "ri-src",
          recipeId: "recipe-1",
          productId: source.id,
          quantity: 2,
          unit: "und",
          recipe: { name: "Ensalada" },
        },
      ]);
      prismaService.recipeIngredient.findFirst.mockResolvedValue({
        id: "ri-tgt",
        recipeId: "recipe-1",
        productId: target.id,
        quantity: 3,
        unit: "kg",
      });

      const result = await service.merge(source.id, target.id, tenantId);

      expect(prismaService.recipeIngredient.update).not.toHaveBeenCalled();
      expect(prismaService.recipeIngredient.delete).toHaveBeenCalledWith({
        where: { id: "ri-src" },
      });
      expect(result.data.warnings[0]).toContain("Ensalada");
    });

    it("should soft-delete the source supplier offer via update() (not delete()) when the target already has that supplier", async () => {
      // productSupplierOffer tiene soft-delete vía middleware, pero ese
      // middleware captura el cliente base fuera de la transacción activa —
      // `.delete()` aquí confirmaría el cambio antes de tiempo. El servicio
      // debe usar `.update({data:{deletedAt}})` para quedar dentro de `tx`.
      prismaService.productSupplierOffer.findMany.mockImplementation(
        ({ where }: any) => {
          if (where.productId === source.id) {
            return Promise.resolve([
              {
                id: "offer-src",
                productId: source.id,
                supplierId: "sup-1",
                isPreferred: false,
                deletedAt: null,
              },
            ]);
          }
          return Promise.resolve([
            {
              id: "offer-tgt",
              productId: target.id,
              supplierId: "sup-1",
              isPreferred: true,
              deletedAt: null,
            },
          ]);
        },
      );

      await service.merge(source.id, target.id, tenantId);

      expect(prismaService.productSupplierOffer.delete).not.toHaveBeenCalled();
      expect(prismaService.productSupplierOffer.update).toHaveBeenCalledWith({
        where: { id: "offer-src" },
        data: { deletedAt: expect.any(Date) },
      });
    });

    it("should reassign a non-colliding supplier offer to the target forcing isPreferred false", async () => {
      prismaService.productSupplierOffer.findMany.mockImplementation(
        ({ where }: any) => {
          if (where.productId === source.id) {
            return Promise.resolve([
              {
                id: "offer-src",
                productId: source.id,
                supplierId: "sup-1",
                isPreferred: true,
                deletedAt: null,
              },
            ]);
          }
          return Promise.resolve([
            {
              id: "offer-tgt",
              productId: target.id,
              supplierId: "sup-2",
              isPreferred: true,
              deletedAt: null,
            },
          ]);
        },
      );

      const result = await service.merge(source.id, target.id, tenantId);

      expect(prismaService.productSupplierOffer.update).toHaveBeenCalledWith({
        where: { id: "offer-src" },
        data: { productId: target.id, isPreferred: false },
      });
      expect(result.data.warnings).toEqual([]);
    });

    it("should warn when the target ends up with no preferred supplier offer", async () => {
      prismaService.productSupplierOffer.findMany.mockImplementation(
        ({ where }: any) => {
          if (where.productId === source.id) {
            return Promise.resolve([
              {
                id: "offer-src",
                productId: source.id,
                supplierId: "sup-1",
                isPreferred: true,
                deletedAt: null,
              },
            ]);
          }
          return Promise.resolve([]);
        },
      );

      const result = await service.merge(source.id, target.id, tenantId);

      expect(
        result.data.warnings.some((w: string) => w.includes("preferente")),
      ).toBe(true);
    });
  });

  describe("calculateProductCost", () => {
    it("should calculate product cost correctly", async () => {
      const mockProduct = {
        id: "prod-1",
        tenantId,
        name: "Tomate",
        purchaseFormat: "Caja 10kg",
        referenceUnit: "kg",
        unitsPerFormat: 1,
        referenceUnitSize: 10,
        unitSize: 10,
        purchasePrice: 15.5,
        netPrice: 18.14,
        wastePercentage: 5,
        yieldFactor: 0.95,
      };

      prismaService.product.findFirst.mockResolvedValue(mockProduct);

      const result = await service.calculateProductCost("prod-1", tenantId);

      expect(result.success).toBe(true);
      expect(result.data.productId).toBe("prod-1");
      expect(result.data.productName).toBe("Tomate");
      expect(result.data.referencePrice).toBeDefined();
      expect(result.data.purchaseFormat).toBe("Caja 10kg");
      expect(result.data.referenceUnit).toBe("kg");
      expect(result.data.unitSize).toBe(10);
    });

    it("should throw NotFoundException for nonexistent product", async () => {
      prismaService.product.findFirst.mockResolvedValue(null);

      await expect(
        service.calculateProductCost("nonexistent", tenantId),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe("getCategories", () => {
    it("should return distinct categories for tenant", async () => {
      const mockCategories = [
        { categoryId: "cat-1" },
        { categoryId: "cat-2" },
        { categoryId: "cat-3" },
      ];

      prismaService.product.findMany.mockResolvedValue(mockCategories);

      const result = await service.getCategories(tenantId);

      expect(result.success).toBe(true);
      expect(result.data).toEqual(["cat-1", "cat-2", "cat-3"]);
      expect(result.message).toBe("Categories retrieved successfully");
    });

    it("should filter out null categories", async () => {
      const mockCategories = [
        { categoryId: "cat-1" },
        { categoryId: null },
        { categoryId: "cat-2" },
      ];

      prismaService.product.findMany.mockResolvedValue(mockCategories);

      const result = await service.getCategories(tenantId);

      expect(result.data).toEqual(["cat-1", "cat-2"]);
    });
  });

  describe("getSuppliers", () => {
    it("should return all suppliers (active and inactive) for tenant with full fields by default", async () => {
      const mockSuppliers = [
        { id: "supp-1", name: "Proveedor A", isActive: true },
        { id: "supp-2", name: "Proveedor B", isActive: false },
      ];

      prismaService.supplier.findMany.mockResolvedValue(mockSuppliers);

      const result = await service.getSuppliers(tenantId);

      expect(result.success).toBe(true);
      expect(result.data).toEqual(mockSuppliers);
      expect(result.message).toBe("Suppliers retrieved successfully");
      expect(prismaService.supplier.findMany).toHaveBeenCalledWith({
        where: { tenantId },
        orderBy: { name: "asc" },
      });
    });

    it("should filter by isActive when explicitly provided", async () => {
      const mockSuppliers = [
        { id: "supp-1", name: "Proveedor A", isActive: true },
      ];

      prismaService.supplier.findMany.mockResolvedValue(mockSuppliers);

      const result = await service.getSuppliers(tenantId, undefined, true);

      expect(result.data).toEqual(mockSuppliers);
      expect(prismaService.supplier.findMany).toHaveBeenCalledWith({
        where: { tenantId, isActive: true },
        orderBy: { name: "asc" },
      });
    });

    it("should return empty array when no suppliers found", async () => {
      prismaService.supplier.findMany.mockResolvedValue([]);

      const result = await service.getSuppliers(tenantId);

      expect(result.success).toBe(true);
      expect(result.data).toEqual([]);
    });
  });

  describe("searchByNameLoose", () => {
    it("devuelve [] sin tocar la BD si solo hay stopwords / tokens cortos", async () => {
      prismaService.$queryRaw.mockClear();
      const res = await service.searchByNameLoose(tenantId, "de la el y");
      expect(res).toEqual([]);
      expect(prismaService.$queryRaw).not.toHaveBeenCalled();
    });

    it("si el AND de tokens encuentra resultados, no ejecuta el fallback OR", async () => {
      prismaService.$queryRaw.mockResolvedValueOnce([
        { id: "p1", name: "CR.AÑOJO FRES LOMO ALTO S/H S/T PREMIUM *" },
      ]);
      const res = await service.searchByNameLoose(
        tenantId,
        "lomo alto de añojo",
      );
      expect(res).toEqual([
        { id: "p1", name: "CR.AÑOJO FRES LOMO ALTO S/H S/T PREMIUM *" },
      ]);
      expect(prismaService.$queryRaw).toHaveBeenCalledTimes(1);
    });

    it("si el AND no encuentra nada, reintenta con OR", async () => {
      prismaService.$queryRaw
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: "p2", name: "LOMO DE CERDO ADOBADO" }]);
      const res = await service.searchByNameLoose(
        tenantId,
        "lomo iberico bellota",
      );
      expect(res).toEqual([{ id: "p2", name: "LOMO DE CERDO ADOBADO" }]);
      expect(prismaService.$queryRaw).toHaveBeenCalledTimes(2);
    });
  });

  describe("edge cases", () => {
    it("should handle large page numbers gracefully", async () => {
      prismaService.$queryRaw
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ count: BigInt(0) }]);
      prismaService.product.findMany.mockResolvedValue([]);

      const query = { page: 100, limit: 20 };
      const result = await service.findAll(query, tenantId);

      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(0);
      expect(result.meta.page).toBe(100);
    });

    it("should handle zero limit by using default", async () => {
      prismaService.$queryRaw
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ count: BigInt(0) }]);
      prismaService.product.findMany.mockResolvedValue([]);

      const query = { limit: 0 } as any;
      const result = await service.findAll(query, tenantId);

      expect(result.success).toBe(true);
      expect(result.meta.limit).toBe(0);
    });

    it("should handle very long product names", async () => {
      const longName = "A".repeat(500);
      const createDto = {
        name: longName,
        category: "cat-1",
        purchaseFormat: "Kg",
        referenceUnit: "kg",
        unitsPerFormat: 1,
        referenceUnitSize: 1,
        unitSize: 1,
        purchasePrice: 10.0,
      };

      prismaService.product.create.mockResolvedValue({
        id: "prod-1",
        tenantId,
        name: longName,
        categoryId: "cat-1",
        purchaseFormat: "Kg",
        referenceUnit: "kg",
        unitsPerFormat: 1,
        referenceUnitSize: 1,
        unitSize: 1,
        purchasePrice: 10.0,
        netPrice: 10.0,
        profitMargin: 0,
        wastePercentage: 0,
        yieldFactor: 1.0,
        allergens: [],
        isActive: true,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      const result = await service.create(createDto, tenantId);

      expect(result.success).toBe(true);
      expect(result.data.name).toBe(longName);
    });

    it("should handle very small purchase prices", async () => {
      const createDto = {
        name: "Product",
        category: "cat-1",
        purchaseFormat: "g",
        referenceUnit: "kg",
        unitsPerFormat: 1,
        referenceUnitSize: 0.001,
        unitSize: 0.001,
        purchasePrice: 0.001,
      };

      prismaService.product.create.mockResolvedValue({
        id: "prod-1",
        tenantId,
        name: "Product",
        categoryId: "cat-1",
        purchasePrice: 0.001,
        netPrice: 0.001,
        profitMargin: 0,
        wastePercentage: 0,
        yieldFactor: 1.0,
        allergens: [],
        isActive: true,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      const result = await service.create(createDto, tenantId);

      expect(result.success).toBe(true);
      expect(result.data.purchasePrice).toBe(0.001);
    });

    it("should handle very large profit margins", async () => {
      const createDto = {
        name: "Product",
        category: "cat-1",
        purchaseFormat: "Kg",
        referenceUnit: "kg",
        unitsPerFormat: 1,
        referenceUnitSize: 1,
        unitSize: 1,
        purchasePrice: 10.0,
        profitMargin: 500,
      };

      prismaService.product.create.mockResolvedValue({
        id: "prod-1",
        tenantId,
        name: "Product",
        categoryId: "cat-1",
        purchasePrice: 10.0,
        netPrice: 60.0,
        profitMargin: 500,
        wastePercentage: 0,
        yieldFactor: 1.0,
        allergens: [],
        isActive: true,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      const result = await service.create(createDto, tenantId);

      expect(result.success).toBe(true);
      expect(result.data.profitMargin).toBe(500);
      expect(result.data.netPrice).toBe(60.0);
    });

    it("should handle zero profit margin correctly", async () => {
      const createDto = {
        name: "Product",
        category: "cat-1",
        purchaseFormat: "Kg",
        referenceUnit: "kg",
        unitsPerFormat: 1,
        referenceUnitSize: 1,
        unitSize: 1,
        purchasePrice: 10.0,
        profitMargin: 0,
      };

      prismaService.product.create.mockResolvedValue({
        id: "prod-1",
        tenantId,
        name: "Product",
        categoryId: "cat-1",
        purchasePrice: 10.0,
        netPrice: 10.0,
        profitMargin: 0,
        wastePercentage: 0,
        yieldFactor: 1.0,
        allergens: [],
        isActive: true,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      const result = await service.create(createDto, tenantId);

      expect(result.success).toBe(true);
      expect(result.data.netPrice).toBe(10.0);
    });

    it("should handle very high waste percentages", async () => {
      const createDto = {
        name: "Product",
        category: "cat-1",
        purchaseFormat: "Kg",
        referenceUnit: "kg",
        unitsPerFormat: 1,
        referenceUnitSize: 1,
        unitSize: 1,
        purchasePrice: 10.0,
        wastePercentage: 75,
      };

      prismaService.product.create.mockResolvedValue({
        id: "prod-1",
        tenantId,
        name: "Product",
        categoryId: "cat-1",
        purchasePrice: 10.0,
        netPrice: 40.0,
        profitMargin: 0,
        wastePercentage: 75,
        yieldFactor: 0.25,
        allergens: [],
        isActive: true,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      const result = await service.create(createDto, tenantId);

      expect(result.success).toBe(true);
      expect(result.data.wastePercentage).toBe(75);
      expect(result.data.yieldFactor).toBe(0.25);
    });

    it("should handle yield factor calculation correctly", async () => {
      const createDto = {
        name: "Product",
        category: "cat-1",
        purchaseFormat: "Kg",
        referenceUnit: "kg",
        unitsPerFormat: 1,
        referenceUnitSize: 1,
        unitSize: 1,
        purchasePrice: 10.0,
        yieldFactor: 0.8,
      };

      prismaService.product.create.mockResolvedValue({
        id: "prod-1",
        tenantId,
        name: "Product",
        categoryId: "cat-1",
        purchasePrice: 10.0,
        netPrice: 10.0,
        profitMargin: 0,
        wastePercentage: 0,
        yieldFactor: 0.8,
        allergens: [],
        isActive: true,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      const result = await service.create(createDto, tenantId);

      expect(result.success).toBe(true);
      expect(result.data.yieldFactor).toBe(0.8);
    });

    it("should handle empty allergens array", async () => {
      const createDto = {
        name: "Product",
        category: "cat-1",
        purchaseFormat: "Kg",
        referenceUnit: "kg",
        unitsPerFormat: 1,
        referenceUnitSize: 1,
        unitSize: 1,
        purchasePrice: 10.0,
        allergens: [],
      };

      prismaService.product.create.mockResolvedValue({
        id: "prod-1",
        tenantId,
        name: "Product",
        categoryId: "cat-1",
        purchasePrice: 10.0,
        netPrice: 10.0,
        profitMargin: 0,
        wastePercentage: 0,
        yieldFactor: 1.0,
        allergens: [],
        isActive: true,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      const result = await service.create(createDto, tenantId);

      expect(result.success).toBe(true);
      expect(result.data.allergens).toEqual([]);
    });

    it("should handle update with yield factor override", async () => {
      const existingProduct = {
        id: "prod-1",
        tenantId,
        purchasePrice: 10,
        wastePercentage: 0,
        profitMargin: 0,
        yieldFactor: 1.0,
        stocks: [],
      };

      const updateDto = { yieldFactor: 0.5 };

      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.product.update.mockResolvedValue({
        ...existingProduct,
        yieldFactor: 0.5,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      await service.update("prod-1", updateDto, tenantId);

      expect(prismaService.product.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            yieldFactor: 0.5,
          }),
        }),
      );
    });

    it("should handle update with waste percentage zero", async () => {
      const existingProduct = {
        id: "prod-1",
        tenantId,
        purchasePrice: 10,
        wastePercentage: 20,
        profitMargin: 0,
        stocks: [],
      };

      const updateDto = { wastePercentage: 0 };

      prismaService.product.findFirst.mockResolvedValue(existingProduct);
      prismaService.product.update.mockResolvedValue({
        ...existingProduct,
        wastePercentage: 0,
        yieldFactor: 1.0,
        purchaseFormats: [],
        nutritionalInfo: null,
        category: null,
        supplier: null,
        stocks: [],
      });

      await service.update("prod-1", updateDto, tenantId);

      expect(prismaService.product.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            wastePercentage: 0,
            yieldFactor: 1.0,
          }),
        }),
      );
    });
  });

  describe("getStockAlertsCount with several warehouses", () => {
    it("counts empty by total and low by any warehouse under its minimum", async () => {
      prismaService.product.findMany.mockResolvedValue([
        // 10 en General y 1 en Barra (mín 3) → bajo
        {
          stocks: [
            { quantity: 10, minimumStock: 0 },
            { quantity: 1, minimumStock: 3 },
          ],
        },
        // 0 en Barra sin mínimo pero 5 en General → bien
        {
          stocks: [
            { quantity: 5, minimumStock: 0 },
            { quantity: 0, minimumStock: 0 },
          ],
        },
        // nada en ningún almacén → sin stock
        { stocks: [{ quantity: 0, minimumStock: 2 }] },
      ]);

      const result = await service.getStockAlertsCount(tenantId);

      expect(result).toEqual({ total: 3, low: 1, empty: 1 });
    });
  });

  describe("getSupplierPriceTrend", () => {
    const setup = (currentAvg: number, lastAvg: number) => {
      prismaService.supplier.findFirst.mockResolvedValue({ id: "s1" });
      prismaService.product.findMany.mockResolvedValue([
        { purchasePrice: currentAvg },
      ]);
      prismaService.supplierPriceHistory.findFirst.mockResolvedValue({
        averagePrice: lastAvg,
        recordDate: new Date(),
      });
    };

    it("counts a change below 0.05 % as stable, so the badge never says «Subió (0,0 %)»", async () => {
      setup(100.04, 100);
      const result = await service.getSupplierPriceTrend("s1", tenantId);
      expect(result.status).toBe("stable");
    });

    it("reports increased and decreased once the change passes 0.05 %", async () => {
      setup(100.06, 100);
      expect((await service.getSupplierPriceTrend("s1", tenantId)).status).toBe(
        "increased",
      );
      setup(99.9, 100);
      expect((await service.getSupplierPriceTrend("s1", tenantId)).status).toBe(
        "decreased",
      );
    });

    it("does not divide by zero when the previous average was 0", async () => {
      setup(4.55, 0);
      const result = await service.getSupplierPriceTrend("s1", tenantId);
      expect(result).toMatchObject({ status: "stable", percentage: 0 });
    });
  });

  describe("getAllPriceHistory", () => {
    beforeEach(() => {
      prismaService.productPriceHistory.findMany.mockResolvedValue([]);
      prismaService.productPriceHistory.count.mockResolvedValue(0);
    });

    it("leaves out non-inventory charges (portes, logística) from the general history", async () => {
      await service.getAllPriceHistory(tenantId, { page: 1, limit: 25 });
      expect(
        prismaService.productPriceHistory.findMany.mock.calls.at(-1)[0].where,
      ).toEqual({ tenantId, product: { tracksInventory: true } });
    });

    it("filters by product name, dates and only price increases", async () => {
      const from = new Date("2026-12-01T00:00:00.000Z");
      const to = new Date("2026-12-10T23:59:59.999Z");
      await service.getAllPriceHistory(tenantId, {
        page: 1,
        limit: 25,
        search: " huevos ",
        from,
        to,
        onlyIncreases: true,
      });
      expect(
        prismaService.productPriceHistory.findMany.mock.calls.at(-1)[0].where,
      ).toEqual({
        tenantId,
        product: {
          tracksInventory: true,
          name: { contains: "huevos", mode: "insensitive" },
        },
        recordedAt: { gte: from, lte: to },
        newPrice: { gt: "previousPriceRef" },
      });
    });

    it("still shows a specific product's history even if it is not inventory", async () => {
      await service.getAllPriceHistory(tenantId, {
        page: 1,
        limit: 25,
        productId: "p1",
      });
      expect(
        prismaService.productPriceHistory.findMany.mock.calls.at(-1)[0].where,
      ).toEqual({ tenantId, productId: "p1" });
    });
  });

  describe("getSuppliersPriceTrends", () => {
    it("returns every supplier's trend from one query and records only what is due", async () => {
      const recent = new Date();
      const old = new Date(Date.now() - 2 * 86400000);
      prismaService.product.groupBy.mockResolvedValue([
        { supplierId: "up", _avg: { purchasePrice: 110 } },
        { supplierId: "same", _avg: { purchasePrice: 50 } },
        { supplierId: "new", _avg: { purchasePrice: 7 } },
      ]);
      prismaService.supplierPriceHistory.findMany.mockResolvedValue([
        { supplierId: "up", averagePrice: 100, recordDate: recent },
        { supplierId: "same", averagePrice: 50, recordDate: old },
      ]);
      prismaService.supplierPriceHistory.createMany.mockClear();

      const result = await service.getSuppliersPriceTrends(tenantId);

      expect(result.up).toMatchObject({ status: "increased", percentage: 10 });
      expect(result.same).toMatchObject({ status: "stable" });
      expect(result.new).toMatchObject({ status: "stable", percentage: 0 });
      // «up» cambió más de un 5 %, «same» lleva más de 24 h y «new» no tenía registro.
      expect(
        prismaService.supplierPriceHistory.createMany.mock.calls[0][0].data.map(
          (d: any) => d.supplierId,
        ),
      ).toEqual(["up", "same", "new"]);
    });
  });
});
