import { Type } from "class-transformer";
import {
  DESCRIPTION_TONES,
  DescriptionTone,
} from "./web-carta-description-check.util";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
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
  ValidateNested,
} from "class-validator";

export class SaveWebCategoryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name!: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  parentId?: string | null;

  @IsOptional()
  @IsBoolean()
  visible?: boolean;
}

export class UpdateWebCategoryDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  name?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  parentId?: string | null;

  @IsOptional()
  @IsBoolean()
  visible?: boolean;
}

export class ReorderDto {
  /** Ids en el orden nuevo. */
  @IsArray()
  @ArrayMaxSize(2000)
  @ArrayUnique()
  @IsString({ each: true })
  ids!: string[];
}

export class WebDishPriceDto {
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(30)
  label?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  posProductId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000)
  manualPrice?: number | null;
}

export class UpdateWebDishDto {
  /** { en: { name, description, labels } }; se sanea contra los idiomas de la web. */
  @IsOptional()
  @IsObject()
  translations?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  // URL del CDN, o ruta local de /uploads en desarrollo (sin Bunny).
  @Matches(/^(https:\/\/\S+|\/uploads\/[\w./-]+)$/)
  @MaxLength(500)
  photoUrl?: string | null;

  @IsOptional()
  @IsString()
  categoryId?: string;

  @IsOptional()
  @IsBoolean()
  visible?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  recipeId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(14, { each: true })
  manualAllergens?: number[];

  @IsOptional()
  @IsBoolean()
  allergensReviewed?: boolean;

  /** Sustituye todos los precios del plato. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @ValidateNested({ each: true })
  @Type(() => WebDishPriceDto)
  prices?: WebDishPriceDto[];
}

export class CreateWebDishDto extends UpdateWebDishDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  declare name: string;

  @IsString()
  declare categoryId: string;
}

export class AddDishesFromPosDto {
  @IsString()
  categoryId!: string;

  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsString({ each: true })
  posProductIds!: string[];
}

export class PosCatalogQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;

  @IsOptional()
  @IsIn(["P", "M"])
  type?: "P" | "M";

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  soldWithinDays?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(3650)
  unsoldForDays?: number;

  @IsOptional()
  @IsIn(["true", "false"])
  includeExcludedFamilies?: string;

  @IsOptional()
  @IsIn(["true", "false"])
  includeInWeb?: string;

  @IsOptional()
  @IsIn(["true", "false"])
  includeRetired?: string;
}

export class SetFamilyExcludedDto {
  @IsString()
  @MaxLength(20)
  source!: string;

  @IsString()
  @MaxLength(200)
  family!: string;

  @IsBoolean()
  excluded!: boolean;
}

/** Tono de la descripción propuesta por la IA (no se guarda). */
export class GenerateDishDescriptionDto {
  @IsOptional()
  @IsIn(DESCRIPTION_TONES)
  tone?: DescriptionTone;
}

/** Texto de un plato para proponer su traducción (no se guarda). */
export class TranslateWebTextDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @IsString({ each: true })
  @MaxLength(30, { each: true })
  labels?: string[];
}
