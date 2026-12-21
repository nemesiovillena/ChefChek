import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { AuthGuard } from "../../../guards/auth.guard";
import { RolesGuard } from "../../../guards/roles.guard";
import { TenantGuard } from "../../../guards/tenant.guard";
import {
  RequireSection,
  SectionAccessGuard,
} from "../../../guards/section-access.guard";
import { Roles } from "../../../decorators/roles.decorator";
import { BackupService } from "../backup.service";
import {
  CompleteGoogleDriveDto,
  ConfirmBackupKeyDto,
  ConnectBunnyDestinationDto,
  ConnectS3DestinationDto,
  CreateBackupKeyDto,
  RunDestinationBackupDto,
} from "../dto/backup-destination.dto";
import {
  decryptWithRecoveryKey,
  parseRecoveryKey,
} from "./backup-encryption.util";
import { BackupDestinationRunnerService } from "./backup-destination-runner.service";
import { BackupDestinationsService } from "./backup-destinations.service";
import { BackupGoogleDriveService } from "./backup-google-drive.service";
import { BackupDropboxService } from "./backup-dropbox.service";
import { BackupS3Service } from "./backup-s3.service";
import { BackupTenantFilesService } from "./backup-tenant-files.service";
import { isFilesArchive } from "./backup-tenant-files.util";

const RESTORE_MAX_BYTES = 200 * 1024 * 1024;

/**
 * Copias en la cuenta del propio restaurante. El restaurante sale siempre de
 * la sesión (req.tenantId), nunca del cuerpo ni de la URL.
 */
@Controller("api/v1/backup-destinations")
@UseGuards(AuthGuard, TenantGuard, RolesGuard, SectionAccessGuard)
@RequireSection("backups")
@Roles("ADMIN", "OWNER")
export class BackupDestinationsController {
  constructor(
    private readonly destinations: BackupDestinationsService,
    private readonly runner: BackupDestinationRunnerService,
    private readonly backups: BackupService,
    private readonly drive: BackupGoogleDriveService,
    private readonly dropbox: BackupDropboxService,
    private readonly s3: BackupS3Service,
    private readonly tenantFiles: BackupTenantFilesService,
  ) {}

  private overviewFor(tenantId: string) {
    return this.destinations.getOverview(
      tenantId,
      this.drive.isAvailable(),
      this.dropbox.isAvailable(),
    );
  }

  @Get()
  async overview(@Req() req: any) {
    return { success: true, data: await this.overviewFor(req.tenantId) };
  }

  @Post("key")
  async createKey(@Req() req: any, @Body() dto: CreateBackupKeyDto) {
    const data = await this.destinations.createKey(
      req.tenantId,
      req.user?.id ?? null,
      dto.replace === true,
    );
    return { success: true, data };
  }

  @Post("key/confirm")
  @HttpCode(HttpStatus.OK)
  async confirmKey(@Req() req: any, @Body() dto: ConfirmBackupKeyDto) {
    await this.destinations.confirmKey(
      req.tenantId,
      req.user?.id ?? null,
      dto.recipient,
    );
    return { success: true };
  }

  @Post("bunny")
  @HttpCode(HttpStatus.OK)
  async connectBunny(@Req() req: any, @Body() dto: ConnectBunnyDestinationDto) {
    await this.destinations.connectBunny(
      req.tenantId,
      req.user?.id ?? null,
      dto,
    );
    return { success: true, data: await this.overviewFor(req.tenantId) };
  }

  @Post("bunny/test")
  @HttpCode(HttpStatus.OK)
  async testBunny(@Req() req: any) {
    await this.destinations.testBunny(req.tenantId);
    return { success: true };
  }

  @Delete("bunny")
  async disconnectBunny(@Req() req: any) {
    await this.destinations.disconnectBunny(req.tenantId, req.user?.id ?? null);
    return { success: true };
  }

  /** Dirección de Google para dar permiso; el navegador va allí. */
  @Post("google-drive/start")
  @HttpCode(HttpStatus.OK)
  async startGoogleDrive(@Req() req: any) {
    const data = await this.drive.start(req.tenantId, req.user.id);
    return { success: true, data };
  }

  /** Vuelta de Google: la pantalla de retorno envía el código y el `state`. */
  @Post("google-drive/callback")
  @HttpCode(HttpStatus.OK)
  async completeGoogleDrive(
    @Req() req: any,
    @Body() dto: CompleteGoogleDriveDto,
  ) {
    await this.drive.complete(req.tenantId, req.user.id, dto.code, dto.state);
    return { success: true, data: await this.overviewFor(req.tenantId) };
  }

  @Post("google-drive/test")
  @HttpCode(HttpStatus.OK)
  async testGoogleDrive(@Req() req: any) {
    await this.drive.test(req.tenantId);
    return { success: true };
  }

  @Delete("google-drive")
  async disconnectGoogleDrive(@Req() req: any) {
    await this.drive.disconnect(req.tenantId, req.user?.id ?? null);
    return { success: true };
  }

  /** Dirección de Dropbox para dar permiso; el navegador va allí. */
  @Post("dropbox/start")
  @HttpCode(HttpStatus.OK)
  async startDropbox(@Req() req: any) {
    const data = await this.dropbox.start(req.tenantId, req.user.id);
    return { success: true, data };
  }

  /** Vuelta de Dropbox: la pantalla de retorno envía el código y el `state`. */
  @Post("dropbox/callback")
  @HttpCode(HttpStatus.OK)
  async completeDropbox(@Req() req: any, @Body() dto: CompleteGoogleDriveDto) {
    await this.dropbox.complete(req.tenantId, req.user.id, dto.code, dto.state);
    return { success: true, data: await this.overviewFor(req.tenantId) };
  }

  @Post("dropbox/test")
  @HttpCode(HttpStatus.OK)
  async testDropbox(@Req() req: any) {
    await this.dropbox.test(req.tenantId);
    return { success: true };
  }

  @Delete("dropbox")
  async disconnectDropbox(@Req() req: any) {
    await this.dropbox.disconnect(req.tenantId, req.user?.id ?? null);
    return { success: true };
  }

  @Post("s3")
  @HttpCode(HttpStatus.OK)
  async connectS3(@Req() req: any, @Body() dto: ConnectS3DestinationDto) {
    await this.s3.connect(req.tenantId, req.user?.id ?? null, dto);
    return { success: true, data: await this.overviewFor(req.tenantId) };
  }

  @Post("s3/test")
  @HttpCode(HttpStatus.OK)
  async testS3(@Req() req: any) {
    await this.s3.test(req.tenantId);
    return { success: true };
  }

  @Delete("s3")
  async disconnectS3(@Req() req: any) {
    await this.s3.disconnect(req.tenantId, req.user?.id ?? null);
    return { success: true };
  }

  @Post("run")
  @HttpCode(HttpStatus.ACCEPTED)
  async runNow(@Req() req: any, @Body() dto: RunDestinationBackupDto) {
    await this.runner.startManual(
      req.tenantId,
      req.user?.id ?? null,
      dto.provider,
    );
    return { success: true };
  }

  /**
   * Restaura una copia descargada de la cuenta del restaurante (.age). La
   * clave solo se usa en memoria para esta petición; luego sigue el mismo
   * camino que cualquier copia subida (validaciones y copia previa).
   * Si es el paquete de imágenes y adjuntos, solo devuelve los que falten.
   */
  @Post("restore")
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: RESTORE_MAX_BYTES } }),
  )
  async restoreEncrypted(
    @UploadedFile() file: Express.Multer.File,
    @Body("recoveryKey") recoveryKey: string,
    @Req() req: any,
    @Query("includeEvidenceTables") includeEvidenceTables?: string,
  ) {
    if (!file?.buffer) {
      return { success: false, error: "No se recibió ningún archivo." };
    }
    const identity = parseRecoveryKey(String(recoveryKey ?? ""));
    const decrypted = await decryptWithRecoveryKey(file.buffer, identity);
    if (await isFilesArchive(decrypted)) {
      const files = await this.tenantFiles.restore(req.tenantId, decrypted);
      return { success: true, data: { files } };
    }
    const payload = await this.backups.parseUpload(decrypted);
    const data = await this.backups.restoreFromPayload(
      payload,
      "TENANT",
      req.tenantId,
      req.tenantSlug,
      req.user?.id ?? null,
      undefined,
      `Restaurado desde copia cifrada: ${file.originalname}`,
      includeEvidenceTables === "true",
    );
    return { success: true, data };
  }
}
