-- Dónde se guarda el plato ya hecho de un contador, para el recuento de ese almacén.
ALTER TABLE "portion_counters" ADD COLUMN "storageWarehouseId" TEXT;

CREATE INDEX "portion_counters_storageWarehouseId_idx" ON "portion_counters"("storageWarehouseId");

ALTER TABLE "portion_counters" ADD CONSTRAINT "portion_counters_storageWarehouseId_fkey" FOREIGN KEY ("storageWarehouseId") REFERENCES "warehouses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
