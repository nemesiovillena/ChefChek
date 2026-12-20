import { Type } from "class-transformer";
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { PurchaseOrderStatus } from "@prisma/client";

export class PurchaseOrderLineInputDto {
  @IsString()
  @IsNotEmpty()
  productId: string;

  @IsNumber()
  @Min(0.001)
  quantity: number;

  // Si no se envía, el backend lo resuelve desde la oferta del proveedor
  @IsOptional()
  @IsNumber()
  @Min(0)
  expectedPrice?: number;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  unit?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  lineNotes?: string;
}

export class CreatePurchaseOrderDto {
  @IsString()
  @IsNotEmpty()
  supplierId: string;

  @IsOptional()
  @IsString()
  locationId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  additionalItems?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderLineInputDto)
  lines: PurchaseOrderLineInputDto[];
}

export class UpdatePurchaseOrderDto {
  @IsOptional()
  @IsString()
  locationId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  additionalItems?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderLineInputDto)
  lines?: PurchaseOrderLineInputDto[];
}

export class TransitionPurchaseOrderDto {
  @IsEnum(PurchaseOrderStatus)
  status: PurchaseOrderStatus;

  // Motivo opcional: usado al cerrar un RECIBIDO_PARCIAL aceptando lo recibido
  // como final (proveedor no completará el resto). Se guarda en el evento.
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class RevertPurchaseOrderDto {
  @IsString()
  @MinLength(10)
  reason: string;
}

export class PurchaseOrdersQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  limit?: number;

  @IsOptional()
  @IsEnum(PurchaseOrderStatus)
  status?: PurchaseOrderStatus;

  // Vista por defecto de la pestaña: activos (en curso) vs histórico (recibidos/cancelados).
  // Si se manda `status`, ese filtro explícito prevalece sobre `view`.
  @IsOptional()
  @IsIn(["active", "history"])
  view?: "active" | "history";

  @IsOptional()
  @IsString()
  supplierId?: string;

  @IsOptional()
  @IsString()
  locationId?: string;

  // Busca por número de pedido (PED-...)
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;
}

/** Cambiar la solución de una incidencia del pedido o cerrarla. */
export class UpdatePurchaseOrderIncidentDto {
  @IsOptional()
  @IsIn(["LO_TRAEN", "ABONO", "DEVUELTO", "OTRA"])
  resolution?: "LO_TRAEN" | "ABONO" | "DEVUELTO" | "OTRA";

  @IsOptional()
  @IsBoolean()
  close?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  resolutionNote?: string;
}
