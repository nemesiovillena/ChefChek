import { ArrayMaxSize, IsArray, IsString } from "class-validator";

/** Ids de los avisos a marcar como leídos de una vez (la lista de gerencia pide hasta 1000). */
export class MarkAlertsReadDto {
  @IsArray()
  @ArrayMaxSize(1000)
  @IsString({ each: true })
  ids: string[];
}
