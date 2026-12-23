import { Module, forwardRef } from "@nestjs/common";
import { ComprasController } from "./compras.controller";
import { LocationsService } from "./services/locations.service";
import { PurchaseListService } from "./services/purchase-list.service";
import { PurchaseOrderService } from "./services/purchase-order.service";
import { PurchaseOrderNumberService } from "./services/purchase-order-number.service";
import { PurchaseOrderStatusService } from "./services/purchase-order-status.service";
import { PurchaseOrderPdfService } from "./services/purchase-order-pdf.service";
import { PurchaseOrderConfigService } from "./services/purchase-order-config.service";
import { OrderSendingService } from "./services/order-sending.service";
import { OrderReconciliationService } from "./services/order-reconciliation.service";
import { InvoiceService } from "./services/invoice.service";
import { PriceAgreementService } from "./services/price-agreement.service";
import { AgreedPriceReviewService } from "./services/agreed-price-review.service";
import { OfferResolutionService } from "./services/offer-resolution.service";
import { CheaperSupplierService } from "./services/cheaper-supplier.service";
import { DoubtfulOfferFormatAlertService } from "./services/doubtful-offer-format-alert.service";
import { CatalogImportService } from "./services/catalog-import.service";
import { CatalogComparisonService } from "./services/catalog-comparison.service";
import { PurchaseScheduleService } from "./services/purchase-schedule.service";
import { PurchaseAnalyticsService } from "./services/purchase-analytics.service";
import { StalePartialOrderAlertService } from "./services/stale-partial-order-alert.service";
import { PurchaseOrderIncidentService } from "./services/purchase-order-incident.service";
import { LineMatchingService } from "../albaranes/services/line-matching.service";
import { PrismaModule } from "../../common/services/prisma.module";
import { AuthModule } from "../auth/auth.module";
import { UsersModule } from "../users/users.module";
import { MailModule } from "../mail/mail.module";
import { ProductsModule } from "../products/products.module";
import { OcrModule } from "../ocr/ocr.module";

/**
 * Módulo Compras: pedidos a proveedores, listas de compra, envío multicanal,
 * precios pactados, catálogos IA, programación y analítica (ver
 * docs/pdr-modulo-compras.md). Sprint 0: locales. Sprint 1: listas + pedidos.
 *
 * AuthModule es imprescindible: sin él, AuthGuard rompe el arranque.
 */
@Module({
  imports: [
    PrismaModule,
    MailModule,
    ProductsModule,
    OcrModule,
    forwardRef(() => AuthModule),
    forwardRef(() => UsersModule),
  ],
  controllers: [ComprasController],
  providers: [
    LocationsService,
    PurchaseListService,
    PurchaseOrderService,
    PurchaseOrderNumberService,
    PurchaseOrderStatusService,
    PurchaseOrderPdfService,
    PurchaseOrderConfigService,
    OrderSendingService,
    OrderReconciliationService,
    InvoiceService,
    PriceAgreementService,
    AgreedPriceReviewService,
    OfferResolutionService,
    CheaperSupplierService,
    DoubtfulOfferFormatAlertService,
    // Reutilizada de AlbaranesModule (mismo algoritmo de matching, sin
    // importar el módulo entero: AlbaranesModule ya importa ComprasModule y
    // eso crearía un ciclo).
    LineMatchingService,
    CatalogImportService,
    CatalogComparisonService,
    PurchaseScheduleService,
    PurchaseAnalyticsService,
    StalePartialOrderAlertService,
    PurchaseOrderIncidentService,
  ],
  exports: [
    LocationsService,
    PurchaseListService,
    PurchaseOrderService,
    OrderReconciliationService,
    PriceAgreementService,
    OfferResolutionService,
    // Usada por AiAssistantModule (tools de consulta del asistente Chefchek).
    PurchaseAnalyticsService,
  ],
})
export class ComprasModule {}
