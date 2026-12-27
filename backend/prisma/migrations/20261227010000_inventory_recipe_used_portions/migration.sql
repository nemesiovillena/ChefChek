-- Raciones ya vendidas de lo que se contó hecho en un inventario.
ALTER TABLE "inventory_recipe_entries" ADD COLUMN "usedPortions" DOUBLE PRECISION NOT NULL DEFAULT 0;
