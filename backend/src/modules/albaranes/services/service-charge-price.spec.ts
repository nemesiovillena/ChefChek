import {
  detectChargeChange,
  previousChargeAmounts,
} from "./service-charge-price";

describe("detectChargeChange", () => {
  it("stays quiet for a supplier charging for the first time", () => {
    expect(detectChargeChange(2.63, [], 10)).toBeNull();
  });

  it("stays quiet when the supplier charges the usual amount", () => {
    expect(detectChargeChange(1.5, [1.5, 1.5], 10)).toBeNull();
  });

  it("accepts any of the amounts the supplier already charges per container", () => {
    expect(detectChargeChange(0.066, [0.02, 0.0667, 0.025], 10)).toBeNull();
    expect(detectChargeChange(0.0233, [0.02], 10)).toBeNull();
  });

  it("reports a rise and a drop against the latest amount", () => {
    expect(detectChargeChange(1.8, [1.5, 1.4], 10)).toEqual({
      previousAmount: 1.5,
      percentageChange: expect.closeTo(20, 5),
    });
    expect(detectChargeChange(1, [2], 10)?.percentageChange).toBeCloseTo(50);
  });
});

describe("configured percentage", () => {
  it("warns sooner with a lower percentage", () => {
    expect(detectChargeChange(1.6, [1.5], 10)).toBeNull();
    expect(detectChargeChange(1.6, [1.5], 3)?.previousAmount).toBe(1.5);
  });
});

describe("previousChargeAmounts", () => {
  it("reads only confirmed charges of the same supplier, net of discount", async () => {
    const findMany = jest.fn().mockResolvedValue([
      {
        quantity: 1,
        unitPrice: 2,
        totalPrice: 1.5,
        albaran: { applyDiscountToCost: true },
      },
      {
        quantity: 1,
        unitPrice: 1.5,
        totalPrice: null,
        albaran: { applyDiscountToCost: false },
      },
    ]);

    const amounts = await previousChargeAmounts(
      { albaranLine: { findMany } },
      { tenantId: "t1", productId: "p1", supplierId: "s1", albaranId: "a1" },
    );

    expect(amounts).toEqual([1.5, 1.5]);
    expect(findMany.mock.calls[0][0].where).toMatchObject({
      matchedProductId: "p1",
      albaran: {
        tenantId: "t1",
        supplierId: "s1",
        id: { not: "a1" },
        deletedAt: null,
      },
    });
  });
});
