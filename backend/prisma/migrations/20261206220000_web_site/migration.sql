-- CreateEnum
CREATE TYPE "WebSiteStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateTable
CREATE TABLE "web_sites" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "customDomain" TEXT,
    "templateKey" TEXT NOT NULL DEFAULT 'elegante',
    "status" "WebSiteStatus" NOT NULL DEFAULT 'DRAFT',
    "sections" JSONB NOT NULL DEFAULT '{}',
    "defaultLocale" TEXT NOT NULL DEFAULT 'es',
    "locales" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "web_sites_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "web_sites_tenantId_key" ON "web_sites"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "web_sites_customDomain_key" ON "web_sites"("customDomain");

-- AddForeignKey
ALTER TABLE "web_sites" ADD CONSTRAINT "web_sites_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

