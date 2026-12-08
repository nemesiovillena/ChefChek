-- Cantidad y unidad del documento antes de convertir a la unidad de referencia
ALTER TABLE "stock_movements" ADD COLUMN "originalQuantity" DOUBLE PRECISION;
ALTER TABLE "stock_movements" ADD COLUMN "originalUnit" TEXT;
ALTER TABLE "stock_movements" ADD COLUMN "unitUncertain" BOOLEAN NOT NULL DEFAULT false;
