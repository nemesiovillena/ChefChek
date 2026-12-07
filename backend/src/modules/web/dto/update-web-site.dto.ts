import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";
import {
  WEB_EXTRA_LOCALE_CODES,
  WEB_TEMPLATE_KEYS,
} from "../constants/web-site-options";

export class UpdateWebSiteDto {
  /** Dominio propio; cadena vacía o null lo quita. Se valida en el servicio. */
  @IsOptional()
  @IsString()
  @MaxLength(253)
  customDomain?: string | null;

  @IsOptional()
  @IsIn(WEB_TEMPLATE_KEYS)
  templateKey?: string;

  @IsOptional()
  @IsBoolean()
  published?: boolean;

  /** Mapa sección → visible. Las claves desconocidas se rechazan en el servicio. */
  @IsOptional()
  @IsObject()
  sections?: Record<string, boolean>;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsIn(WEB_EXTRA_LOCALE_CODES, { each: true })
  locales?: string[];
}
