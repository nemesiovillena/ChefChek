import { Injectable } from "@nestjs/common";
import { PDF_FONT, createPdfDocument } from "../../../common/pdf/pdf-document";
import { PrismaService } from "../../../common/services/prisma.service";
import { PurchaseOrderService } from "./purchase-order.service";
import { PurchaseOrderConfigService } from "./purchase-order-config.service";
import { toBulletLines } from "../utils/bullet-list.util";

const euro = new Intl.NumberFormat("es-ES", {
  style: "currency",
  currency: "EUR",
});

/** PDF A4 del pedido de compra (patrón pdfkit de technical-sheets). */
@Injectable()
export class PurchaseOrderPdfService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly purchaseOrderService: PurchaseOrderService,
    private readonly purchaseOrderConfigService: PurchaseOrderConfigService,
  ) {}

  async generate(tenantId: string, orderId: string): Promise<Buffer> {
    const order = await this.purchaseOrderService.findOne(tenantId, orderId);
    const tenant = await this.prisma.tenant.findFirst({
      where: { id: tenantId },
      select: { name: true },
    });
    const supplier = await this.prisma.supplier.findFirst({
      where: { id: order.supplierId, tenantId },
      select: {
        name: true,
        contactPerson: true,
        email: true,
        phone: true,
        address: true,
      },
    });

    const doc = createPdfDocument({
      size: [595.28, 841.89], // A4
      margins: { top: 50, bottom: 50, left: 50, right: 50 },
    });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    const done = new Promise<Buffer>((resolve) =>
      doc.on("end", () => resolve(Buffer.concat(chunks))),
    );

    // ── Cabecera ──
    doc.fontSize(18).font(PDF_FONT.bold).text(`Pedido ${order.orderNumber}`);
    doc
      .fontSize(10)
      .font(PDF_FONT.regular)
      .fillColor("#555555")
      .text(
        `${tenant?.name ?? ""} · ${new Date(order.createdAt).toLocaleDateString("es-ES")}` +
          (order.location?.name ? ` · Local: ${order.location.name}` : ""),
      );
    doc.moveDown();

    doc.fillColor("#000000").fontSize(12).font(PDF_FONT.bold).text("Proveedor");
    doc.fontSize(10).font(PDF_FONT.regular);
    doc.text(supplier?.name ?? "");
    if (supplier?.contactPerson) {
      doc.text(`Att.: ${supplier.contactPerson}`);
    }
    if (supplier?.address) {
      doc.text(supplier.address);
    }
    if (supplier?.phone) {
      doc.text(`Tel.: ${supplier.phone}`);
    }
    if (supplier?.email) {
      doc.text(supplier.email);
    }
    doc.moveDown();

    // ── Tabla de líneas ──
    const left = 50;
    const cols = { name: left, qty: 330, unit: 385, price: 460, total: 545 };
    const drawRow = (
      y: number,
      cells: {
        name: string;
        qty: string;
        unit: string;
        price: string;
        total: string;
      },
      bold = false,
    ) => {
      doc.font(bold ? PDF_FONT.bold : PDF_FONT.regular).fontSize(9);
      doc.text(cells.name, cols.name, y, { width: 270 });
      doc.text(cells.qty, cols.qty - 40, y, { width: 60, align: "right" });
      doc.text(cells.unit, cols.unit, y, { width: 60 });
      doc.text(cells.price, cols.price - 45, y, { width: 60, align: "right" });
      doc.text(cells.total, cols.total - 60, y, { width: 60, align: "right" });
    };

    let y = doc.y + 5;
    drawRow(
      y,
      {
        name: "Artículo",
        qty: "Cantidad",
        unit: "Unidad",
        price: "Precio",
        total: "Importe",
      },
      true,
    );
    y += 16;
    doc
      .moveTo(left, y - 4)
      .lineTo(545, y - 4)
      .strokeColor("#999999")
      .stroke();

    for (const line of order.lines ?? []) {
      if (y > 770) {
        doc.addPage();
        y = 50;
      }
      drawRow(y, {
        name: line.product?.name ?? line.productId,
        qty: String(line.quantity),
        unit: line.unit ?? "",
        price:
          line.expectedPrice !== null ? euro.format(line.expectedPrice) : "—",
        total:
          line.expectedPrice !== null
            ? euro.format(line.quantity * line.expectedPrice)
            : "—",
      });
      y += 16;
    }

    doc.moveTo(left, y).lineTo(545, y).strokeColor("#999999").stroke();
    y += 8;
    drawRow(
      y,
      {
        name: "",
        qty: "",
        unit: "",
        price: "Total est.",
        total: euro.format(order.expectedTotal),
      },
      true,
    );
    y += 20;

    // Artículos nuevos: aún no están en la tabla de líneas (no comprados
    // antes a este proveedor); mismo bullet que la tabla, pegados a ella.
    const additionalItemLines = order.additionalItems
      ? toBulletLines(order.additionalItems)
      : [];
    if (additionalItemLines.length) {
      doc.font(PDF_FONT.regular).fontSize(9).fillColor("#000000");
      for (const line of additionalItemLines) {
        if (y > 770) {
          doc.addPage();
          y = 50;
        }
        doc.text(line, left, y, { width: 495 });
        y += 14;
      }
    }

    // Notas propias del pedido primero, como párrafo aparte; instrucción fija
    // de Ajustes al final (se lee en vivo: cambiarla en Ajustes actualiza
    // también pedidos ya generados, en vez de quedar congelada en cada uno).
    const supplierNote =
      await this.purchaseOrderConfigService.getSupplierNote(tenantId);
    const notesText = [order.notes?.trim() || null, supplierNote.trim() || null]
      .filter(Boolean)
      .join("\n\n");
    if (notesText) {
      doc.moveDown(2);
      doc.font(PDF_FONT.italic).fontSize(9).fillColor("#555555");
      doc.text(notesText, left, y + 30, { width: 495 });
    }

    doc.end();
    return done;
  }
}
