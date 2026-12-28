import { NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import { StorageWarehouseService } from "./storage-warehouse.service";

const WAREHOUSES = [
  { id: "w-general", name: "General" },
  { id: "w-cong", name: "Congelador General" },
  { id: "w-cong1", name: "Congelador 1" },
];

function makeService() {
  const prisma = {
    warehouse: { findMany: jest.fn(async () => WAREHOUSES) },
    category: {
      findMany: jest.fn(async () => [
        {
          id: "pescado",
          name: "Pescado",
          parentId: null,
          storageWarehouseId: "w-cong",
        },
        {
          id: "azul",
          name: "Azul",
          parentId: "pescado",
          storageWarehouseId: null,
        },
        {
          id: "helado",
          name: "Helado",
          parentId: null,
          storageWarehouseId: "w-borrado",
        },
      ]),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    product: {
      findMany: jest.fn(async () => [
        { id: "salmon", categoryId: "pescado", storageWarehouseId: null },
        { id: "sardina", categoryId: "azul", storageWarehouseId: null },
        { id: "bacalao", categoryId: "pescado", storageWarehouseId: "w-cong1" },
        { id: "polo", categoryId: "helado", storageWarehouseId: null },
        { id: "suelto", categoryId: null, storageWarehouseId: null },
      ]),
      updateMany: jest.fn(async () => ({ count: 0 })),
    },
  };
  return {
    prisma,
    service: new StorageWarehouseService(prisma as unknown as PrismaService),
  };
}

describe("StorageWarehouseService", () => {
  it("decide por artículo, después por categoría y hereda de la de arriba", async () => {
    const { service } = makeService();
    const map = await service.resolveForProducts("t1", [
      "salmon",
      "sardina",
      "bacalao",
      "polo",
      "suelto",
    ]);
    expect(map.get("salmon")).toMatchObject({
      warehouseId: "w-cong",
      source: "CATEGORY",
      categoryName: "Pescado",
    });
    expect(map.get("sardina")).toMatchObject({ warehouseId: "w-cong" });
    expect(map.get("bacalao")).toMatchObject({
      warehouseId: "w-cong1",
      source: "PRODUCT",
    });
    // Almacén borrado o sin decidir: no se propone nada.
    expect(map.has("polo")).toBe(false);
    expect(map.has("suelto")).toBe(false);
  });

  it("sin sitio decidido, no sigue a su categoría", async () => {
    const { service, prisma } = makeService();
    prisma.product.findMany = jest.fn(async () => [
      {
        id: "salmon",
        categoryId: "pescado",
        storageWarehouseId: null,
        storageUndecided: true,
      },
    ]) as any;
    const map = await service.resolveForProducts("t1", ["salmon"]);
    expect(map.has("salmon")).toBe(false);
  });

  it("lo elegido en la línea manda, salvo que ese almacén ya no exista", async () => {
    const { service } = makeService();
    const map = await service.resolveForLines("t1", [
      { id: "l1", matchedProductId: "salmon", warehouseId: "w-cong1" },
      { id: "l2", matchedProductId: "salmon", warehouseId: "w-borrado" },
      { id: "l3", matchedProductId: "salmon", warehouseId: "w-cong" },
      { id: "l4", matchedProductId: null, warehouseId: "w-general" },
      { id: "l5", matchedProductId: "suelto", warehouseId: null },
    ]);
    expect(map.get("l1")).toMatchObject({
      warehouseId: "w-cong1",
      source: "LINE",
    });
    expect(map.get("l2")).toMatchObject({
      warehouseId: "w-cong",
      source: "CATEGORY",
    });
    // Elegir el sitio de siempre no es un cambio.
    expect(map.get("l3")).toMatchObject({ source: "CATEGORY" });
    expect(map.get("l4")).toMatchObject({ warehouseId: "w-general" });
    expect(map.has("l5")).toBe(false);
  });

  it("no deja elegir un almacén que no existe ni un artículo de otro restaurante", async () => {
    const { service, prisma } = makeService();
    await expect(
      service.setCategory("t1", "pescado", "w-borrado"),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
    await expect(service.setProduct("t1", "ajeno", "w-cong")).rejects.toThrow(
      NotFoundException,
    );
    await service.setCategory("t1", "pescado", null);
    expect(prisma.category.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { storageWarehouseId: null } }),
    );
  });
});

describe("StorageWarehouseService.listArticles", () => {
  const stock = (warehouseId: string, quantity: number, state = "RAW") => ({
    warehouseId,
    quantity,
    state,
    warehouse: { name: WAREHOUSES.find((w) => w.id === warehouseId)!.name },
  });
  const product = (id: string, categoryId: string, stocks: unknown[]) => ({
    id,
    name: id,
    categoryId,
    storageWarehouseId: null,
    referenceUnit: "kilo",
    purchaseFormat: "",
    category: { name: "Pescado" },
    stocks,
    shelves: [],
  });

  function setup() {
    const { prisma, service } = makeService();
    prisma.product.findMany = jest.fn(async () => [
      product("bacalao", "pescado", [stock("w-general", 12)]),
      product("lubina", "pescado", [
        stock("w-cong", 3),
        stock("w-cong", 1.5, "CLEAN"),
      ]),
      product("polo", "helado", [stock("w-cong", 4)]),
      product("otro", "helado", [stock("w-general", 2)]),
    ]) as any;
    (prisma.warehouse as any).findFirst = jest.fn(
      async (a: any) => WAREHOUSES.find((w) => w.id === a.where.id) ?? null,
    );
    return service;
  }

  it("lista lo que se guarda aquí, aunque el stock figure en otro almacén", async () => {
    const list = await setup().listArticles("t1", "w-cong");
    expect(list.map((a) => a.id)).toEqual(["bacalao", "lubina", "polo"]);
    expect(list[0]).toMatchObject({
      quantity: 0,
      storedIn: null,
      elsewhere: [{ warehouseName: "General", quantity: 12, state: "RAW" }],
    });
    // Sucio y limpio van por separado.
    expect(list[1]).toMatchObject({ quantity: 3, cleanQuantity: 1.5 });
  });

  it("incluye lo que hay aquí y se guarda en otro sitio, y dice en cuál", async () => {
    const list = await setup().listArticles("t1", "w-general");
    expect(list.map((a) => [a.id, a.storedIn])).toEqual([
      ["bacalao", "Congelador General"],
      ["otro", null],
    ]);
  });

  it("rechaza un almacén que no es del local", async () => {
    await expect(setup().listArticles("t1", "ajeno")).rejects.toThrow(
      NotFoundException,
    );
  });
});
