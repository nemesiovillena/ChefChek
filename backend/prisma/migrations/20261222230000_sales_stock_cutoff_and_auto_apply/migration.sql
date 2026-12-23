-- Hora a la que se contó cada artículo: las ventas anteriores ya no se restan.
ALTER TABLE "inventory_items" ADD COLUMN "countedAt" TIMESTAMP(3);
-- Se contó el almacén entero: lo que no tiene línea estaba a 0.
ALTER TABLE "inventories" ADD COLUMN "fullCount" BOOLEAN NOT NULL DEFAULT false;
-- Descontar las ventas del stock sin pulsar «Aplicar ventas», y la última vez.
ALTER TABLE "cuiner_configs" ADD COLUMN "autoApplySales" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "cuiner_configs" ADD COLUMN "salesAppliedAt" TIMESTAMP(3);
