import { Injectable, BadRequestException, Logger } from "@nestjs/common";
import { PrismaService } from "../../../common/services/prisma.service";
import { AlbaranNumberService } from "./albaran-number.service";
import { NotificationsService } from "../../core/notifications.service";
import { ProductSupplierOffersService } from "../../products/product-supplier-offers.service";
import { CostingConfigService } from "../../costing-config/costing-config.service";
import { LotService } from "./lot.service";
import { withSupplierFormat } from "./supplier-stock-format";
import { ManualAlbaranDto } from "../dto/manual-albaran.dto";
import { normalizeProductNameCase } from "../../../common/utils/product-name-case.util";
import { resolveDefaultWarehouseId } from "../../almacenes/default-warehouse";
import { StorageWarehouseService } from "../../almacenes/storage-warehouse.service";
import {
  STOCK_UNIT_PRODUCT_FIELDS,
  toStockEntry,
} from "../../../common/utils/stock-units.util";
import { STOCK_RAW } from "../../../common/utils/stock-state.util";
import {
  detectChargeChange,
  previousChargeAmounts,
} from "./service-charge-price";

/**
 * Alta manual de albarán: crea/actualiza productos, genera un Albarán en
 * estado REVISADO y registra la entrada de stock.
 *
 * Reubicado desde el módulo `ingesta` (eliminado). Conserva la lógica original
 * de productos + albarán + stock; sólo se ha retirado el registro `Document`
 * del pipeline paralelo (ya no se consume en ningún sitio).
 *
 * El `reason` del movimiento de stock incluye el id del albarán: es la clave
 * de idempotencia que usa AlbaranStockService al confirmar, para no duplicar
 * existencias si este albarán manual se confirma después.
 */
@Injectable()
export class ManualAlbaranService {
  private readonly logger = new Logger(ManualAlbaranService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly albaranNumberService: AlbaranNumberService,
    private readonly notificationsService: NotificationsService,
    private readonly productSupplierOffersService: ProductSupplierOffersService,
    private readonly lotService: LotService,
    private readonly costingConfigService: CostingConfigService,
    private readonly storageWarehouses: StorageWarehouseService,
  ) {}

  async process(
    dto: ManualAlbaranDto,
    requestTenantId?: string,
    userId?: string,
  ) {
    const tenantId = dto.tenantId || requestTenantId || "";
    if (!tenantId) {
      throw new BadRequestException("tenantId is required");
    }
    if (!userId) {
      throw new BadRequestException("userId is required");
    }

    const dateStr = dto.date || new Date().toISOString();

    // Find or create supplier
    let supplierId: string | null = dto.supplierId || null;
    const supplierName = dto.supplierName || "IMPORTADO";
    if (!supplierId && supplierName && supplierName !== "IMPORTADO") {
      const supplier = await this.findOrCreateSupplier(supplierName, tenantId);
      supplierId = supplier?.id || null;
    }

    // 1ª pasada: crear/actualizar productos. El stock se mueve después de
    // crear el albarán, para que los movimientos lo referencien y el
    // confirmado posterior (AlbaranStockService, idempotente por albaranId
    // en `reason`) no duplique existencias.
    const results = { created: 0, updated: 0, movements: 0 };
    const processedLines: {
      line: ManualAlbaranDto["lines"][number];
      productId: string | null;
    }[] = [];

    const alertPercentage =
      await this.costingConfigService.getPriceChangeAlertPercentage(tenantId);

    for (const line of dto.lines) {
      let productId = line.productId || null;

      // El selector del formulario manual solo ofrece 'kg'/'L'/'und' (ver
      // manual-albaran-form.tsx), que no son símbolos reales del catálogo del
      // tenant (kilo/litro/unidad) — se mapean para que el producto creado
      // coincida con el selector de "Unidad de referencia" al editarlo.
      const normalizedUnit =
        line.unit === "kg"
          ? "kilo"
          : line.unit === "L" || line.unit === "l"
            ? "litro"
            : "unidad";

      if (productId) {
        // Update existing product price
        const existing = await this.prisma.product.findFirst({
          where: { id: productId, tenantId },
        });
        if (existing && line.price > 0) {
          const priceChangePercentage =
            existing.purchasePrice > 0
              ? Math.abs(
                  ((line.price - existing.purchasePrice) /
                    existing.purchasePrice) *
                    100,
                )
              : 0;

          if (supplierId) {
            // Alta manual de albarán = compra confirmada igual que la vía
            // OCR: el proveedor pasa a ser el preferente (regla de negocio),
            // pisando cualquier estrella manual anterior.
            const offer = await this.productSupplierOffersService.upsertOffer(
              existing.id,
              supplierId,
              tenantId,
              { purchasePrice: line.price, netPrice: line.price },
              undefined,
              undefined,
              true,
            );
            if (!existing.tracksInventory) {
              const change = detectChargeChange(
                line.price,
                await previousChargeAmounts(this.prisma, {
                  tenantId,
                  productId: existing.id,
                  supplierId,
                }),
                alertPercentage,
              );
              if (change) {
                await this.notificationsService.notifyPriceChange(
                  tenantId,
                  existing.name,
                  change.previousAmount,
                  line.price,
                  change.percentageChange,
                  existing.id,
                  dto.supplierName,
                );
              }
            } else if (
              offer.isPreferred &&
              priceChangePercentage > alertPercentage
            ) {
              await this.notifyPriceChange(
                tenantId,
                existing,
                line.price,
                priceChangePercentage,
              );
            }
          } else {
            // Fallback legacy: sin proveedor conocido no se puede crear oferta.
            await this.prisma.product.update({
              where: { id: existing.id },
              data: { purchasePrice: line.price, netPrice: line.price },
            });

            if (priceChangePercentage > alertPercentage) {
              await this.notifyPriceChange(
                tenantId,
                existing,
                line.price,
                priceChangePercentage,
              );
            }
          }
          results.updated++;
        }
        if (existing && line.lot) {
          await this.prisma.product.update({
            where: { id: existing.id },
            data: { lot: line.lot },
          });
        }
      } else {
        // Check if product with same name already exists
        const existingByName = await this.prisma.product.findFirst({
          // Sin distinguir mayúsculas: los artículos ya no se guardan en
          // MAYÚSCULAS y la línea puede venir así.
          where: {
            tenantId,
            name: { equals: line.name.trim(), mode: "insensitive" },
          },
        });

        if (existingByName) {
          productId = existingByName.id;
          if (line.price > 0) {
            if (supplierId) {
              await this.productSupplierOffersService.upsertOffer(
                existingByName.id,
                supplierId,
                tenantId,
                { purchasePrice: line.price, netPrice: line.price },
                undefined,
                undefined,
                true,
              );
            } else {
              await this.prisma.product.update({
                where: { id: existingByName.id },
                data: { purchasePrice: line.price, netPrice: line.price },
              });
            }
          }
          if (line.lot) {
            await this.prisma.product.update({
              where: { id: existingByName.id },
              data: { lot: line.lot },
            });
          }
          results.updated++;
        } else {
          // Create new product. El categoryId del selector tiene prioridad;
          // el nombre libre queda como fallback (flujos antiguos).
          const category = line.categoryId
            ? await this.prisma.category.findFirst({
                where: { id: line.categoryId, tenantId },
              })
            : line.category
              ? await this.findOrCreateCategory(line.category, tenantId)
              : null;

          const product = await this.prisma.product.create({
            data: {
              tenantId,
              name: normalizeProductNameCase(line.name),
              description: "",
              purchaseFormat: line.unit || "ud",
              referenceUnit: normalizedUnit,
              unitsPerFormat: 1,
              referenceUnitSize: 1,
              unitSize: 1,
              purchasePrice: line.price,
              netPrice: line.price,
              categoryId: category?.id || null,
              supplierId: supplierId,
              wastePercentage: 0,
              yieldFactor: 1.0,
              allergens: [],
              lot: line.lot || null,
            },
          });
          productId = product.id;
          // Crear la oferta preferente inicial (espejo de la rama
          // existingByName más arriba). Sin esto, el producto nace con
          // supplierId plano pero sin ProductSupplierOffer y aparece "sin
          // proveedor" al editarlo en el modal, pese a tenerlo en el listado.
          if (supplierId && line.price > 0) {
            await this.productSupplierOffersService.upsertOffer(
              product.id,
              supplierId,
              tenantId,
              { purchasePrice: line.price, netPrice: line.price },
              undefined,
              undefined,
              true,
            );
          }
          results.created++;
        }
      }

      processedLines.push({ line, productId });
    }

    // 2ª pasada: crear la cabecera del albarán, para que aparezca en el
    // listado y sea consultable/editable como los de OCR. REVISADO (no
    // CONFIRMADO) para permitir edición posterior. Las líneas se crean en
    // la 3ª pasada, una a una.
    const internalNumber =
      await this.albaranNumberService.generateInternalNumber(tenantId);
    // Cada artículo va a donde se guarda; el resto, al almacén predeterminado.
    const defaultWarehouseId = await resolveDefaultWarehouseId(
      this.prisma,
      tenantId,
    );
    const storage = await this.storageWarehouses.resolveForProducts(
      tenantId,
      processedLines.flatMap(({ productId }) => (productId ? [productId] : [])),
    );
    const baseTotal = processedLines.reduce(
      (sum, { line }) => sum + line.quantity * line.price,
      0,
    );
    const albaran = await this.prisma.albaran.create({
      data: {
        tenantId,
        internalNumber,
        supplierId,
        albaranNumber: dto.reference || `MANUAL-${Date.now()}`,
        date: new Date(dateStr),
        grossAmount: baseTotal,
        base: baseTotal,
        vatTotal: 0,
        total: baseTotal,
        status: "REVISADO",
        notes: "Entrada manual de mercancía",
        warehouseId: defaultWarehouseId,
      },
    });

    // 3ª pasada: crea cada línea individualmente (id real disponible al
    // instante, sin depender del orden en que Prisma devolvería un
    // `include` tras un `create` anidado en lote — no garantizado) y, si
    // aplica, movimientos de stock/lote. `reason` incluye el id del
    // albarán: es lo que usa AlbaranStockService como clave de idempotencia.
    for (const { line, productId } of processedLines) {
      const warehouseId =
        (productId && storage.get(productId)?.warehouseId) ||
        defaultWarehouseId;
      const createdLine = await this.prisma.albaranLine.create({
        data: {
          albaranId: albaran.id,
          description: line.name,
          quantity: line.quantity,
          unit: line.unit,
          unitPrice: line.price,
          vatPercent: 0,
          lineAmount: line.quantity * line.price,
          matchedProductId: productId,
          matchStatus: "MATCH_ALTO",
          lineStatus: "CONFIRMADO",
          confidence: 1.0,
          lot: line.lot || null,
          warehouseId: warehouseId === defaultWarehouseId ? null : warehouseId,
        },
      });

      if (!productId || line.quantity <= 0) {
        continue;
      }

      const lot = line.lot
        ? await this.lotService.createLotFromReception(this.prisma, {
            tenantId,
            productId,
            albaranLineId: createdLine.id,
            lotNumber: line.lot,
            quantity: line.quantity,
            warehouseId,
            supplierId,
          })
        : null;

      // Stock en la unidad de referencia del artículo («2 cajas» de 24 → 48 ud).
      const product = await this.prisma.product.findFirst({
        where: { id: productId, tenantId },
        select: { id: true, ...STOCK_UNIT_PRODUCT_FIELDS },
      });
      const entry = product
        ? toStockEntry(
            await withSupplierFormat(
              this.prisma,
              product,
              supplierId,
              tenantId,
            ),
            line.quantity,
            line.unit,
            line.price,
          )
        : {
            quantity: line.quantity,
            movement: { quantity: line.quantity, unit: line.unit },
          };

      await this.prisma.stockMovement.create({
        data: {
          productId,
          warehouseId,
          lotId: lot?.id,
          type: "ENTRANCE",
          arrivedAt: new Date(),
          ...entry.movement,
          reason: `Entrada albarán manual ${internalNumber} [${albaran.id}]`,
        },
      });

      // Update stock quantity
      const stock = await this.prisma.stock.findFirst({
        where: { productId, tenantId, warehouseId, state: STOCK_RAW },
      });
      if (stock) {
        await this.prisma.stock.update({
          where: { id: stock.id },
          data: { quantity: { increment: entry.quantity } },
        });
      } else {
        await this.prisma.stock.create({
          data: {
            tenantId,
            productId,
            warehouseId,
            quantity: entry.quantity,
            minimumStock: 0,
            reorderLevel: 0,
          },
        });
      }
      results.movements++;
    }

    this.logger.log(
      `Manual albarán ${internalNumber} (${albaran.id}): ${results.created} created, ${results.updated} updated, ${results.movements} stock movements`,
    );

    return {
      success: true,
      data: {
        albaranId: albaran.id,
        internalNumber,
        ...results,
      },
    };
  }

  private async notifyPriceChange(
    tenantId: string,
    product: any,
    newPrice: number,
    percentageChange: number,
  ) {
    await this.notificationsService.notifyPriceChange(
      tenantId,
      product.name,
      product.purchasePrice,
      newPrice,
      percentageChange,
      product.id,
    );
  }

  private async findOrCreateCategory(
    categoryName: string | undefined,
    tenantId: string,
  ) {
    if (!categoryName) {
      return null;
    }

    let category = await this.prisma.category.findFirst({
      where: { tenantId, name: categoryName },
    });

    if (!category) {
      category = await this.prisma.category.create({
        data: {
          tenantId,
          name: categoryName,
          slug: categoryName.toLowerCase().replace(/\s+/g, "-"),
          description: "Categoría creada automáticamente desde albarán manual",
        },
      });
    }

    return category;
  }

  private async findOrCreateSupplier(
    supplierName: string | undefined,
    tenantId: string,
  ) {
    if (!supplierName || supplierName === "IMPORTADO") {
      return null;
    }

    let supplier = await this.prisma.supplier.findFirst({
      where: { tenantId, name: supplierName },
    });

    if (!supplier) {
      supplier = await this.prisma.supplier.create({
        data: {
          tenantId,
          name: supplierName,
        },
      });
    }

    return supplier;
  }
}
