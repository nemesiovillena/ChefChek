import { BadRequestException, NotFoundException } from "@nestjs/common";
import { PortionCounterService } from "./portion-counter.service";

/** Elegir en qué almacén se guarda el plato ya hecho de un contador. */
describe("PortionCounterService.update (se guarda en)", () => {
  const makeService = (counter: object, warehouse: object | null) => {
    const prisma: any = {
      portionCounter: {
        findFirst: jest.fn().mockResolvedValue({ id: "c1", ...counter }),
        update: jest.fn().mockResolvedValue({ id: "c1" }),
      },
      warehouse: { findFirst: jest.fn().mockResolvedValue(warehouse) },
    };
    const service = new PortionCounterService(
      prisma,
      { refreshAlerts: jest.fn() } as any,
      {} as any,
    );
    return { service, prisma };
  };
  const recipe = { recipeId: "r1", productId: null };

  it("guarda el almacén de una receta si es del local y está activo", async () => {
    const { service, prisma } = makeService(recipe, { id: "w1" });
    await service.update("t1", "c1", { storageWarehouseId: "w1" });
    expect(prisma.warehouse.findFirst).toHaveBeenCalledWith({
      where: { id: "w1", tenantId: "t1", isActive: true, deletedAt: null },
      select: { id: true },
    });
    expect(prisma.portionCounter.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { storageWarehouseId: "w1" },
    });
  });

  it("null lo deja sin sitio", async () => {
    const { service, prisma } = makeService(recipe, null);
    await service.update("t1", "c1", { storageWarehouseId: null });
    expect(prisma.portionCounter.update).toHaveBeenCalledWith({
      where: { id: "c1" },
      data: { storageWarehouseId: null },
    });
  });

  it("rechaza un almacén de otro local o inactivo", async () => {
    const { service, prisma } = makeService(recipe, null);
    await expect(
      service.update("t1", "c1", { storageWarehouseId: "ajeno" }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.portionCounter.update).not.toHaveBeenCalled();
  });

  it("no lo admite en el contador de un artículo, que ya tiene su sitio", async () => {
    const { service, prisma } = makeService(
      { recipeId: null, productId: "p1" },
      { id: "w1" },
    );
    await expect(
      service.update("t1", "c1", { storageWarehouseId: "w1" }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.portionCounter.update).not.toHaveBeenCalled();
  });
});
