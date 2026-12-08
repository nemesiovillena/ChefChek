import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { AuthGuard } from "../../guards/auth.guard";
import { RolesGuard } from "../../guards/roles.guard";
import { TenantGuard } from "../../guards/tenant.guard";
import {
  SectionAccessGuard,
  RequireSection,
} from "../../guards/section-access.guard";
import { Roles } from "../../decorators/roles.decorator";
import { BackupService } from "./backup.service";
import { ServerBackupMonitorService } from "./server-backup-monitor.service";
import { CreateBackupDto, RestoreExistingDto } from "./dto/backup.dto";

const RESTORE_MAX_BYTES = 200 * 1024 * 1024; // 200 MB

/**
 * Copias de seguridad por tenant (ADMIN/OWNER). SUPERADMIN usa el controller
 * global en superadmin-backup.controller.ts.
 */
@Controller("api/v1/backups")
@UseGuards(AuthGuard, TenantGuard, RolesGuard, SectionAccessGuard)
@RequireSection("backups")
export class BackupController {
  constructor(
    private readonly backupService: BackupService,
    private readonly serverBackups: ServerBackupMonitorService,
  ) {}

  /** Estado de la copia automática del servidor, común a todos los restaurantes. */
  @Get("server-status")
  @Roles("ADMIN", "OWNER")
  async serverStatus() {
    return { success: true, data: await this.serverBackups.getSummary() };
  }

  @Get()
  @Roles("ADMIN", "OWNER")
  async list(@Req() req: any) {
    const data = await this.backupService.list("TENANT", req.tenantId);
    return { success: true, data };
  }

  @Post()
  @Roles("ADMIN", "OWNER")
  async create(@Req() req: any, @Body() dto: CreateBackupDto) {
    const data = await this.backupService.createExport(
      "TENANT",
      req.tenantId,
      req.tenantSlug,
      req.user?.id ?? null,
      dto.notes,
    );
    return { success: true, data };
  }

  @Get(":id/status")
  @Roles("ADMIN", "OWNER")
  async status(@Param("id") id: string, @Req() req: any) {
    const data = await this.backupService.getJobStatus(
      id,
      "TENANT",
      req.tenantId,
    );
    return { success: true, data };
  }

  @Get(":id/download")
  @Roles("ADMIN", "OWNER")
  async download(
    @Param("id") id: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const row = await this.backupService.getOne(id, "TENANT", req.tenantId);
    if (!row.filename && !row.storageKey) {
      res
        .status(HttpStatus.NOT_FOUND)
        .json({ success: false, error: "Sin archivo" });
      return;
    }
    const { stream, filename, contentType } =
      await this.backupService.openBackupDownload(row);
    res.set({
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${filename}"`,
    });
    stream.on("error", () => {
      if (!res.headersSent) {
        res.status(HttpStatus.INTERNAL_SERVER_ERROR);
      }
      res.end();
    });
    stream.pipe(res);
  }

  @Delete(":id")
  @Roles("ADMIN", "OWNER")
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(@Param("id") id: string, @Req() req: any) {
    await this.backupService.deleteBackup(
      id,
      "TENANT",
      req.tenantId,
      req.user?.id,
    );
  }

  /** Restaura desde una copia existente (auto-backup previo obligatorio). */
  @Post(":id/restore")
  @Roles("ADMIN", "OWNER")
  async restoreExisting(
    @Param("id") id: string,
    @Req() req: any,
    @Body() dto: RestoreExistingDto,
  ) {
    const data = await this.backupService.restoreFromExisting(
      id,
      "TENANT",
      req.tenantId,
      req.tenantSlug,
      req.user?.id ?? null,
      dto.notes,
      dto.includeEvidenceTables ?? false,
    );
    return { success: true, data };
  }

  /** Restaura desde un archivo .json subido (auto-backup previo obligatorio). */
  @Post("restore")
  @Roles("ADMIN", "OWNER")
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: RESTORE_MAX_BYTES } }),
  )
  async restoreUpload(
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
    @Query("includeEvidenceTables") includeEvidenceTables?: string,
  ) {
    if (!file?.buffer) {
      return { success: false, error: "No se recibió ningún archivo." };
    }
    const payload = await this.backupService.parseUpload(file.buffer);
    const data = await this.backupService.restoreFromPayload(
      payload,
      "TENANT",
      req.tenantId,
      req.tenantSlug,
      req.user?.id ?? null,
      undefined,
      `Restaurado desde archivo: ${file.originalname}`,
      includeEvidenceTables === "true",
    );
    return { success: true, data };
  }
}
