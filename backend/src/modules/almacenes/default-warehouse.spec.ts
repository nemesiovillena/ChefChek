import { resolveDefaultWarehouseId } from "./default-warehouse";

describe("resolveDefaultWarehouseId", () => {
  it("returns the existing default warehouse", async () => {
    const db = {
      warehouse: {
        findFirst: jest.fn().mockResolvedValue({ id: "w-general" }),
        create: jest.fn(),
      },
    };

    await expect(resolveDefaultWarehouseId(db, "t1")).resolves.toBe(
      "w-general",
    );
    expect(db.warehouse.findFirst).toHaveBeenCalledWith({
      where: { tenantId: "t1", isDefault: true, deletedAt: null },
      select: { id: true },
    });
    expect(db.warehouse.create).not.toHaveBeenCalled();
  });

  it("creates «General» for a tenant that has no default yet", async () => {
    const db = {
      warehouse: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: "w-new" }),
      },
    };

    await expect(resolveDefaultWarehouseId(db, "t1")).resolves.toBe("w-new");
    expect(db.warehouse.create).toHaveBeenCalledWith({
      data: {
        tenantId: "t1",
        name: "General",
        isDefault: true,
        isActive: true,
      },
      select: { id: true },
    });
  });
});
