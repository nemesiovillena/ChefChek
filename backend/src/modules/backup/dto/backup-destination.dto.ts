import {
  IsBoolean,
  IsEmail,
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

export class CompleteGoogleDriveDto {
  @IsString()
  @MaxLength(2000)
  code!: string;

  @IsString()
  @MaxLength(200)
  state!: string;
}
