-- CreateTable
CREATE TABLE "navigation_usage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "href" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "navigation_usage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "navigation_usage_tenantId_audience_href_day_key" ON "navigation_usage"("tenantId", "audience", "href", "day");

-- CreateIndex
CREATE INDEX "navigation_usage_tenantId_audience_day_idx" ON "navigation_usage"("tenantId", "audience", "day");

-- AddForeignKey
ALTER TABLE "navigation_usage" ADD CONSTRAINT "navigation_usage_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
