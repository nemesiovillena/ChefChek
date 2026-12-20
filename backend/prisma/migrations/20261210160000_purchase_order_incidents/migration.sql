-- CreateTable
CREATE TABLE "purchase_order_incidents" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "productId" TEXT,
    "kind" TEXT NOT NULL,
    "resolution" TEXT,
    "note" TEXT,
    "photoUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'ABIERTA',
    "createdBy" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedBy" TEXT,
    "resolutionNote" TEXT,
    "reminderSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_order_incidents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "purchase_order_incidents_orderId_idx" ON "purchase_order_incidents"("orderId");

-- CreateIndex
CREATE INDEX "purchase_order_incidents_tenantId_status_idx" ON "purchase_order_incidents"("tenantId", "status");

-- AddForeignKey
ALTER TABLE "purchase_order_incidents" ADD CONSTRAINT "purchase_order_incidents_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_incidents" ADD CONSTRAINT "purchase_order_incidents_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

