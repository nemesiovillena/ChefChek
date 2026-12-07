-- CreateTable
CREATE TABLE "web_menu_groups" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "passwordHash" TEXT,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "web_menu_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "web_menus" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "groupId" TEXT,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "label" TEXT,
    "photoUrl" TEXT,
    "posProductId" TEXT,
    "manualPrice" DECIMAL(10,2),
    "availabilityTag" TEXT,
    "info" TEXT,
    "schedule" TEXT,
    "weekDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "startDate" DATE,
    "endDate" DATE,
    "descriptionHtml" TEXT,
    "pdfUrl" TEXT,
    "visible" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "web_menus_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "web_menu_groups_tenantId_order_idx" ON "web_menu_groups"("tenantId", "order");

-- CreateIndex
CREATE INDEX "web_menus_tenantId_groupId_order_idx" ON "web_menus"("tenantId", "groupId", "order");

-- CreateIndex
CREATE INDEX "web_menus_tenantId_posProductId_idx" ON "web_menus"("tenantId", "posProductId");

-- CreateIndex
CREATE UNIQUE INDEX "web_menus_tenantId_slug_key" ON "web_menus"("tenantId", "slug");

-- AddForeignKey
ALTER TABLE "web_menus" ADD CONSTRAINT "web_menus_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "web_menu_groups"("id") ON DELETE SET NULL ON UPDATE CASCADE;

