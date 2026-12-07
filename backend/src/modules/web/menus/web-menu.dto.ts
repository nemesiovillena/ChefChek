import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsISO8601,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from "class-validator";

/** URL del CDN, o ruta local de /uploads en desarrollo (sin Bunny). */
const FILE_URL = /^(https:\/\/\S+|\/uploads\/[\w./-]+)$/;

export class SaveWebMenuGroupDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @IsOptional()
  @IsBoolean()
  visible?: boolean;

  /** Contraseña nueva; null la quita (grupo abierto). No se devuelve nunca. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MinLength(4)
  @MaxLength(100)
  password?: string | null;

  @IsOptional()
  @IsObject()
  translations?: Record<string, unknown>;
}

export class WebMenuDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  /** Dirección /menus/<slug>; si no se envía al crear, sale del nombre. */
  @IsOptional()
  @Matches(/^[a-z0-9]+(-[a-z0-9]+)*$/, {
    message: "La dirección solo admite minúsculas, números y guiones.",
  })
  @MaxLength(80)
  slug?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  groupId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(80)
  label?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(FILE_URL)
  @MaxLength(500)
  photoUrl?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  posProductId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999)
  manualPrice?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(80)
  availabilityTag?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(500)
  info?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(200)
  schedule?: string | null;

  /** 1 = lunes … 7 = domingo. */
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  weekDays?: number[];

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsISO8601({ strict: true })
  startDate?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsISO8601({ strict: true })
  endDate?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(50000)
  descriptionHtml?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(FILE_URL)
  @MaxLength(500)
  pdfUrl?: string | null;

  @IsOptional()
  @IsBoolean()
  visible?: boolean;

  @IsOptional()
  @IsObject()
  translations?: Record<string, unknown>;
}

export class ReorderWebMenusDto {
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  groupId?: string | null;

  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  ids!: string[];
}

export class ReorderIdsDto {
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  ids!: string[];
}

/** Textos de un menú para proponer su traducción (no se guarda). */
export class TranslateWebMenuDto {
  @IsObject()
  fields!: Record<string, string | null>;
}

export class UnlockWebMenuGroupDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  password!: string;
}
