-- CreateTable
CREATE TABLE "attendance_incident_reviews" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "incidentKey" TEXT NOT NULL,
    "reviewedById" TEXT NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attendance_incident_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "attendance_incident_reviews_tenantId_incidentKey_key" ON "attendance_incident_reviews"("tenantId", "incidentKey");
