-- Cuándo se marcó «Mercancía recibida»: desde ahí la cantidad está en stock.
-- Los albaranes ya recibidos se quedan sin fecha: entran al confirmarse.
ALTER TABLE "albaranes" ADD COLUMN "receivedAt" TIMESTAMP(3);
-- Precios, ofertas y lotes ya aplicados al confirmar.
ALTER TABLE "albaranes" ADD COLUMN "costsAppliedAt" TIMESTAMP(3);
-- Lo que esta línea tiene metido en stock, para mover solo la diferencia.
ALTER TABLE "albaran_lines" ADD COLUMN "stockedProductId" TEXT;
ALTER TABLE "albaran_lines" ADD COLUMN "stockedWarehouseId" TEXT;
ALTER TABLE "albaran_lines" ADD COLUMN "stockedQuantity" DOUBLE PRECISION;
-- Llegada de la mercancía: un inventario abierto suma lo que llegó tras contar.
ALTER TABLE "stock_movements" ADD COLUMN "arrivedAt" TIMESTAMP(3);
