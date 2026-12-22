-- Recuento con el peso ya limpio: si lo suelto se pesó limpio, y la última
-- elección de cada artículo para el próximo recuento.
ALTER TABLE "inventory_count_entries" ADD COLUMN "looseClean" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "products" ADD COLUMN "countedClean" BOOLEAN NOT NULL DEFAULT false;
