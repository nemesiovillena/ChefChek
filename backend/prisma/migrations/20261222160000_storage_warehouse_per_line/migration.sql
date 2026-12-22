-- Dónde se guarda: por categoría, por artículo (excepción) y por línea de albarán.
ALTER TABLE "albaran_lines" ADD COLUMN "warehouseId" TEXT;
ALTER TABLE "categories" ADD COLUMN "storageWarehouseId" TEXT;
ALTER TABLE "products" ADD COLUMN "storageWarehouseId" TEXT;

CREATE INDEX "albaran_lines_warehouseId_idx" ON "albaran_lines"("warehouseId");
CREATE INDEX "categories_storageWarehouseId_idx" ON "categories"("storageWarehouseId");
CREATE INDEX "products_storageWarehouseId_idx" ON "products"("storageWarehouseId");

ALTER TABLE "albaran_lines" ADD CONSTRAINT "albaran_lines_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "categories" ADD CONSTRAINT "categories_storageWarehouseId_fkey" FOREIGN KEY ("storageWarehouseId") REFERENCES "warehouses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "products" ADD CONSTRAINT "products_storageWarehouseId_fkey" FOREIGN KEY ("storageWarehouseId") REFERENCES "warehouses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
