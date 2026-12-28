import { Test, TestingModule } from "@nestjs/testing";
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { AlbaranesService } from "./albaranes.service";
import { PrismaService } from "../../common/services/prisma.service";
import { AlbaranStatusService } from "./services/albaran-status.service";
import { StorageWarehouseService } from "../almacenes/storage-warehouse.service";
import { AlbaranStockService } from "./services/albaran-stock.service";
import { AlbaranNumberService } from "./services/albaran-number.service";
import { SupplierMatchingService } from "./services/supplier-matching.service";
import { LineMatchingService } from "./services/line-matching.service";
import { PythonOcrService } from "../ocr/python-ocr.service";
import { OcrConfigService } from "../ocr-config/ocr-config.service";
import { ProductSupplierOffersService } from "../products/product-supplier-offers.service";
import { AlbaranStatus } from "@prisma/client";

describe("AlbaranesService", () => {
  let service: AlbaranesService;

  const prisma = {
    albaran: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    albaranLine: {
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    product: { findFirst: jest.fn(), update: jest.fn() },
    supplier: { findFirst: jest.fn() },
    productPriceHistory: { create: jest.fn() },
    purchaseOrderLine: { updateMany: jest.fn() },
    cuinerAlbaranExport: { findUnique: jest.fn() },
    // Almacenes: «w-general» es el predeterminado; cualquier otro id pedido
    // existe y está activo salvo que el test diga lo contrario.
    warehouse: {
      findFirst: jest.fn(async (args: any) =>
        args.where.isDefault ? { id: "w-general" } : { id: args.where.id },
      ),
      findMany: jest.fn(),
      create: jest.fn(),
    },
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
  };
  const numberService = {
    generateInternalNumber: jest.fn().mockResolvedValue("ALB-0001"),
  };
  const statusService = {
    transitionStatus: jest.fn().mockResolvedValue(undefined),
    syncOrderLink: jest.fn().mockResolvedValue(undefined),
    findSingleOpenOrder: jest.fn().mockResolvedValue(null),
  };
  const stockService = {
    syncReceivedStock: jest.fn().mockResolvedValue(undefined),
    releaseReceivedStock: jest.fn().mockResolvedValue(undefined),
    processAddedLine: jest.fn().mockResolvedValue(undefined),
    applyQuantityCorrection: jest.fn().mockResolvedValue(undefined),
    // La conversión a precio de formato tiene sus propios tests
    // (stock-units.util.spec): aquí devuelve el coste tal cual.
    formatPriceForLine: jest.fn(
      async (
        _tx: unknown,
        _productId: string,
        _supplierId: string | null,
        _tenantId: string,
        _line: unknown,
        unitCost: number,
      ) => unitCost,
    ),
  };
  const supplierMatching = {
    matchSupplier: jest.fn(),
    enrichSupplierFromOcr: jest.fn().mockResolvedValue(undefined),
  };
  const lineMatching = {
    matchAllLines: jest.fn().mockResolvedValue(undefined),
    rememberAlias: jest.fn().mockResolvedValue(undefined),
    forgetAlias: jest.fn().mockResolvedValue(undefined),
  };
  const pythonOcrService = {
    processImage: jest.fn(),
  };
  const ocrConfigService = {
    resolveForUpload: jest.fn(),
  };
  const offersService = {
    upsertOffer: jest.fn(),
  };

  beforeEach(async () => {
    // Por defecto la resolución no aporta modelo/key (path regex), igual que
    // las llamadas existentes a createFromUpload sin aiModel/aiApiKey.
    ocrConfigService.resolveForUpload.mockResolvedValue({
      aiModel: undefined,
      aiApiKey: undefined,
    });
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AlbaranesService,
        { provide: PrismaService, useValue: prisma },
        { provide: AlbaranStatusService, useValue: statusService },
        { provide: AlbaranStockService, useValue: stockService },
        {
          provide: StorageWarehouseService,
          useValue: { resolveForLines: jest.fn(async () => new Map()) },
        },
        { provide: AlbaranNumberService, useValue: numberService },
        { provide: SupplierMatchingService, useValue: supplierMatching },
        { provide: LineMatchingService, useValue: lineMatching },
        { provide: PythonOcrService, useValue: pythonOcrService },
        { provide: OcrConfigService, useValue: ocrConfigService },
        { provide: ProductSupplierOffersService, useValue: offersService },
      ],
    }).compile();

    service = module.get<AlbaranesService>(AlbaranesService);
  });

  afterEach(() => jest.clearAllMocks());

  const albaran = (overrides = {}) => ({
    id: "alb-1",
    tenantId: "t1",
    status: AlbaranStatus.PENDIENTE,
    lines: [],
    ...overrides,
  });

  describe("create", () => {
    it("creates an albaran with explicit date and maps lines", async () => {
      prisma.albaran.create.mockResolvedValue({ id: "alb-1" });
      const dto = {
        supplierId: "s1",
        albaranNumber: "A-1",
        date: "2024-01-01",
        grossAmount: 100,
        base: 100,
        vatTotal: 10,
        total: 110,
        warehouseId: "w1",
        notes: "n",
        lines: [{ description: "x", quantity: 2, unitPrice: 5 }],
      };

      await service.create(dto as any, "t1");

      expect(numberService.generateInternalNumber).toHaveBeenCalledWith("t1");
      expect(prisma.albaran.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          tenantId: "t1",
          supplierId: "s1",
          date: new Date("2024-01-01"),
          lines: { create: expect.any(Array) },
        }),
        include: { lines: true, supplier: true },
      });
    });

    it("defaults date to now when not provided", async () => {
      prisma.albaran.create.mockResolvedValue({ id: "alb-2" });
      const before = Date.now();

      await service.create(
        { lines: [{ description: "y", quantity: 1, unitPrice: 2 }] } as any,
        "t1",
      );

      const callArg = prisma.albaran.create.mock.calls[0][0];
      expect(callArg.data.date.getTime()).toBeGreaterThanOrEqual(before);
    });
  });

  describe("findAll", () => {
    beforeEach(() => {
      prisma.albaran.findMany.mockResolvedValue([{ id: "a" }]);
      prisma.albaran.count.mockResolvedValue(1);
    });

    it("uses default page/limit with empty query", async () => {
      const res = await service.findAll({} as any, "t1");
      const callArg = prisma.albaran.findMany.mock.calls[0][0];
      expect(callArg.skip).toBe(0);
      expect(callArg.take).toBe(20);
      expect(res.meta).toEqual({ total: 1, page: 1, limit: 20, totalPages: 1 });
    });

    it("excludes archived albaranes when no status filter is given", async () => {
      await service.findAll({} as any, "t1");
      const { where } = prisma.albaran.findMany.mock.calls[0][0];
      expect(where.status).toEqual({ not: AlbaranStatus.ARCHIVADO });
    });

    it("solo los de ese proveedor sin pedido vinculado cuando se pide unlinked", async () => {
      await service.findAll(
        { supplierId: "s1", pending: true, unlinked: true } as any,
        "t1",
      );
      const { where } = prisma.albaran.findMany.mock.calls[0][0];
      expect(where.supplierId).toBe("s1");
      expect(where.purchaseOrderId).toBeNull();
    });

    it("returns archived albaranes when status ARCHIVADO is requested", async () => {
      await service.findAll({ status: AlbaranStatus.ARCHIVADO } as any, "t1");
      const { where } = prisma.albaran.findMany.mock.calls[0][0];
      expect(where.status).toBe(AlbaranStatus.ARCHIVADO);
    });

    it("combines ARCHIVADO status with pre-window dates when olderThan is given", async () => {
      await service.findAll({ olderThan: "2024-01-15" } as any, "t1");
      const { where } = prisma.albaran.findMany.mock.calls[0][0];
      expect(where.AND).toEqual([
        {
          OR: [
            { status: AlbaranStatus.ARCHIVADO },
            { date: { lt: new Date("2024-01-15") } },
          ],
        },
      ]);
      // Sin el filtro por defecto de estado: los ARCHIVADO deben poder salir
      expect(where.status).toBeUndefined();
    });

    it("keeps search OR separate from the olderThan AND condition", async () => {
      await service.findAll(
        { olderThan: "2024-01-15", search: "foo" } as any,
        "t1",
      );
      const { where } = prisma.albaran.findMany.mock.calls[0][0];
      expect(where.AND).toHaveLength(1);
      expect(where.OR).toHaveLength(4);
    });

    it("filters PENDIENTE and REVISADO when pending is requested, ignoring status", async () => {
      await service.findAll(
        { pending: true, status: AlbaranStatus.CONFIRMADO } as any,
        "t1",
      );
      const { where } = prisma.albaran.findMany.mock.calls[0][0];
      expect(where.status).toEqual({
        in: [AlbaranStatus.PENDIENTE, AlbaranStatus.REVISADO],
      });
    });

    it("applies supplierId, status, search, date range and pagination", async () => {
      await service.findAll(
        {
          supplierId: "s1",
          status: AlbaranStatus.REVISADO,
          search: "foo",
          dateFrom: "2024-01-01",
          dateTo: "2024-02-01",
          page: 2,
          limit: 5,
        } as any,
        "t1",
      );

      const { where, skip, take } = prisma.albaran.findMany.mock.calls[0][0];
      expect(where.supplierId).toBe("s1");
      expect(where.status).toBe(AlbaranStatus.REVISADO);
      expect(where.OR).toHaveLength(4);
      expect(where.OR).toContainEqual({
        supplier: { name: { contains: "foo", mode: "insensitive" } },
      });
      expect(where.date.gte).toEqual(new Date("2024-01-01"));
      expect(where.date.lte).toEqual(new Date("2024-02-01"));
      expect(skip).toBe(5);
      expect(take).toBe(5);
    });

    it("builds date filter with only dateFrom", async () => {
      await service.findAll({ dateFrom: "2024-01-01" } as any, "t1");
      const { date } = prisma.albaran.findMany.mock.calls[0][0].where;
      expect(date.gte).toEqual(new Date("2024-01-01"));
      expect(date.lte).toBeUndefined();
    });

    it("builds date filter with only dateTo", async () => {
      await service.findAll({ dateTo: "2024-02-01" } as any, "t1");
      const { date } = prisma.albaran.findMany.mock.calls[0][0].where;
      expect(date.lte).toEqual(new Date("2024-02-01"));
      expect(date.gte).toBeUndefined();
    });
  });

  describe("countByStatus", () => {
    it("counts pending without date limit and the rest from since", async () => {
      prisma.albaran.count
        .mockResolvedValueOnce(10)
        .mockResolvedValueOnce(4)
        .mockResolvedValueOnce(5);
      const res = await service.countByStatus("t1", "2024-01-15");
      expect(res).toEqual({ all: 10, pending: 4, confirmed: 5 });
      const [allArg, pendingArg, confirmedArg] =
        prisma.albaran.count.mock.calls.map((c: any[]) => c[0].where);
      const since = { gte: new Date("2024-01-15") };
      expect(allArg).toEqual({
        tenantId: "t1",
        status: { not: AlbaranStatus.ARCHIVADO },
        date: since,
      });
      expect(pendingArg).toEqual({
        tenantId: "t1",
        status: { in: [AlbaranStatus.PENDIENTE, AlbaranStatus.REVISADO] },
      });
      expect(confirmedArg).toEqual({
        tenantId: "t1",
        status: AlbaranStatus.CONFIRMADO,
        date: since,
      });
    });
  });

  describe("findOne", () => {
    it("returns the albaran when found", async () => {
      prisma.albaran.findFirst.mockResolvedValue({ id: "alb-1" });
      await expect(service.findOne("alb-1", "t1")).resolves.toEqual({
        id: "alb-1",
      });
    });

    it("throws NotFound when not found", async () => {
      prisma.albaran.findFirst.mockResolvedValue(null);
      await expect(service.findOne("x", "t1")).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe("checkDuplicate", () => {
    it("returns null when supplierId is missing", async () => {
      const result = await service.checkDuplicate("t1", undefined, "A-1");
      expect(result).toBeNull();
      expect(prisma.albaran.findFirst).not.toHaveBeenCalled();
    });

    it("returns null when albaranNumber is empty or only whitespace", async () => {
      expect(await service.checkDuplicate("t1", "s1", "")).toBeNull();
      expect(await service.checkDuplicate("t1", "s1", "   ")).toBeNull();
      expect(prisma.albaran.findFirst).not.toHaveBeenCalled();
    });

    it.each(["MANUAL-123", "OCR-456", "FALLBACK-789"])(
      "returns null for synthetic autogenerated numbers (%s)",
      async (synthetic) => {
        const result = await service.checkDuplicate("t1", "s1", synthetic);
        expect(result).toBeNull();
        expect(prisma.albaran.findFirst).not.toHaveBeenCalled();
      },
    );

    it("queries by tenant, supplier and trimmed case-insensitive number", async () => {
      prisma.albaran.findFirst.mockResolvedValue(null);

      await service.checkDuplicate("t1", "s1", "  A-1  ");

      expect(prisma.albaran.findFirst).toHaveBeenCalledWith({
        where: {
          tenantId: "t1",
          supplierId: "s1",
          albaranNumber: { equals: "A-1", mode: "insensitive" },
        },
        select: {
          id: true,
          albaranNumber: true,
          date: true,
          status: true,
          total: true,
        },
        orderBy: { createdAt: "desc" },
      });
    });

    it("excludes the given id (edit scenario, avoids self-match)", async () => {
      prisma.albaran.findFirst.mockResolvedValue(null);

      await service.checkDuplicate("t1", "s1", "A-1", "alb-1");

      const { where } = prisma.albaran.findFirst.mock.calls[0][0];
      expect(where.id).toEqual({ not: "alb-1" });
    });

    it("returns the existing albaran when a match is found", async () => {
      const existing = {
        id: "alb-old",
        albaranNumber: "A-1",
        date: new Date("2024-01-01"),
        status: AlbaranStatus.CONFIRMADO,
        total: 100,
      };
      prisma.albaran.findFirst.mockResolvedValue(existing);

      const result = await service.checkDuplicate("t1", "s1", "A-1");

      expect(result).toEqual(existing);
    });
  });

  describe("warehouse", () => {
    it("a new albarán without warehouse goes to the default one", async () => {
      prisma.albaran.create.mockResolvedValue({ id: "alb-1" });

      await service.create({ lines: [] } as any, "t1");

      expect(prisma.albaran.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ warehouseId: "w-general" }),
        }),
      );
    });

    it("keeps the warehouse chosen on creation", async () => {
      prisma.albaran.create.mockResolvedValue({ id: "alb-1" });

      await service.create({ warehouseId: "w-barra", lines: [] } as any, "t1");

      expect(prisma.warehouse.findFirst).toHaveBeenCalledWith({
        where: { id: "w-barra", tenantId: "t1", isActive: true },
        select: { id: true },
      });
      expect(prisma.albaran.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ warehouseId: "w-barra" }),
        }),
      );
    });

    it("rejects a warehouse from another tenant or inactive", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.warehouse.findFirst.mockResolvedValueOnce(null);

      await expect(
        service.update("alb-1", { warehouseId: "ajeno" } as any, "t1"),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.albaran.update).not.toHaveBeenCalled();
    });

    it("changes the warehouse of an albarán not yet confirmed", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaran.update.mockResolvedValue({ id: "alb-1" });

      await service.update(
        "alb-1",
        { warehouseId: "w-congelador" } as any,
        "t1",
      );

      expect(prisma.albaran.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ warehouseId: "w-congelador" }),
        }),
      );
    });

    it("does not touch the warehouse when the body does not bring it", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaran.update.mockResolvedValue({ id: "alb-1" });

      await service.update("alb-1", { notes: "x" } as any, "t1");

      expect(prisma.albaran.update.mock.calls[0][0].data.warehouseId).toBe(
        undefined,
      );
    });

    it("lists active warehouses with the default first", async () => {
      prisma.warehouse.findMany.mockResolvedValue([
        { id: "w-general", name: "General", isDefault: true },
      ]);

      await service.listWarehouseOptions("t1");

      expect(prisma.warehouse.findMany).toHaveBeenCalledWith({
        where: { tenantId: "t1", isActive: true },
        select: { id: true, name: true, isDefault: true },
        orderBy: [{ isDefault: "desc" }, { name: "asc" }],
      });
    });
  });

  describe("update", () => {
    it("throws BadRequest when albaran is CONFIRMADO", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ status: AlbaranStatus.CONFIRMADO }),
      );
      await expect(service.update("alb-1", {} as any, "t1")).rejects.toThrow(
        BadRequestException,
      );
    });

    it("throws BadRequest when albaran is ARCHIVADO", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ status: AlbaranStatus.ARCHIVADO }),
      );
      await expect(service.update("alb-1", {} as any, "t1")).rejects.toThrow(
        BadRequestException,
      );
    });

    it("updates header when status allows it", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaran.update.mockResolvedValue({ id: "alb-1" });

      await service.update("alb-1", { notes: "updated" } as any, "t1");

      expect(prisma.albaran.update).toHaveBeenCalledWith({
        where: { id: "alb-1" },
        data: expect.objectContaining({ notes: "updated" }),
        include: { lines: true, supplier: true, purchaseOrder: true },
      });
    });

    it("permite vincular un pedido de compra (purchaseOrderId)", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaran.update.mockResolvedValue({ id: "alb-1" });

      await service.update("alb-1", { purchaseOrderId: "o1" } as any, "t1");

      expect(prisma.albaran.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ purchaseOrderId: "o1" }),
        }),
      );
    });

    it("elegir proveedor vincula solo su único pedido pendiente", async () => {
      const date = new Date("2026-11-05");
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ purchaseOrderId: null, date }),
      );
      prisma.albaran.update.mockResolvedValue({
        id: "alb-1",
        purchaseOrderId: "po-1",
      });
      statusService.findSingleOpenOrder.mockResolvedValueOnce("po-1");

      await service.update("alb-1", { supplierId: "s1" } as any, "t1");

      expect(statusService.findSingleOpenOrder).toHaveBeenCalledWith(
        "t1",
        "s1",
        date,
      );
      expect(prisma.albaran.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            supplierId: "s1",
            purchaseOrderId: "po-1",
          }),
        }),
      );
      expect(statusService.syncOrderLink).toHaveBeenCalledWith(
        "t1",
        expect.anything(),
        null,
        "po-1",
      );
    });

    it("elegir proveedor no toca un albarán que ya tiene pedido", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ purchaseOrderId: "po-old" }),
      );
      prisma.albaran.update.mockResolvedValue({ id: "alb-1" });

      await service.update("alb-1", { supplierId: "s1" } as any, "t1");

      expect(statusService.findSingleOpenOrder).not.toHaveBeenCalled();
      expect(statusService.syncOrderLink).not.toHaveBeenCalled();
    });

    it("permite desvincular el pedido enviando purchaseOrderId null", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaran.update.mockResolvedValue({ id: "alb-1" });

      await service.update("alb-1", { purchaseOrderId: null } as any, "t1");

      expect(prisma.albaran.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ purchaseOrderId: null }),
        }),
      );
    });
  });

  describe("updateDate", () => {
    it("corrige la fecha de un albarán confirmado", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ status: AlbaranStatus.CONFIRMADO }),
      );
      prisma.albaran.update.mockResolvedValue({ id: "alb-1" });

      await service.updateDate("alb-1", { date: "2026-09-28" }, "t1");

      expect(prisma.albaran.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "alb-1" },
          data: { date: new Date("2026-09-28T00:00:00.000Z") },
        }),
      );
    });

    it("rechaza una fecha imposible", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaran.update.mockClear();

      await expect(
        service.updateDate("alb-1", { date: "2026-02-31" }, "t1"),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.albaran.update).not.toHaveBeenCalled();
    });
  });

  describe("updateLine", () => {
    const existingLine = {
      id: "l1",
      albaranId: "alb-1",
      quantity: 2,
      unitPrice: 5,
      vatPercent: 10,
    };

    it("throws NotFound when line does not exist", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaranLine.findFirst.mockResolvedValue(null);
      await expect(
        service.updateLine("alb-1", "l1", {} as any, "t1"),
      ).rejects.toThrow(NotFoundException);
    });

    it("recalculates lineAmount using existing unitPrice when only quantity changes", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaranLine.findFirst.mockResolvedValue(existingLine);
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.updateLine("alb-1", "l1", { quantity: "4" } as any, "t1");

      const { data } = prisma.albaranLine.update.mock.calls[0][0];
      expect(data.quantity).toBe(4);
      expect(data.lineAmount).toBe(20);
    });

    it("el neto sin descuento sigue a cantidad × precio al cambiar la cantidad", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaranLine.findFirst.mockResolvedValue({
        ...existingLine,
        quantity: 4.1,
        unitPrice: 4.5,
        lineAmount: 18.45,
        totalPrice: 18.45,
      });
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.updateLine("alb-1", "l1", { quantity: "4.5" } as any, "t1");

      const { data } = prisma.albaranLine.update.mock.calls[0][0];
      expect(data.lineAmount).toBeCloseTo(20.25);
      expect(data.totalPrice).toBe(20.25);
    });

    it("sin total del papel, el total del albarán sigue a la línea editada", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ ocrRawData: { total_amount: 0 } }),
      );
      prisma.albaranLine.findFirst.mockResolvedValue({
        ...existingLine,
        quantity: 7.3,
        unitPrice: 4.5,
        vatPercent: 4,
        lineAmount: 32.85,
        totalPrice: 32.85,
      });
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.updateLine("alb-1", "l1", { quantity: "2.3" } as any, "t1");

      // −5 kg × 4,50 € = −22,50 base; IVA 4 % = −0,90
      expect(prisma.albaran.update).toHaveBeenCalledWith({
        where: { id: "alb-1" },
        data: {
          grossAmount: { increment: -22.5 },
          base: { increment: -22.5 },
          vatTotal: { increment: -0.9 },
          total: { increment: -23.4 },
        },
      });
    });

    it("con total del papel, editar la línea no mueve el total del albarán", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ ocrRawData: { total_amount: 100 } }),
      );
      prisma.albaranLine.findFirst.mockResolvedValue(existingLine);
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.updateLine("alb-1", "l1", { quantity: "4" } as any, "t1");

      expect(prisma.albaran.update).not.toHaveBeenCalled();
    });

    it("total del papel que salió de las líneas: sigue a la cantidad corregida", async () => {
      const truffle = {
        id: "l1",
        albaranId: "alb-1",
        quantity: 1.315,
        unitPrice: 550,
        vatPercent: 10,
        lineAmount: 723.25,
        totalPrice: 723.3,
      };
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          total: 795.63,
          vatTotal: 0,
          ocrRawData: {
            total_amount: 795.63,
            products: [
              {
                quantity: 1.315,
                unit_price: 550,
                vat_percent: 10,
                total_price: 723.3,
              },
            ],
          },
          lines: [truffle],
        }),
      );
      prisma.albaranLine.findFirst.mockResolvedValue(truffle);
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.updateLine(
        "alb-1",
        "l1",
        { quantity: "0.406" } as any,
        "t1",
      );

      const { data } = prisma.albaranLine.update.mock.calls[0][0];
      expect(data.totalPrice).toBe(223.3);
      expect(prisma.albaran.update).toHaveBeenCalledWith({
        where: { id: "alb-1" },
        data: {
          grossAmount: 223.3,
          base: 223.3,
          vatTotal: 22.33,
          total: 245.63,
        },
      });
    });

    it("un neto mayor que el bruto no es descuento: sigue a la cantidad", async () => {
      // 14149 corregido antes del arreglo: neto 723,30 con bruto 223,30.
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaranLine.findFirst.mockResolvedValue({
        ...existingLine,
        quantity: 0.406,
        unitPrice: 550,
        lineAmount: 223.3,
        totalPrice: 723.3,
      });
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.updateLine(
        "alb-1",
        "l1",
        { quantity: "0.41" } as any,
        "t1",
      );

      const { data } = prisma.albaranLine.update.mock.calls[0][0];
      expect(data.totalPrice).toBe(225.5);
    });

    it("respeta el neto con descuento del papel al cambiar la cantidad", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaranLine.findFirst.mockResolvedValue({
        ...existingLine,
        lineAmount: 10,
        totalPrice: 8,
      });
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.updateLine("alb-1", "l1", { quantity: "3" } as any, "t1");

      const { data } = prisma.albaranLine.update.mock.calls[0][0];
      expect(data.lineAmount).toBe(15);
      expect(data.totalPrice).toBe(8);
    });

    it("recalculates lineAmount using both quantity and unitPrice", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaranLine.findFirst.mockResolvedValue(existingLine);
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.updateLine(
        "alb-1",
        "l1",
        { quantity: "3", unitPrice: "10" } as any,
        "t1",
      );

      const { data } = prisma.albaranLine.update.mock.calls[0][0];
      expect(data.lineAmount).toBe(30);
      expect(data.unitPrice).toBe(10);
    });

    it("recalculates lineAmount from existing quantity when only unitPrice changes", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaranLine.findFirst.mockResolvedValue(existingLine);
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.updateLine("alb-1", "l1", { unitPrice: "7" } as any, "t1");

      const { data } = prisma.albaranLine.update.mock.calls[0][0];
      expect(data.unitPrice).toBe(7);
      expect(data.lineAmount).toBe(14);
    });

    it("recalculates priceWithVat from existing unitPrice when only vatPercent changes", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaranLine.findFirst.mockResolvedValue(existingLine);
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.updateLine(
        "alb-1",
        "l1",
        { vatPercent: "21" } as any,
        "t1",
      );

      const { data } = prisma.albaranLine.update.mock.calls[0][0];
      expect(data.vatPercent).toBe(21);
      expect(data.priceWithVat).toBeCloseTo(5 * 1.21);
    });

    it("recalculates priceWithVat using new unitPrice when vatPercent and unitPrice change", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaranLine.findFirst.mockResolvedValue(existingLine);
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.updateLine(
        "alb-1",
        "l1",
        { vatPercent: "10", unitPrice: "20" } as any,
        "t1",
      );

      const { data } = prisma.albaranLine.update.mock.calls[0][0];
      expect(data.priceWithVat).toBeCloseTo(20 * 1.1);
    });

    it("accepts explicit priceWithVat, matchedProductId and simple fields", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaranLine.findFirst.mockResolvedValue(existingLine);
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.updateLine(
        "alb-1",
        "l1",
        {
          articleNumber: "ART",
          lot: "L1",
          description: "desc",
          unit: "kg",
          priceWithVat: "30",
          matchedProductId: "p1",
        } as any,
        "t1",
      );

      expect(prisma.albaranLine.update.mock.calls[0][0].data).toMatchObject({
        articleNumber: "ART",
        lot: "L1",
        description: "desc",
        unit: "kg",
        priceWithVat: 30,
        matchedProductId: "p1",
      });
    });

    it("rejects editing a line of a CONFIRMADO albaran (use correction)", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ status: AlbaranStatus.CONFIRMADO }),
      );

      await expect(
        service.updateLine("alb-1", "l1", { unitPrice: "7" } as any, "t1"),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.albaranLine.update).not.toHaveBeenCalled();
    });
  });

  describe("correctConfirmedLineVat", () => {
    const line = { id: "l1", lineStatus: "CONFIRMADO", unitPrice: 10 };
    const confirmed = () =>
      albaran({ status: AlbaranStatus.CONFIRMADO, lines: [line] });

    beforeEach(() => {
      prisma.albaranLine.update.mockReset();
      prisma.cuinerAlbaranExport.findUnique.mockResolvedValue(null);
    });

    it("rechaza albaranes que no están confirmados", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ status: AlbaranStatus.REVISADO, lines: [line] }),
      );

      await expect(
        service.correctConfirmedLineVat(
          "alb-1",
          "l1",
          { vatPercent: "21" },
          "t1",
        ),
      ).rejects.toThrow(
        "Solo se puede corregir el IVA de albaranes confirmados",
      );
    });

    it("rechaza un IVA que no es un porcentaje válido", async () => {
      prisma.albaran.findFirst.mockResolvedValue(confirmed());

      await expect(
        service.correctConfirmedLineVat(
          "alb-1",
          "l1",
          { vatPercent: "abc" },
          "t1",
        ),
      ).rejects.toThrow("IVA no válido");
      expect(prisma.albaranLine.update).not.toHaveBeenCalled();
    });

    it.each(["ENVIADO", "PENDIENTE"])(
      "no toca el IVA si el envío a Cuiner está %s",
      async (status) => {
        prisma.albaran.findFirst.mockResolvedValue(confirmed());
        prisma.cuinerAlbaranExport.findUnique.mockResolvedValue({ status });

        await expect(
          service.correctConfirmedLineVat(
            "alb-1",
            "l1",
            { vatPercent: "21" },
            "t1",
          ),
        ).rejects.toThrow(BadRequestException);
        expect(prisma.albaranLine.update).not.toHaveBeenCalled();
      },
    );

    it("actualiza solo el IVA y el precio con IVA de la línea", async () => {
      prisma.albaran.findFirst.mockResolvedValue(confirmed());
      prisma.cuinerAlbaranExport.findUnique.mockResolvedValue({
        status: "ERROR",
      });

      await service.correctConfirmedLineVat(
        "alb-1",
        "l1",
        { vatPercent: "21" },
        "t1",
      );

      expect(prisma.albaranLine.update).toHaveBeenCalledWith({
        where: { id: "l1" },
        data: { vatPercent: 21, priceWithVat: 12.1 },
      });
    });
  });

  describe("correctConfirmedLinePrice", () => {
    const confirmedLine = {
      id: "l1",
      lineStatus: "CONFIRMADO",
      matchedProductId: "p1",
      quantity: 10,
      unitPrice: 9.5,
      lineAmount: 95,
      vatPercent: 10,
      totalPrice: null,
    };

    beforeEach(() => {
      // La tx del servicio recibe un cliente con los mismos mocks.
      prisma.$transaction.mockImplementation(
        async (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma),
      );
    });

    it("rejects albaranes that are not CONFIRMADO", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ status: AlbaranStatus.REVISADO }),
      );

      await expect(
        service.correctConfirmedLinePrice(
          "alb-1",
          "l1",
          { unitPrice: "8" } as any,
          "t1",
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it("rejects lines without a matched product", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          status: AlbaranStatus.CONFIRMADO,
          lines: [{ ...confirmedLine, matchedProductId: null }],
        }),
      );

      await expect(
        service.correctConfirmedLinePrice(
          "alb-1",
          "l1",
          { unitPrice: "8" } as any,
          "t1",
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it("updates the line and re-syncs offer + linked order line", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          status: AlbaranStatus.CONFIRMADO,
          supplierId: "s1",
          purchaseOrderId: "po-1",
          lines: [confirmedLine],
        }),
      );
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });
      offersService.upsertOffer.mockResolvedValue({ id: "off-1" });
      prisma.product.findFirst.mockResolvedValue({
        id: "p1",
        unitsPerFormat: 1,
      });
      prisma.purchaseOrderLine.updateMany.mockResolvedValue({ count: 1 });

      await service.correctConfirmedLinePrice(
        "alb-1",
        "l1",
        { unitPrice: "8.9" } as any,
        "t1",
      );

      // Línea: precio nuevo y bruto recalculado (10 × 8.9)
      expect(prisma.albaranLine.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "l1" },
          data: expect.objectContaining({ unitPrice: 8.9, lineAmount: 89 }),
        }),
      );
      // Oferta re-sincronizada con el coste efectivo y preferencia
      expect(offersService.upsertOffer).toHaveBeenCalledWith(
        "p1",
        "s1",
        "t1",
        { purchasePrice: 8.9, netPrice: 8.9 },
        expect.anything(),
        "alb-1",
        true,
      );
      // Pedido vinculado: precio recibido re-volcado
      expect(prisma.purchaseOrderLine.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { orderId: "po-1", productId: "p1" },
          data: { receivedPrice: 8.9 },
        }),
      );
    });

    it("accepts a negative price (returned container) without touching cost", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          status: AlbaranStatus.CONFIRMADO,
          supplierId: "s1",
          purchaseOrderId: "po-1",
          lines: [{ ...confirmedLine, quantity: 1, unitPrice: 0 }],
        }),
      );
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.correctConfirmedLinePrice(
        "alb-1",
        "l1",
        { unitPrice: "-30", totalPrice: "-30" } as any,
        "t1",
      );

      expect(prisma.albaranLine.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { unitPrice: -30, lineAmount: -30, totalPrice: -30 },
        }),
      );
      expect(offersService.upsertOffer).not.toHaveBeenCalled();
      expect(prisma.product.update).not.toHaveBeenCalled();
      expect(prisma.productPriceHistory.create).not.toHaveBeenCalled();
      expect(prisma.purchaseOrderLine.updateMany).not.toHaveBeenCalled();
    });

    it("adjusts albaran totals by the corrected line's difference", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          status: AlbaranStatus.CONFIRMADO,
          supplierId: "s1",
          lines: [confirmedLine],
        }),
      );
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });
      offersService.upsertOffer.mockResolvedValue({ id: "off-1" });

      await service.correctConfirmedLinePrice(
        "alb-1",
        "l1",
        { unitPrice: "8.9" } as any,
        "t1",
      );

      // 95 → 89: base -6, IVA 10 % -0.6
      expect(prisma.albaran.update).toHaveBeenCalledWith({
        where: { id: "alb-1" },
        data: {
          grossAmount: { increment: -6 },
          base: { increment: -6 },
          vatTotal: { increment: -0.6 },
          total: { increment: -6.6 },
        },
      });
    });

    it("keeps the paper totals when the albarán was read from paper (OCR)", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          status: AlbaranStatus.CONFIRMADO,
          supplierId: "s1",
          ocrRawData: { total_amount: 75.34 },
          lines: [
            {
              ...confirmedLine,
              quantity: 1,
              unitPrice: 29.28,
              lineAmount: 29.28,
            },
          ],
        }),
      );
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });
      offersService.upsertOffer.mockResolvedValue({ id: "off-1" });

      // Neto del papel con el «Dto. Fijo» restado: la línea pasa a cuadrar
      // con el total impreso, que no debe moverse.
      await service.correctConfirmedLinePrice(
        "alb-1",
        "l1",
        { unitPrice: "29.28", totalPrice: "15.52" } as any,
        "t1",
      );

      expect(prisma.albaranLine.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ totalPrice: 15.52 }),
        }),
      );
      expect(prisma.albaran.update).not.toHaveBeenCalled();
    });

    it("subtracts a returned container from the albaran totals using paper net", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          status: AlbaranStatus.CONFIRMADO,
          supplierId: "s1",
          lines: [
            {
              ...confirmedLine,
              quantity: 1,
              unitPrice: 0,
              lineAmount: 0,
              vatPercent: 21,
              totalPrice: 0,
            },
          ],
        }),
      );
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.correctConfirmedLinePrice(
        "alb-1",
        "l1",
        { unitPrice: "-30", totalPrice: "-30" } as any,
        "t1",
      );

      expect(prisma.albaran.update).toHaveBeenCalledWith({
        where: { id: "alb-1" },
        data: {
          grossAmount: { increment: -30 },
          base: { increment: -30 },
          vatTotal: { increment: -6.3 },
          total: { increment: -36.3 },
        },
      });
    });

    it("uses net-of-paper effective price when applyDiscountToCost is on", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          status: AlbaranStatus.CONFIRMADO,
          supplierId: "s1",
          applyDiscountToCost: true,
          lines: [confirmedLine],
        }),
      );
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });
      offersService.upsertOffer.mockResolvedValue({ id: "off-1" });

      await service.correctConfirmedLinePrice(
        "alb-1",
        "l1",
        { unitPrice: "9.5", totalPrice: "85.5" } as any,
        "t1",
      );

      // Coste efectivo = neto del papel / cantidad = 85.5 / 10
      expect(offersService.upsertOffer).toHaveBeenCalledWith(
        "p1",
        "s1",
        "t1",
        { purchasePrice: 8.55, netPrice: 8.55 },
        expect.anything(),
        "alb-1",
        true,
      );
    });

    it("falls back to flat product price when the albaran has no supplier", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          status: AlbaranStatus.CONFIRMADO,
          supplierId: null,
          lines: [confirmedLine],
        }),
      );
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });
      prisma.product.findFirst.mockResolvedValue({
        id: "p1",
        purchasePrice: 9.5,
        unitSize: 1,
      });
      prisma.productPriceHistory.create.mockResolvedValue({ id: "h-1" });

      await service.correctConfirmedLinePrice(
        "alb-1",
        "l1",
        { unitPrice: "8.9" } as any,
        "t1",
      );

      expect(offersService.upsertOffer).not.toHaveBeenCalled();
      expect(prisma.product.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "p1" },
          data: expect.objectContaining({
            purchasePrice: 8.9,
            previousPurchasePrice: 9.5,
          }),
        }),
      );
      expect(prisma.productPriceHistory.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            productId: "p1",
            previousPrice: 9.5,
            newPrice: 8.9,
          }),
        }),
      );
    });
  });

  describe("correctConfirmedLineQuantity", () => {
    const confirmedLine = {
      id: "l1",
      lineStatus: "CONFIRMADO",
      matchedProductId: "p1",
      quantity: 11.2,
      unit: "kg",
      unitPrice: 1.6,
      vatPercent: 4,
      totalPrice: null,
    };

    beforeEach(() => {
      prisma.$transaction.mockImplementation(
        async (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma),
      );
      prisma.cuinerAlbaranExport.findUnique.mockResolvedValue(null);
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });
    });

    it("rechaza albaranes que no están confirmados", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ status: AlbaranStatus.REVISADO, lines: [confirmedLine] }),
      );

      await expect(
        service.correctConfirmedLineQuantity(
          "alb-1",
          "l1",
          { quantity: "12" } as any,
          "t1",
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it("rechaza cantidad 0", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ status: AlbaranStatus.CONFIRMADO, lines: [confirmedLine] }),
      );

      await expect(
        service.correctConfirmedLineQuantity(
          "alb-1",
          "l1",
          { quantity: "0" } as any,
          "t1",
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it("rechaza si el albarán ya está en Cuiner", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ status: AlbaranStatus.CONFIRMADO, lines: [confirmedLine] }),
      );
      prisma.cuinerAlbaranExport.findUnique.mockResolvedValue({
        status: "ENVIADO",
      });

      await expect(
        service.correctConfirmedLineQuantity(
          "alb-1",
          "l1",
          { quantity: "12" } as any,
          "t1",
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it("actualiza línea, ajusta stock por la diferencia y no toca el coste", async () => {
      const alb = albaran({
        status: AlbaranStatus.CONFIRMADO,
        supplierId: "s1",
        ocrRawData: { total_amount: 176.7 },
        lines: [confirmedLine],
      });
      prisma.albaran.findFirst.mockResolvedValue(alb);

      await service.correctConfirmedLineQuantity(
        "alb-1",
        "l1",
        { quantity: "12.5" } as any,
        "t1",
      );

      expect(prisma.albaranLine.update).toHaveBeenCalledWith({
        where: { id: "l1" },
        data: { quantity: 12.5, lineAmount: 12.5 * 1.6, totalPrice: null },
      });
      expect(stockService.applyQuantityCorrection).toHaveBeenCalledWith(
        prisma,
        alb,
        confirmedLine,
        11.2,
        12.5,
        "t1",
      );
      // Total del papel: los totales del albarán no se mueven
      expect(prisma.albaran.update).not.toHaveBeenCalled();
      // Sin descuento al coste: oferta y coste intactos
      expect(offersService.upsertOffer).not.toHaveBeenCalled();
    });

    it("ajusta totales del albarán manual por la diferencia", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ status: AlbaranStatus.CONFIRMADO, lines: [confirmedLine] }),
      );

      await service.correctConfirmedLineQuantity(
        "alb-1",
        "l1",
        { quantity: "12.2" } as any,
        "t1",
      );

      // +1 kg × 1,60 € = +1,60 base; IVA 4 % = +0,06
      expect(prisma.albaran.update).toHaveBeenCalledWith({
        where: { id: "alb-1" },
        data: {
          grossAmount: { increment: 1.6 },
          base: { increment: 1.6 },
          vatTotal: { increment: 0.06 },
          total: { increment: 1.66 },
        },
      });
    });

    it("con descuento al coste recalcula el coste con el neto del papel", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          status: AlbaranStatus.CONFIRMADO,
          supplierId: "s1",
          applyDiscountToCost: true,
          lines: [
            { ...confirmedLine, quantity: 10, lineAmount: 16, totalPrice: 15 },
          ],
        }),
      );
      offersService.upsertOffer.mockResolvedValue({ id: "off-1" });

      await service.correctConfirmedLineQuantity(
        "alb-1",
        "l1",
        { quantity: "12" } as any,
        "t1",
      );

      expect(offersService.upsertOffer).toHaveBeenCalledWith(
        "p1",
        "s1",
        "t1",
        { purchasePrice: 1.25, netPrice: 1.25 },
        expect.anything(),
        "alb-1",
        true,
      );
    });
  });

  describe("correctConfirmedLineQuantity: neto sin descuento", () => {
    beforeEach(() => {
      prisma.$transaction.mockImplementation(
        async (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma),
      );
      prisma.cuinerAlbaranExport.findUnique.mockResolvedValue(null);
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });
    });

    it("el neto sigue a cantidad × precio y mueve la base del albarán manual", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          status: AlbaranStatus.CONFIRMADO,
          lines: [
            {
              id: "l1",
              lineStatus: "CONFIRMADO",
              matchedProductId: "p1",
              quantity: 4.1,
              unitPrice: 4.5,
              vatPercent: 4,
              lineAmount: 18.45,
              totalPrice: 18.45,
            },
          ],
        }),
      );

      await service.correctConfirmedLineQuantity(
        "alb-1",
        "l1",
        { quantity: "4.5" } as any,
        "t1",
      );

      const { data } = prisma.albaranLine.update.mock.calls[0][0];
      expect(data.totalPrice).toBe(20.25);
      expect(prisma.albaran.update).toHaveBeenCalledWith({
        where: { id: "alb-1" },
        data: {
          grossAmount: { increment: 1.8 },
          base: { increment: 1.8 },
          vatTotal: { increment: 0.07 },
          total: { increment: 1.87 },
        },
      });
    });
  });

  describe("matchLine", () => {
    const line = { id: "l1", description: "Jarrete de cordero" };

    it("throws NotFound when the line does not belong to the albaran", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      await expect(
        service.matchLine("alb-1", "l1", "p1", "t1"),
      ).rejects.toThrow(NotFoundException);
    });

    it("throws NotFound when product does not exist", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran({ lines: [line] }));
      prisma.product.findFirst.mockResolvedValue(null);
      await expect(
        service.matchLine("alb-1", "l1", "p1", "t1"),
      ).rejects.toThrow(NotFoundException);
    });

    it("assigns product match with high confidence", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran({ lines: [line] }));
      prisma.product.findFirst.mockResolvedValue({ id: "p1" });
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.matchLine("alb-1", "l1", "p1", "t1");

      expect(prisma.albaranLine.update).toHaveBeenCalledWith({
        where: { id: "l1" },
        data: {
          matchedProductId: "p1",
          matchStatus: "MATCH_ALTO",
          confidence: 1.0,
          // Cambia de artículo: lo que era 1 ud se vuelve a deducir.
          unitBasis: null,
          warehouseId: null,
        },
      });
      expect(lineMatching.rememberAlias).not.toHaveBeenCalled();
    });

    it("remembers a supplier alias when the albaran has a resolved supplier", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ lines: [line], supplierId: "sup-1" }),
      );
      prisma.product.findFirst.mockResolvedValue({ id: "p1" });
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.matchLine("alb-1", "l1", "p1", "t1", "user-1");

      expect(lineMatching.rememberAlias).toHaveBeenCalledWith({
        tenantId: "t1",
        supplierId: "sup-1",
        description: "Jarrete de cordero",
        productId: "p1",
        confirmedBy: "user-1",
      });
    });
  });

  describe("matchLine en albarán confirmado", () => {
    it("rechaza cambiar el artículo de una línea ✓ que ya dio entrada a stock", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          status: AlbaranStatus.CONFIRMADO,
          lines: [
            { id: "l1", description: "Sacarina", lineStatus: "CONFIRMADO" },
          ],
        }),
      );
      await expect(
        service.matchLine("alb-1", "l1", "p2", "t1"),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.albaranLine.update).not.toHaveBeenCalled();
    });

    it("permite enlazar una línea rechazada para recuperarla", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          status: AlbaranStatus.CONFIRMADO,
          lines: [{ id: "l1", description: "Portes", lineStatus: "RECHAZADO" }],
        }),
      );
      prisma.product.findFirst.mockResolvedValue({ id: "p1" });
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.matchLine("alb-1", "l1", "p1", "t1");

      expect(prisma.albaranLine.update).toHaveBeenCalled();
    });
  });

  describe("unmatchLine", () => {
    const linked = {
      id: "l1",
      description: "SACARINA SOBRES 250 U.COMPOST",
      matchedProductId: "azucar",
      lineStatus: "PENDIENTE",
    };

    it("quita el enlace, vuelve a NUEVO y olvida el alias del proveedor", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          status: AlbaranStatus.REVISADO,
          supplierId: "sup-1",
          lines: [linked],
        }),
      );
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.unmatchLine("alb-1", "l1", "t1");

      expect(lineMatching.forgetAlias).toHaveBeenCalledWith({
        tenantId: "t1",
        supplierId: "sup-1",
        description: "SACARINA SOBRES 250 U.COMPOST",
        productId: "azucar",
      });
      expect(prisma.albaranLine.update).toHaveBeenCalledWith({
        where: { id: "l1" },
        data: {
          matchedProductId: null,
          matchStatus: "NUEVO",
          confidence: 0,
          unitBasis: null,
          warehouseId: null,
          suggestedProductId: null,
          suggestionDismissed: true,
        },
      });
    });

    it("una línea ✓ vuelve a pendiente para revisarla de nuevo", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ lines: [{ ...linked, lineStatus: "CONFIRMADO" }] }),
      );
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.unmatchLine("alb-1", "l1", "t1");

      expect(prisma.albaranLine.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ lineStatus: "PENDIENTE" }),
        }),
      );
      expect(lineMatching.forgetAlias).not.toHaveBeenCalled();
    });

    it("rechaza quitar el enlace en un albarán confirmado", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ status: AlbaranStatus.CONFIRMADO, lines: [linked] }),
      );
      await expect(service.unmatchLine("alb-1", "l1", "t1")).rejects.toThrow(
        BadRequestException,
      );
      expect(prisma.albaranLine.update).not.toHaveBeenCalled();
      expect(lineMatching.forgetAlias).not.toHaveBeenCalled();
    });

    it("no hace nada si la línea no tiene artículo", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ lines: [{ ...linked, matchedProductId: null }] }),
      );
      await service.unmatchLine("alb-1", "l1", "t1");
      expect(prisma.albaranLine.update).not.toHaveBeenCalled();
    });
  });

  describe("setLineStatus", () => {
    it("throws NotFound when line does not exist", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaranLine.findFirst.mockResolvedValue(null);
      await expect(
        service.setLineStatus("alb-1", "l1", "CONFIRMADO", "t1"),
      ).rejects.toThrow(NotFoundException);
    });

    it("throws BadRequest when confirming a line without matched product", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaranLine.findFirst.mockResolvedValue({
        id: "l1",
        matchedProductId: null,
      });
      await expect(
        service.setLineStatus("alb-1", "l1", "CONFIRMADO", "t1"),
      ).rejects.toThrow(BadRequestException);
    });

    it("updates line status when valid", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaranLine.findFirst.mockResolvedValue({
        id: "l1",
        matchedProductId: "p1",
      });
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.setLineStatus("alb-1", "l1", "CONFIRMADO", "t1");

      expect(prisma.albaranLine.update).toHaveBeenCalledWith({
        where: { id: "l1" },
        data: { lineStatus: "CONFIRMADO" },
      });
    });
  });

  describe("setLineStatus: total que sale de las líneas", () => {
    const line = (id: string, quantity: number, lineStatus = "PENDIENTE") => ({
      id,
      quantity,
      unitPrice: 1,
      vatPercent: 0,
      totalPrice: null,
      lineStatus,
      matchedProductId: "p1",
    });

    it("rejecting a line lowers a total that was the sum of the lines", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          total: 30,
          vatTotal: 0,
          lines: [line("l1", 10), line("l2", 20)],
        }),
      );
      prisma.albaranLine.findFirst.mockResolvedValue(line("l2", 20));
      prisma.albaranLine.update.mockResolvedValue({ id: "l2" });

      await service.setLineStatus("alb-1", "l2", "RECHAZADO", "t1");

      expect(prisma.albaran.update).toHaveBeenCalledWith({
        where: { id: "alb-1" },
        data: { grossAmount: 10, base: 10, vatTotal: 0, total: 10 },
      });
    });

    it("recovering a rejected line adds it back", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          total: 10,
          vatTotal: 0,
          lines: [line("l1", 10), line("l2", 20, "RECHAZADO")],
        }),
      );
      prisma.albaranLine.findFirst.mockResolvedValue(
        line("l2", 20, "RECHAZADO"),
      );
      prisma.albaranLine.update.mockResolvedValue({ id: "l2" });

      await service.setLineStatus("alb-1", "l2", "CONFIRMADO", "t1");

      expect(prisma.albaran.update).toHaveBeenCalledWith({
        where: { id: "alb-1" },
        data: { grossAmount: 30, base: 30, vatTotal: 0, total: 30 },
      });
    });

    it("leaves a real paper footer alone", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          total: 25,
          vatTotal: 0,
          lines: [line("l1", 10), line("l2", 20)],
        }),
      );
      prisma.albaranLine.findFirst.mockResolvedValue(line("l2", 20));
      prisma.albaranLine.update.mockResolvedValue({ id: "l2" });

      await service.setLineStatus("alb-1", "l2", "RECHAZADO", "t1");

      expect(prisma.albaran.update).not.toHaveBeenCalled();
    });
  });

  describe("dismissSuggestion", () => {
    it("throws NotFound when line does not exist", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaranLine.findFirst.mockResolvedValue(null);
      await expect(
        service.dismissSuggestion("alb-1", "l1", "t1"),
      ).rejects.toThrow(NotFoundException);
    });

    it("clears the suggestion and marks it as dismissed", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaranLine.findFirst.mockResolvedValue({
        id: "l1",
        suggestedProductId: "p1",
        suggestionDismissed: false,
      });
      prisma.albaranLine.update.mockResolvedValue({ id: "l1" });

      await service.dismissSuggestion("alb-1", "l1", "t1");

      expect(prisma.albaranLine.update).toHaveBeenCalledWith({
        where: { id: "l1" },
        data: { suggestedProductId: null, suggestionDismissed: true },
      });
    });
  });

  describe("updateStatus", () => {
    it("delegates to statusService and reloads the albaran", async () => {
      prisma.albaran.findFirst.mockResolvedValue({
        id: "alb-1",
        status: AlbaranStatus.REVISADO,
      });

      await service.updateStatus("alb-1", AlbaranStatus.REVISADO, "t1");

      expect(statusService.transitionStatus).toHaveBeenCalledWith(
        "alb-1",
        "t1",
        AlbaranStatus.REVISADO,
      );
    });
  });

  describe("remove", () => {
    it("throws BadRequest when CONFIRMADO", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ status: AlbaranStatus.CONFIRMADO }),
      );
      await expect(service.remove("alb-1", "t1")).rejects.toThrow(
        BadRequestException,
      );
    });

    it("deletes when status allows it", async () => {
      prisma.albaran.findFirst.mockResolvedValue(albaran());
      prisma.albaran.delete.mockResolvedValue({ id: "alb-1" });

      await service.remove("alb-1", "t1");

      expect(prisma.albaran.delete).toHaveBeenCalledWith({
        where: { id: "alb-1" },
      });
    });

    it("is idempotent: returns success when already soft-deleted", async () => {
      // findOne (findFirst) filtra los soft-deleted → lanza NotFound aun existiendo
      prisma.albaran.findFirst.mockResolvedValue(null);
      // SQL crudo salta el soft-delete y confirma que SÍ está en la papelera
      const deletedAt = new Date("2026-07-16T14:36:16.999Z");
      prisma.$queryRaw.mockResolvedValue([{ deletedAt }]);

      const result = await service.remove("alb-1", "t1");

      expect(result).toEqual({
        id: "alb-1",
        alreadyDeleted: true,
        deletedAt,
      });
      // No se ejecuta un segundo borrado sobre algo ya borrado
      expect(prisma.albaran.delete).not.toHaveBeenCalled();
    });

    it("throws NotFound when the albaran does not exist at all", async () => {
      prisma.albaran.findFirst.mockResolvedValue(null);
      // SQL crudo no encuentra la fila: no existe (ni viva ni borrada)
      prisma.$queryRaw.mockResolvedValue([]);

      await expect(service.remove("alb-1", "t1")).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe("addLine", () => {
    it("throws NotFound when albaran does not exist", async () => {
      prisma.albaran.findFirst.mockResolvedValue(null);
      await expect(
        service.addLine("alb-1", { description: "x" } as any, "t1"),
      ).rejects.toThrow(NotFoundException);
    });

    it("throws BadRequest when status is ARCHIVADO", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ status: AlbaranStatus.ARCHIVADO, lines: [] }),
      );
      await expect(
        service.addLine("alb-1", { description: "x" } as any, "t1"),
      ).rejects.toThrow(BadRequestException);
    });

    it("vincula el artículo elegido al añadir la línea en un albarán sin confirmar", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ status: AlbaranStatus.REVISADO, lines: [] }),
      );
      prisma.product.findFirst.mockResolvedValue({ id: "p-punto-verde" });
      prisma.albaranLine.create.mockResolvedValue({
        id: "l9",
        lineAmount: 0.5,
        vatPercent: 21,
      });

      await service.addLine(
        "alb-1",
        {
          description: "Punto verde",
          quantity: 1,
          unitPrice: 0.5,
          matchedProductId: "p-punto-verde",
        } as any,
        "t1",
      );

      expect(prisma.product.findFirst).toHaveBeenCalledWith({
        where: { id: "p-punto-verde", tenantId: "t1" },
        select: { id: true },
      });
      expect(prisma.albaranLine.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          matchedProductId: "p-punto-verde",
          matchStatus: "MATCH_ALTO",
          confidence: 1.0,
        }),
      });
    });

    it("rechaza un artículo elegido que no es del tenant", async () => {
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ status: AlbaranStatus.PENDIENTE, lines: [] }),
      );
      prisma.product.findFirst.mockResolvedValue(null);

      await expect(
        service.addLine(
          "alb-1",
          { description: "x", matchedProductId: "otro" } as any,
          "t1",
        ),
      ).rejects.toThrow(NotFoundException);
      expect(prisma.albaranLine.create).not.toHaveBeenCalled();
    });

    it("creates the line and recalculates albaran totals", async () => {
      const existingLine = { lineAmount: 100, vatPercent: 10 };
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({ lines: [existingLine] }),
      );
      const createdLine = {
        id: "l2",
        quantity: 2,
        unitPrice: 5,
        lineAmount: 10,
        vatPercent: 10,
      };
      prisma.albaranLine.create.mockResolvedValue(createdLine);
      prisma.albaran.update.mockResolvedValue({ id: "alb-1" });

      const res = await service.addLine(
        "alb-1",
        { description: "new", quantity: 2, unitPrice: 5 } as any,
        "t1",
      );

      expect(res).toEqual({ success: true, data: createdLine });
      // Sin total del papel (manual): suma solo la línea nueva.
      expect(prisma.albaran.update).toHaveBeenCalledWith({
        where: { id: "alb-1" },
        data: {
          grossAmount: { increment: 10 },
          base: { increment: 10 },
          vatTotal: { increment: 1 },
          total: { increment: 11 },
        },
      });
    });

    it("con total del papel no toca los totales al añadir la línea que faltaba", async () => {
      // Burruezo 05/727: dos líneas con neto 80,89 (bruto 91,92) y total del
      // papel 179,50 que ya incluye el punto verde de 1,40 que faltaba.
      prisma.albaran.findFirst.mockResolvedValue(
        albaran({
          status: AlbaranStatus.REVISADO,
          total: 179.5,
          ocrRawData: { total_amount: 179.5 },
          lines: [
            { lineAmount: 91.92, totalPrice: 80.89, vatPercent: 10 },
            { lineAmount: 91.92, totalPrice: 80.89, vatPercent: 10 },
          ],
        }),
      );
      prisma.albaranLine.create.mockResolvedValue({ id: "l3" });

      await service.addLine(
        "alb-1",
        { description: "CLPPV", quantity: 1, unitPrice: 1.4 } as any,
        "t1",
      );

      expect(prisma.albaranLine.create).toHaveBeenCalled();
      expect(prisma.albaran.update).not.toHaveBeenCalled();
    });

    describe("sobre albarán CONFIRMADO", () => {
      const confirmedAlbaran = () =>
        albaran({
          status: AlbaranStatus.CONFIRMADO,
          lines: [],
          supplierId: "sup-1",
          supplier: { id: "sup-1", name: "Proveedor" },
          warehouseId: "wh-1",
          internalNumber: "ALB-0001",
          applyDiscountToCost: false,
          createdAt: new Date("2026-10-01"),
        });

      beforeEach(() => {
        // La transacción ejecuta el callback con el propio mock como tx.
        prisma.$transaction.mockImplementation((fn: any) => fn(prisma));
        prisma.cuinerAlbaranExport.findUnique.mockResolvedValue(null);
        prisma.product.findFirst.mockResolvedValue({
          id: "prod-1",
          tracksInventory: false,
        });
      });

      it("exige el artículo: sin matchedProductId lanza BadRequest", async () => {
        prisma.albaran.findFirst.mockResolvedValue(confirmedAlbaran());
        await expect(
          service.addLine("alb-1", { description: "TASA" } as any, "t1"),
        ).rejects.toThrow(BadRequestException);
      });

      it("lanza NotFound si el artículo no existe", async () => {
        prisma.albaran.findFirst.mockResolvedValue(confirmedAlbaran());
        prisma.product.findFirst.mockResolvedValue(null);
        await expect(
          service.addLine(
            "alb-1",
            { description: "TASA", matchedProductId: "prod-x" } as any,
            "t1",
          ),
        ).rejects.toThrow(NotFoundException);
      });

      it("bloquea si el albarán ya está enviado a Cuiner", async () => {
        prisma.albaran.findFirst.mockResolvedValue(confirmedAlbaran());
        prisma.cuinerAlbaranExport.findUnique.mockResolvedValue({
          status: "ENVIADO",
        });
        await expect(
          service.addLine(
            "alb-1",
            { description: "TASA", matchedProductId: "prod-1" } as any,
            "t1",
          ),
        ).rejects.toThrow(BadRequestException);
      });

      it("bloquea si el albarán está en cola de envío a Cuiner", async () => {
        prisma.albaran.findFirst.mockResolvedValue(confirmedAlbaran());
        prisma.cuinerAlbaranExport.findUnique.mockResolvedValue({
          status: "PENDIENTE",
        });
        await expect(
          service.addLine(
            "alb-1",
            { description: "TASA", matchedProductId: "prod-1" } as any,
            "t1",
          ),
        ).rejects.toThrow(BadRequestException);
      });

      it("crea la línea nacida confirmada, asienta stock/precios y no toca los totales del papel", async () => {
        const alb = {
          ...confirmedAlbaran(),
          ocrRawData: { total_amount: 255.55 },
        };
        prisma.albaran.findFirst.mockResolvedValue(alb);
        const createdLine = {
          id: "l-tasa",
          lineStatus: "CONFIRMADO",
          matchedProductId: "prod-1",
        };
        prisma.albaranLine.create.mockResolvedValue(createdLine);

        const res = await service.addLine(
          "alb-1",
          {
            description: "CLPPV Art 78 LEY 37/92",
            quantity: 1,
            unitPrice: 1.4,
            vatPercent: 21,
            matchedProductId: "prod-1",
          } as any,
          "t1",
        );

        expect(prisma.albaranLine.create).toHaveBeenCalledWith({
          data: expect.objectContaining({
            lineStatus: "CONFIRMADO",
            matchedProductId: "prod-1",
            matchStatus: "MATCH_ALTO",
            lineAmount: 1.4,
          }),
        });
        // El total del papel ya incluía la línea que faltaba: sumarla otra vez
        // descuadraría el albarán por el importe de la propia línea.
        expect(prisma.albaran.update).not.toHaveBeenCalled();
        expect(stockService.processAddedLine).toHaveBeenCalledWith(
          prisma,
          alb,
          createdLine,
          "t1",
        );
        expect(res).toEqual({ success: true, data: createdLine });
      });

      it("en un albarán manual (sin papel) suma la línea a los totales", async () => {
        prisma.albaran.findFirst.mockResolvedValue(confirmedAlbaran());
        prisma.albaranLine.create.mockResolvedValue({ id: "l-new" });

        await service.addLine(
          "alb-1",
          {
            description: "Tasa",
            quantity: 1,
            unitPrice: 1.4,
            vatPercent: 21,
            matchedProductId: "prod-1",
          } as any,
          "t1",
        );

        // 1,4 € con IVA al 21 %: 0,29 € de IVA (redondeo a 2 decimales).
        expect(prisma.albaran.update).toHaveBeenCalledWith({
          where: { id: "alb-1" },
          data: {
            grossAmount: { increment: 1.4 },
            base: { increment: 1.4 },
            vatTotal: { increment: 0.29 },
            total: { increment: 1.69 },
          },
        });
      });
    });
  });

  describe("createFromUpload", () => {
    const file = (originalname = "a.pdf") =>
      ({
        buffer: Buffer.from("x"),
        originalname,
        mimetype: "application/pdf",
      }) as any;

    it("throws BadRequest when no files provided", async () => {
      await expect(service.createFromUpload([], "t1")).rejects.toThrow(
        BadRequestException,
      );
    });

    it("creates albaran from successful OCR without supplier match", async () => {
      pythonOcrService.processImage.mockResolvedValue({
        success: true,
        document: {
          products: [{ name: "Tomate", quantity: 2, unit_price: 3 }],
        },
      });
      supplierMatching.matchSupplier.mockResolvedValue({ supplierId: null });
      prisma.albaran.create.mockResolvedValue({ id: "alb-ocr", lines: [] });

      await service.createFromUpload([file()], "t1");

      expect(supplierMatching.enrichSupplierFromOcr).not.toHaveBeenCalled();
      expect(prisma.supplier.findFirst).not.toHaveBeenCalled();
      expect(prisma.albaran.create).toHaveBeenCalled();
      expect(lineMatching.matchAllLines).toHaveBeenCalled();
    });

    it("vincula solo el pedido pendiente del proveedor detectado", async () => {
      pythonOcrService.processImage.mockResolvedValue({
        success: true,
        document: {
          document_date: "2026-11-05",
          products: [{ name: "Almendra", quantity: 1, unit_price: 3 }],
        },
      });
      supplierMatching.matchSupplier.mockResolvedValue({ supplierId: "s1" });
      statusService.findSingleOpenOrder.mockResolvedValueOnce("po-1");
      prisma.albaran.create.mockResolvedValue({ id: "alb-ocr", lines: [] });

      await service.createFromUpload([file()], "t1");

      expect(statusService.findSingleOpenOrder).toHaveBeenCalledWith(
        "t1",
        "s1",
        new Date("2026-11-05"),
      );
      expect(prisma.albaran.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            supplierId: "s1",
            purchaseOrderId: "po-1",
          }),
        }),
      );
    });

    it("creates fallback albaran when OCR returns no document", async () => {
      pythonOcrService.processImage.mockResolvedValue({
        success: false,
        error: "boom",
      });
      prisma.albaran.create.mockResolvedValue({ id: "alb-fb", lines: [] });

      await service.createFromUpload([file()], "t1");

      const { data } = prisma.albaran.create.mock.calls[0][0];
      expect(data.status).toBe(AlbaranStatus.PENDIENTE);
      expect(data.albaranNumber).toContain("FALLBACK-");
    });

    it("creates fallback albaran when OCR throws", async () => {
      pythonOcrService.processImage.mockRejectedValue(new Error("network"));
      prisma.albaran.create.mockResolvedValue({ id: "alb-fb2", lines: [] });

      await service.createFromUpload([file()], "t1");

      expect(prisma.albaran.create.mock.calls[0][0].data.notes).toContain(
        "Error en OCR",
      );
    });

    it("merges products from multiple files in upload order", async () => {
      pythonOcrService.processImage
        .mockResolvedValueOnce({
          success: true,
          document: {
            products: [{ name: "Tomate", quantity: 2, unit_price: 3 }],
          },
        })
        .mockResolvedValueOnce({
          success: true,
          document: {
            products: [{ name: "Cebolla", quantity: 1, unit_price: 1 }],
          },
        });
      supplierMatching.matchSupplier.mockResolvedValue({ supplierId: null });
      prisma.albaran.create.mockResolvedValue({ id: "alb-multi", lines: [] });

      await service.createFromUpload(
        [file("hoja1.pdf"), file("hoja2.pdf")],
        "t1",
      );

      const { data } = prisma.albaran.create.mock.calls[0][0];
      expect(data.lines.create).toHaveLength(2);
      expect(data.lines.create[0].description).toBe("Tomate");
      expect(data.lines.create[1].description).toBe("Cebolla");
    });

    it("fills header fields from a later file when an earlier one is missing them", async () => {
      pythonOcrService.processImage
        .mockResolvedValueOnce({
          success: true,
          document: {
            products: [],
            document_date: "2026-08-01",
          },
        })
        .mockResolvedValueOnce({
          success: true,
          document: {
            products: [],
            supplier_name: "Proveedor B",
          },
        });
      supplierMatching.matchSupplier.mockResolvedValue({ supplierId: null });
      prisma.albaran.create.mockResolvedValue({
        id: "alb-merge-header",
        lines: [],
      });

      await service.createFromUpload(
        [file("hoja1.pdf"), file("hoja2.pdf")],
        "t1",
      );

      expect(supplierMatching.matchSupplier).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Proveedor B" }),
      );
      const { data } = prisma.albaran.create.mock.calls[0][0];
      expect(data.date).toEqual(new Date("2026-08-01"));
    });

    it("keeps the first document's value when both files have the same header field", async () => {
      pythonOcrService.processImage
        .mockResolvedValueOnce({
          success: true,
          document: { products: [], supplier_name: "Proveedor A" },
        })
        .mockResolvedValueOnce({
          success: true,
          document: { products: [], supplier_name: "Proveedor B" },
        });
      supplierMatching.matchSupplier.mockResolvedValue({ supplierId: null });
      prisma.albaran.create.mockResolvedValue({
        id: "alb-merge-header-first-wins",
        lines: [],
      });

      await service.createFromUpload(
        [file("hoja1.pdf"), file("hoja2.pdf")],
        "t1",
      );

      expect(supplierMatching.matchSupplier).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Proveedor A" }),
      );
    });

    it("takes the footer totals from the last sheet, not the first sheet's running sum", async () => {
      pythonOcrService.processImage
        .mockResolvedValueOnce({
          success: true,
          document: {
            products: [{ name: "Picos", quantity: 12, unit_price: 3.18 }],
            supplier_name: "MAKRO",
            total_amount: 61.88,
          },
        })
        .mockResolvedValueOnce({
          success: true,
          document: {
            products: [
              { name: "Rodaballo", quantity: 10.5, unit_price: 23.49 },
            ],
            total_amount: 426.1,
            vat_total: 30.5,
          },
        });
      supplierMatching.matchSupplier.mockResolvedValue({ supplierId: null });
      prisma.albaran.create.mockResolvedValue({ id: "alb-footer", lines: [] });

      await service.createFromUpload(
        [file("hoja1.jpg"), file("hoja2.jpg")],
        "t1",
      );

      const { data } = prisma.albaran.create.mock.calls[0][0];
      expect(data.total).toBe(426.1);
      expect(data.ocrRawData.total_amount).toBe(426.1);
      expect(data.ocrRawData.vat_total).toBe(30.5);
      expect(supplierMatching.matchSupplier).toHaveBeenCalledWith(
        expect.objectContaining({ name: "MAKRO" }),
      );
    });

    it("sums every photo's lines when no photo has its own footer (printed + handwritten note)", async () => {
      pythonOcrService.processImage
        .mockResolvedValueOnce({
          success: true,
          document: {
            products: [
              { name: "Nabos", quantity: 10, unit_price: 2, vat_percent: 4 },
            ],
            supplier_name: "FRUTAS CANDELA S.L.",
            total_amount: 20.8,
          },
        })
        .mockResolvedValueOnce({
          success: true,
          document: {
            products: [
              { name: "Alubia", quantity: 1, unit_price: 3.9, vat_percent: 4 },
              { name: "Trigo", quantity: 5, unit_price: 2.81, vat_percent: 4 },
            ],
            total_amount: 17.95,
          },
        });
      supplierMatching.matchSupplier.mockResolvedValue({ supplierId: null });
      prisma.albaran.create.mockResolvedValue({ id: "alb-notes", lines: [] });

      await service.createFromUpload(
        [file("impreso.jpg"), file("a-mano.jpg")],
        "t1",
      );

      const { data } = prisma.albaran.create.mock.calls[0][0];
      expect(data.total).toBe(39.47);
      expect(data.base).toBe(37.95);
      expect(data.vatTotal).toBe(1.52);
      expect(data.ocrRawData.total_amount).toBe(39.47);
    });

    it("keeps the first sheet's total when the last sheet has none", async () => {
      pythonOcrService.processImage
        .mockResolvedValueOnce({
          success: true,
          document: { products: [], total_amount: 99.5 },
        })
        .mockResolvedValueOnce({
          success: true,
          document: { products: [] },
        });
      supplierMatching.matchSupplier.mockResolvedValue({ supplierId: null });
      prisma.albaran.create.mockResolvedValue({ id: "alb-footer2", lines: [] });

      await service.createFromUpload(
        [file("hoja1.jpg"), file("hoja2.jpg")],
        "t1",
      );

      expect(prisma.albaran.create.mock.calls[0][0].data.total).toBe(99.5);
    });

    it("creates albaran with partial results and a warning note when one of several files fails OCR", async () => {
      pythonOcrService.processImage
        .mockResolvedValueOnce({
          success: true,
          document: {
            products: [{ name: "Tomate", quantity: 2, unit_price: 3 }],
          },
        })
        .mockResolvedValueOnce({ success: false, error: "boom" });
      supplierMatching.matchSupplier.mockResolvedValue({ supplierId: null });
      prisma.albaran.create.mockResolvedValue({ id: "alb-partial", lines: [] });

      await service.createFromUpload(
        [file("hoja1.pdf"), file("hoja2.pdf")],
        "t1",
      );

      const { data } = prisma.albaran.create.mock.calls[0][0];
      expect(data.albaranNumber).not.toContain("FALLBACK-");
      expect(data.lines.create).toHaveLength(1);
      expect(data.lines.create[0].description).toBe("Tomate");
      expect(data.notes).toContain("hoja2.pdf");
      expect(data.notes).toContain("boom");
    });

    it("falls back to FALLBACK- albaran when all files fail OCR (multi-file)", async () => {
      pythonOcrService.processImage
        .mockResolvedValueOnce({ success: false, error: "boom1" })
        .mockResolvedValueOnce({ success: false, error: "boom2" });
      prisma.albaran.create.mockResolvedValue({
        id: "alb-fb-multi",
        lines: [],
      });

      await service.createFromUpload([file(), file()], "t1");

      expect(
        prisma.albaran.create.mock.calls[0][0].data.albaranNumber,
      ).toContain("FALLBACK-");
    });
  });
});
