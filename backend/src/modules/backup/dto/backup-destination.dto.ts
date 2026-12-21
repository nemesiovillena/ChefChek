import { BackupDestinationProvider } from "@prisma/client";
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";

export class CreateBackupKeyDto {
  /** Hace falta para sustituir una clave ya confirmada. */
  @IsOptional()
  @IsBoolean()
  replace?: boolean;
}

/** «Copiar ahora» va solo al destino elegido; la copia de cada noche, a todos. */
export class RunDestinationBackupDto {
  @IsEnum(BackupDestinationProvider)
  provider!: BackupDestinationProvider;
}

export class ConfirmBackupKeyDto {
  @IsString()
  @MaxLength(100)
  recipient!: string;
}

export class ConnectBunnyDestinationDto {
  @IsString()
  @MaxLength(10)
  region!: string;

  @IsString()
  @MaxLength(64)
  zoneName!: string;

  /** Opcional solo si la zona no cambia: se conserva la guardada. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  password?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(200)
  alertEmail?: string;
}

export class ConnectS3DestinationDto {
  @IsString()
  @MaxLength(20)
  service!: string;

  @IsString()
  @MaxLength(30)
  region!: string;

  /** Solo Cloudflare R2. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  accountId?: string;

  @IsString()
  @MaxLength(63)
  bucket!: string;

  @IsString()
  @MaxLength(128)
  accessKeyId!: string;

  /** Opcional solo si el bucket y el ID de la clave no cambian. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  secretAccessKey?: string;

  @IsOptional()
  @IsEmail()
  @MaxLength(200)
  alertEmail?: string;
}

export class CompleteGoogleDriveDto {
  @IsString()
  @MaxLength(2000)
  code!: string;

  @IsString()
  @MaxLength(200)
  state!: string;
}
