import { NotFoundException } from "@nestjs/common";
import {
  ProductBarcodeService,
  barcodeVariants,
} from "./product-barcode.service";

describe("barcodeVariants", () => {
  it("un EAN-13 con 0 delante también se busca como UPC-A de 12", () => {
    expect(barcodeVariants("0012345678905")).toEqual([
      "0012345678905",
      "012345678905",
    ]);
  });

  it("un UPC-A de 12 también se busca con el 0 delante", () => {
    expect(barcodeVariants(" 012345678905 ")).toEqual([
      "012345678905",
      "0012345678905",
    ]);
  });

  it("un EAN-13 normal se busca tal cual", () => {
    expect(barcodeVariants("8410000000000")).toEqual(["8410000000000"]);
  });
});

describe("ProductBarcodeService", () => {
  it("busca solo en los artículos del restaurante y sin borrar", async () => {
    const prisma: any = { product: { findMany: jest.fn(async () => []) } };
    await new ProductBarcodeService(prisma).findByBarcode(
      "t1",
      "8410000000000",
    );
    expect(prisma.product.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId: "t1",
          deletedAt: null,
          barcode: { in: ["8410000000000"] },
        },
      }),
    );
  });

  it("no guarda el código en un artículo de otro restaurante", async () => {
    const prisma: any = {
      product: { findFirst: jest.fn(async () => null), update: jest.fn() },
    };
    await expect(
      new ProductBarcodeService(prisma).setBarcode(
        "t1",
        "p-otro",
        "8410000000000",
      ),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.product.update).not.toHaveBeenCalled();
  });

  it("guarda el código sin espacios", async () => {
    const prisma: any = {
      product: {
        findFirst: jest.fn(async () => ({ id: "p1" })),
        update: jest.fn(async (a: any) => a.data),
      },
    };
    await new ProductBarcodeService(prisma).setBarcode(
      "t1",
      "p1",
      " 8410000000000 ",
    );
    expect(prisma.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "p1" },
        data: { barcode: "8410000000000" },
      }),
    );
  });
});
