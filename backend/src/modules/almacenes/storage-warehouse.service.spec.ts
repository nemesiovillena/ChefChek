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
