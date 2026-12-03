-- AlterEnum
ALTER TYPE "BackupDestinationProvider" ADD VALUE 'GOOGLE_DRIVE';

-- AlterTable
ALTER TABLE "backup_destinations" ADD COLUMN "folderId" TEXT;
