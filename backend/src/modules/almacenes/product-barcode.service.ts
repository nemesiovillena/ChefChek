import { Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";

/** Lo que necesita el recuento de un artículo encontrado por su código. */
const SCANNED_PRODUCT_FIELDS = {
  id: true,
  name: true,
  barcode: true,
  referenceUnit: true,
  purchaseFormat: true,
  unitSize: true,
  storedClean: true,
  wastePercentage: true,
} as const;

/**
 * Variantes del mismo código: un lector puede devolver un UPC-A de 12
 * dígitos como EAN-13 con un 0 delante, y al revés.
 */
export function barcodeVariants(code: string): string[] {
  const c = code.trim();
  if (/^0\d{12}$/.test(c)) {
    return [c, c.slice(1)];
  }
  if (/^\d{12}$/.test(c)) {
    return [c, `0${c}`];
  }
  return [c];
}

/**
 * Código de barras del envase para encontrar un artículo al contar. Va en
 * Almacenes para que lo use quien hace inventario aunque no tenga acceso a
 * Artículos.
 */
@Injectable()
export class ProductBarcodeService {
  constructor(private readonly prisma: PrismaService) {}

  /** Artículos con ese código (puede haber más de uno). */
  async findByBarcode(tenantId: string, code: string) {
    return this.prisma.product.findMany({
      where: {
        tenantId,
        deletedAt: null,
        barcode: { in: barcodeVariants(code) },
      },
      select: SCANNED_PRODUCT_FIELDS,
      orderBy: { name: "asc" },
    });
  }

  /** Guarda el código del envase en el artículo (sustituye al que tuviera). */
  async setBarcode(tenantId: string, productId: string, code: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId, deletedAt: null },
      select: { id: true },
    });
    if (!product) {
      throw new NotFoundException("Artículo no encontrado");
    }
    return this.prisma.product.update({
      where: { id: product.id },
      data: { barcode: code.trim() },
      select: SCANNED_PRODUCT_FIELDS,
    });
  }
}
