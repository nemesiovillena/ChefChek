-- Lo que sale de un plato cuando va dentro de un menú (una ensaladilla cada 4 personas).
CREATE TABLE "cuiner_menu_dish_shares" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "menuTipo" TEXT NOT NULL,
    "menuProducto" TEXT NOT NULL,
    "producto" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "people" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cuiner_menu_dish_shares_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cuiner_menu_dish_shares_tenantId_menuTipo_menuProducto_prod_key" ON "cuiner_menu_dish_shares"("tenantId", "menuTipo", "menuProducto", "producto");
