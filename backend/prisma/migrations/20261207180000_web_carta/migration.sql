-- CreateTable
CREATE TABLE "web_dish_categories" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "parentId" TEXT,
    "name" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "web_dish_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "web_dishes" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "photoUrl" TEXT,
    "visible" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "recipeId" TEXT,
    "manualAllergens" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "allergensReviewed" BOOLEAN NOT NULL DEFAULT false,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "web_dishes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "web_dish_prices" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "webDishId" TEXT NOT NULL,
    "label" TEXT,
    "posProductId" TEXT,
    "manualPrice" DECIMAL(10,2),
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "web_dish_prices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "web_dish_categories_tenantId_order_idx" ON "web_dish_categories"("tenantId", "order");

-- CreateIndex
CREATE INDEX "web_dishes_tenantId_categoryId_order_idx" ON "web_dishes"("tenantId", "categoryId", "order");

-- CreateIndex
CREATE INDEX "web_dish_prices_tenantId_posProductId_idx" ON "web_dish_prices"("tenantId", "posProductId");

-- CreateIndex
CREATE INDEX "web_dish_prices_webDishId_idx" ON "web_dish_prices"("webDishId");

-- AddForeignKey
ALTER TABLE "web_dish_categories" ADD CONSTRAINT "web_dish_categories_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "web_dish_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "web_dishes" ADD CONSTRAINT "web_dishes_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "web_dish_categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "web_dish_prices" ADD CONSTRAINT "web_dish_prices_webDishId_fkey" FOREIGN KEY ("webDishId") REFERENCES "web_dishes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

