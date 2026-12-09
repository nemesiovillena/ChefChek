-- Stock sucio (RAW, como se compra) y limpio (CLEAN, sin la merma).
-- Todo lo existente queda como sucio; no cambia ninguna cantidad.
ALTER TABLE "products" ADD COLUMN "storedClean" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "stocks" ADD COLUMN "state" TEXT NOT NULL DEFAULT 'RAW';
ALTER TABLE "stock_movements" ADD COLUMN "state" TEXT NOT NULL DEFAULT 'RAW';

-- Una fila por artículo, almacén y estado.
CREATE UNIQUE INDEX "stocks_productId_warehouseId_state_key" ON "stocks"("productId", "warehouseId", "state");
DROP INDEX "stocks_productId_warehouseId_key";
