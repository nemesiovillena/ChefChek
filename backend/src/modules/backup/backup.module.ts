import { Module } from "@nestjs/common";
import { PrismaModule } from "../../common/services/prisma.module";
import { AuthModule } from "../auth/auth.module";
import { BackupController } from "./backup.controller";
import { SuperadminBackupController } from "./superadmin-backup.controller";
import { BackupService } from "./backup.service";
import { BackupExportService } from "./backup-export.service";
import { BackupRestoreService } from "./backup-restore.service";
import { BackupIntrospectionService } from "./backup-introspection.service";
import { BackupProgressRegistry } from "./backup-progress.registry";
import { ServerBackupMonitorService } from "./server-backup-monitor.service";
import { MailModule } from "../mail/mail.module";
import { BackupDestinationsController } from "./destinations/backup-destinations.controller";
import { BackupDestinationsService } from "./destinations/backup-destinations.service";
import { BackupDestinationRunnerService } from "./destinations/backup-destination-runner.service";
import { BackupDestinationAlertsService } from "./destinations/backup-destination-alerts.service";
import { BackupGoogleDriveService } from "./destinations/backup-google-drive.service";
import { BackupDropboxService } from "./destinations/backup-dropbox.service";
import { BackupS3Service } from "./destinations/backup-s3.service";
import { BackupTenantFilesService } from "./destinations/backup-tenant-files.service";

@Module({
  imports: [PrismaModule, AuthModule, MailModule],
  controllers: [
    BackupController,
    SuperadminBackupController,
    BackupDestinationsController,
  ],
  providers: [
    BackupService,
    BackupExportService,
    BackupRestoreService,
    BackupIntrospectionService,
    BackupProgressRegistry,
    ServerBackupMonitorService,
    BackupDestinationsService,
    BackupDestinationRunnerService,
    BackupDestinationAlertsService,
    BackupGoogleDriveService,
    BackupDropboxService,
    BackupS3Service,
    BackupTenantFilesService,
  ],
  exports: [BackupService],
})
export class BackupModule {}
