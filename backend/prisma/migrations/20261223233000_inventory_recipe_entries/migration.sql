-- Platos elaborados contados en un inventario, por raciones y con su coste.
CREATE TABLE "inventory_recipe_entries" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "inventoryId" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "recipeName" TEXT NOT NULL,
    "portions" DOUBLE PRECISION,
    "kilos" DOUBLE PRECISION,
    "quantity" DOUBLE PRECISION NOT NULL,
    "unitCost" DOUBLE PRECISION,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "inventory_recipe_entries_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "inventory_recipe_entries_inventoryId_recipeId_idx" ON "inventory_recipe_entries"("inventoryId", "recipeId");
CREATE INDEX "inventory_recipe_entries_tenantId_recipeId_idx" ON "inventory_recipe_entries"("tenantId", "recipeId");
ALTER TABLE "inventory_recipe_entries" ADD CONSTRAINT "inventory_recipe_entries_inventoryId_fkey" FOREIGN KEY ("inventoryId") REFERENCES "inventories"("id") ON DELETE CASCADE ON UPDATE CASCADE;
