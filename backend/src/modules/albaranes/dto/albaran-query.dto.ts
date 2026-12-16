import {
  IsOptional,
  IsString,
  IsEnum,
  IsDateString,
  IsBoolean,
  IsIn,
} from "class-validator";
import { ApiPropertyOptional } from "@nestjs/swagger";
import { AlbaranStatus } from "@prisma/client";
import { Transform } from "class-transformer";

/** Columnas por las que se puede ordenar el listado. */
export const ALBARAN_SORT_FIELDS = [
  "albaranNumber",
  "supplier",
  "date",
  "status",
  "lines",
  "total",
] as const;
export type AlbaranSortField = (typeof ALBARAN_SORT_FIELDS)[number];

export class AlbaranQueryDto {
  @ApiPropertyOptional({ description: "Filtrar por proveedor" })
  @IsOptional()
  @IsString()
  supplierId?: string;

  @ApiPropertyOptional({
    description: "Filtrar por estado",
    enum: AlbaranStatus,
  })
  @IsOptional()
  @IsEnum(AlbaranStatus)
  status?: AlbaranStatus;

  /**
   * Vista "Pendientes": todo lo que falta por confirmar (PENDIENTE y
   * REVISADO). Tiene prioridad sobre `status`.
   */
  @ApiPropertyOptional({
    description: "Solo albaranes por confirmar (PENDIENTE y REVISADO)",
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === "true")
  @IsBoolean()
  pending?: boolean;

  @ApiPropertyOptional({ description: "Fecha desde" })
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @ApiPropertyOptional({ description: "Fecha hasta" })
  @IsOptional()
  @IsDateString()
  dateTo?: string;

  /**
   * Vista Archivados: albaranes con estado ARCHIVADO o con fecha anterior a
   * esta (límite de la ventana de dos meses, calculado por el cliente).
   */
  @ApiPropertyOptional({
    description: "Archivados por estado + anteriores a esta fecha",
  })
  @IsOptional()
  @IsDateString()
  olderThan?: string;

  /** Solo albaranes sin pedido vinculado (para vincularlos desde un pedido). */
  @ApiPropertyOptional({ description: "Solo albaranes sin pedido vinculado" })
  @IsOptional()
  @Transform(({ value }) => value === true || value === "true")
  @IsBoolean()
  unlinked?: boolean;

  @ApiPropertyOptional({ description: "Buscar por número o descripción" })
  @IsOptional()
  @IsString()
  search?: string;

  /**
   * Orden del listado. Sin él se ordena por fecha de subida, del más reciente
   * al más antiguo. El orden se aplica antes de paginar, así que vale para
   * todas las páginas y no solo para la que se ve.
   */
  @ApiPropertyOptional({
    description: "Ordenar por",
    enum: ALBARAN_SORT_FIELDS,
  })
  @IsOptional()
  @IsIn(ALBARAN_SORT_FIELDS)
  sortBy?: AlbaranSortField;

  @ApiPropertyOptional({
    description: "Sentido del orden",
    enum: ["asc", "desc"],
  })
  @IsOptional()
  @IsIn(["asc", "desc"])
  sortDir?: "asc" | "desc";

  @ApiPropertyOptional({ description: "Página", default: 1 })
  @IsOptional()
  @Transform(({ value }) => parseInt(value, 10))
  page?: number = 1;

  @ApiPropertyOptional({ description: "Resultados por página", default: 20 })
  @IsOptional()
  @Transform(({ value }) => parseInt(value, 10))
  limit?: number = 20;
}
