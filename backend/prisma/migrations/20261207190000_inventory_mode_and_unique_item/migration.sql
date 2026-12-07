-- Inventario con dos modos: ADJUST (el stock del almacén pasa a ser lo
-- contado) y DISTRIBUTE (lo contado se traspasa desde el almacén
-- predeterminado). Una línea por artículo en cada inventario.

ALTER TABLE "inventories" ADD COLUMN "mode" TEXT NOT NULL DEFAULT 'ADJUST';

CREATE UNIQUE INDEX "inventory_items_inventoryId_productId_key"
  ON "inventory_items"("inventoryId", "productId");
