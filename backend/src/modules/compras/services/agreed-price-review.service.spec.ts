import { BadRequestException } from "@nestjs/common";
import { PrismaService } from "../../../common/services/prisma.service";
import {
  agreedPriceGroup,
  AgreedPriceReviewService,
} from "./agreed-price-review.service";

const offer = (id: string, over = {}) => ({
  id,
  agreedPrice: 2,
  agreedKeptAtPrice: null,
  purchasePrice: 13.2,
  unitSize: 6,
  product: { id: `p-${id}`, name: id, referenceUnit: "kilo" },
  supplier: { id: "s1", name: "Proveedor" },
  ...over,
});

function setup(offers: ReturnType<typeof offer>[]) {
  const prisma = {
    productSupplierOffer: {
      findMany: jest.fn(async () => offers),
      update: jest.fn(async () => ({})),
    },
    $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn(prisma)),
  };
  return {
    prisma,
    service: new AgreedPriceReviewService(prisma as unknown as PrismaService),
  };
}

describe("agreedPriceGroup", () => {
  it.each([
    [2, 1.8, null, "DOWN"],
    [2, 2.2, null, "UP"],
    [2, 3, null, "LARGE"],
    [2, 2.005, null, null],
    [0, 2, null, null],
    [2, 2.2, 2.2, null],
    [2, 2.35, 2.2, "UP"],
  ])("pactado %s, ahora %s, repasado a %s: %s", (agreed, now, kept, group) => {
    expect(agreedPriceGroup(agreed, now, kept)).toBe(group);
  });
});

describe("AgreedPriceReviewService", () => {
  it("lista por unidad de referencia, de más a menos diferencia", async () => {
    const { service } = setup([
      offer("sube"),
      offer("igual", { purchasePrice: 12 }),
      offer("grande", { purchasePrice: 30 }),
    ]);
    const rows = await service.list("t1");
    expect(rows.map((r) => [r.offerId, r.group, r.currentPrice])).toEqual([
      ["grande", "LARGE", 5],
      ["sube", "UP", 2.2],
    ]);
  });

  it("aplica cada decisión y devuelve lo anterior para deshacer", async () => {
    const { service, prisma } = setup([offer("a"), offer("b"), offer("c")]);
    const result = await service.review("t1", [
      { offerId: "a", action: "USE_CURRENT" },
      { offerId: "b", action: "KEEP" },
      { offerId: "c", action: "SET", agreedPrice: 2.1 },
    ]);
    const data = (
      prisma.productSupplierOffer.update.mock.calls as unknown as [
        { data: object },
      ][]
    ).map(([args]) => args.data);
    expect(data[0]).toMatchObject({
      agreedPrice: 2.2,
      agreedKeptAtPrice: null,
    });
    expect(data[1]).toEqual({ agreedKeptAtPrice: 2.2 });
    expect(data[2]).toMatchObject({ agreedPrice: 2.1, agreedKeptAtPrice: 2.2 });
    expect(result.previous[0]).toEqual({
      offerId: "a",
      agreedPrice: 2,
      agreedKeptAtPrice: null,
    });
  });

  it("si una oferta no es del restaurante no cambia ninguna", async () => {
    const { service, prisma } = setup([offer("a")]);
    await expect(
      service.review("t1", [
        { offerId: "a", action: "KEEP" },
        { offerId: "ajena", action: "KEEP" },
      ]),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.productSupplierOffer.update).not.toHaveBeenCalled();
  });
});
