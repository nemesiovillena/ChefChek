import { CostingConfigService } from "./costing-config.service";

describe("CostingConfigService price change alert", () => {
  const configuration = {
    findMany: jest.fn(),
    findUnique: jest.fn(),
    upsert: jest.fn(),
  };
  const service = new CostingConfigService({ configuration } as any);

  beforeEach(() => {
    jest.clearAllMocks();
    configuration.findMany.mockResolvedValue([]);
  });

  it("warns above 10 % until the restaurant chooses another value", async () => {
    configuration.findUnique.mockResolvedValue(null);
    expect(await service.getPriceChangeAlertPercentage("t1")).toBe(10);
    expect((await service.getConfig("t1")).priceChangeAlertPercentage).toBe(10);
  });

  it("uses the saved value", async () => {
    configuration.findUnique.mockResolvedValue({ value: "2.5" });
    expect(await service.getPriceChangeAlertPercentage("t1")).toBe(2.5);
  });

  it("saves only the percentage, for that restaurant", async () => {
    await service.updateConfig("t1", { priceChangeAlertPercentage: 5 }, "u1");
    expect(configuration.upsert).toHaveBeenCalledTimes(1);
    expect(configuration.upsert.mock.calls[0][0]).toMatchObject({
      where: {
        tenantId_key: { tenantId: "t1", key: "PRICE_CHANGE_ALERT_PERCENTAGE" },
      },
      create: { value: "5" },
      update: { value: "5" },
    });
  });
});
