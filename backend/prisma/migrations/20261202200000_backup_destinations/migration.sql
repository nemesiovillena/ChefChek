-- CreateEnum
CREATE TYPE "BackupDestinationProvider" AS ENUM ('BUNNY');

-- CreateTable
CREATE TABLE "backup_encryption_keys" (
    "tenantId" TEXT NOT NULL,
    "recipient" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "pendingRecipient" TEXT,
    "pendingCreatedAt" TIMESTAMP(3),
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "backup_encryption_keys_pkey" PRIMARY KEY ("tenantId")
);

-- CreateTable
CREATE TABLE "backup_destinations" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "provider" "BackupDestinationProvider" NOT NULL,
    "region" TEXT NOT NULL,
    "zoneName" TEXT NOT NULL,
    "secretEncrypted" TEXT NOT NULL,
    "alertEmail" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "runningSince" TIMESTAMP(3),
    "lastAttemptAt" TIMESTAMP(3),
    "lastSuccessAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "backup_destinations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "backup_destination_uploads" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "destinationId" TEXT,
    "provider" "BackupDestinationProvider" NOT NULL,
    "backupId" TEXT,
    "storageKey" TEXT,
    "sizeBytes" BIGINT,
    "sha256" TEXT,
    "status" TEXT NOT NULL,
    "errorMessage" TEXT,
    "trigger" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "backup_destination_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "backup_destinations_tenantId_provider_key" ON "backup_destinations"("tenantId", "provider");

-- CreateIndex
CREATE INDEX "backup_destination_uploads_tenantId_createdAt_idx" ON "backup_destination_uploads"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "backup_destination_uploads_destinationId_createdAt_idx" ON "backup_destination_uploads"("destinationId", "createdAt");

-- AddForeignKey
ALTER TABLE "backup_encryption_keys" ADD CONSTRAINT "backup_encryption_keys_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "backup_destinations" ADD CONSTRAINT "backup_destinations_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "backup_destination_uploads" ADD CONSTRAINT "backup_destination_uploads_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "backup_destination_uploads" ADD CONSTRAINT "backup_destination_uploads_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "backup_destinations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

