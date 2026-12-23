import { CuinerSalesSchedulerService } from "./cuiner-sales-scheduler.service";

const done = { applied: 0, unmapped: 0, ignored: 0, movements: 0 };

describe("CuinerSalesSchedulerService", () => {
  const setup = (apply: jest.Mock) => {
    const prisma = {
      cuinerConfig: {
        findMany: jest.fn(async () => [{ tenantId: "a" }, { tenantId: "b" }]),
      },
    };
    const stock = { apply, requeueUnmapped: jest.fn() };
    return {
      prisma,
      stock,
      service: new CuinerSalesSchedulerService(prisma as any, stock as any),
    };
  };

  it("aplica por tandas hasta que no queda nada, solo donde está activado", async () => {
    const apply = jest
      .fn()
      .mockResolvedValueOnce({ ...done, applied: 5000 })
      .mockResolvedValue(done);
    const { prisma, stock, service } = setup(apply);
    await service.applyPendingSales();
    expect(prisma.cuinerConfig.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { autoApplySales: true } }),
    );
    expect(apply.mock.calls.map(([t]) => t)).toEqual(["a", "a", "b"]);
    expect(stock.requeueUnmapped).toHaveBeenCalledTimes(2);
  });

  it("un local con un inventario abierto no para a los demás", async () => {
    const apply = jest.fn(async (t: string) => {
      if (t === "a") {
        throw new Error("a medio contar");
      }
      return done;
    });
    const { service } = setup(apply);
    await expect(service.applyPendingSales()).resolves.toBeUndefined();
    expect(apply).toHaveBeenCalledWith("b");
  });
});
