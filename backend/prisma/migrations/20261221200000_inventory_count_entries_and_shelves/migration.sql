-- Recuento por personas: cada recuento es una entrada con su usuario y el
-- total del artículo es la suma de las entradas.
CREATE TABLE "inventory_count_entries" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "inventoryId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'RAW',
    "boxes" DOUBLE PRECISION,
    "loose" DOUBLE PRECISION,
    "quantity" DOUBLE PRECISION NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_count_entries_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "inventory_count_entries_inventoryId_productId_state_idx" ON "inventory_count_entries"("inventoryId", "productId", "state");

ALTER TABLE "inventory_count_entries" ADD CONSTRAINT "inventory_count_entries_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "inventories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Balda de cada artículo en cada almacén.
CREATE TABLE "product_shelves" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "shelf" INTEGER NOT NULL,

    CONSTRAINT "product_shelves_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "product_shelves_productId_warehouseId_key" ON "product_shelves"("productId", "warehouseId");
CREATE INDEX "product_shelves_tenantId_warehouseId_idx" ON "product_shelves"("tenantId", "warehouseId");

ALTER TABLE "product_shelves" ADD CONSTRAINT "product_shelves_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "product_shelves" ADD CONSTRAINT "product_shelves_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Inventarios abiertos al desplegar: lo ya contado pasa a una entrada a
-- nombre de quien abrió el inventario. No se pierde ningún recuento.
INSERT INTO "inventory_count_entries" ("id", "tenantId", "inventoryId", "productId", "state", "quantity", "userId", "createdAt")
SELECT gen_random_uuid()::text, i."tenantId", it."inventoryId", it."productId", it."state", it."actualQuantity", i."createdBy", it."createdAt"
FROM "inventory_items" it
JOIN "inventories" i ON i."id" = it."inventoryId"
WHERE i."status" = 'PENDING';
