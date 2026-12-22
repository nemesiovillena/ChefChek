-- Almacenes de los que las ventas descuentan primero (por ejemplo, las cavas de vino).
ALTER TABLE "warehouses" ADD COLUMN "sellFirst" BOOLEAN NOT NULL DEFAULT false;
