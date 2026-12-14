-- Recuento con valor: cada línea guarda estado (sucio/limpio), precio y valor;
-- el inventario, su valor total. Las líneas existentes quedan como sucio.
ALTER TABLE "inventories" ADD COLUMN "totalValue" DOUBLE PRECISION;

ALTER TABLE "inventory_items" ADD COLUMN "state" TEXT NOT NULL DEFAULT 'RAW';
ALTER TABLE "inventory_items" ADD COLUMN "unitCost" DOUBLE PRECISION;
ALTER TABLE "inventory_items" ADD COLUMN "value" DOUBLE PRECISION;

-- Un artículo puede contarse sucio y limpio en el mismo inventario.
DROP INDEX "inventory_items_inventoryId_productId_key";
CREATE UNIQUE INDEX "inventory_items_inventoryId_productId_state_key" ON "inventory_items"("inventoryId", "productId", "state");
