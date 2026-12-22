import {
  IsString,
  IsOptional,
  IsEnum,
  ValidateIf,
  IsBoolean,
  Matches,
} from "class-validator";
import { Transform } from "class-transformer";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { AlbaranStatus, LineUnitBasis } from "@prisma/client";

/**
 * Los importes de estos DTOs se declaran como string (el servicio hace
 * parseFloat), pero los clientes frontend los serializan como números JSON.
 * El ValidationPipe global no tiene enableImplicitConversion, así que un
 * number no se coerce a string y @IsString() lo rechaza con 400
 * "must be a string". Este transform normaliza number → string en la
 * frontera; strings, null y undefined pasan intactos.
 */
const numberAsString = ({ value }: { value: unknown }) =>
  typeof value === "number" ? String(value) : value;

export class UpdateAlbaranDto {
  @ApiPropertyOptional({ description: "ID del proveedor" })
  @IsOptional()
  @IsString()
  supplierId?: string;

  @ApiPropertyOptional({ description: "Número de albarán del proveedor" })
  @IsOptional()
  @IsString()
  albaranNumber?: string;

  @ApiPropertyOptional({
    description:
      "Pedido de compra que este albarán recibe (null para desvincular)",
  })
  @IsOptional()
  @IsString()
  purchaseOrderId?: string | null;

  @ApiPropertyOptional({ description: "Notas" })
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({ description: "ID del almacén" })
  @IsOptional()
  @IsString()
  warehouseId?: string;

  @ApiPropertyOptional({
    description:
      "Al confirmar, usar el neto del papel como coste en las líneas con descuento (activado por defecto)",
  })
  @IsOptional()
  @IsBoolean()
  applyDiscountToCost?: boolean;
}

export class UpdateAlbaranStatusDto {
  @ApiProperty({ description: "Nuevo estado", enum: AlbaranStatus })
  @IsEnum(AlbaranStatus)
  status: AlbaranStatus;
}

export class UpdateAlbaranLineDto {
  @ApiPropertyOptional({ description: "Código de artículo del proveedor" })
  @IsOptional()
  @IsString()
  articleNumber?: string;

  @ApiPropertyOptional({ description: "Lote" })
  @IsOptional()
  @IsString()
  lot?: string;

  @ApiPropertyOptional({ description: "Descripción" })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ description: "Cantidad" })
  @IsOptional()
  @Transform(numberAsString)
  @IsString()
  quantity?: string;

  @ApiPropertyOptional({ description: "Unidad" })
  @IsOptional()
  @IsString()
  unit?: string;

  @ApiPropertyOptional({ description: "Precio por unidad (sin IVA)" })
  @IsOptional()
  @Transform(numberAsString)
  @IsString()
  unitPrice?: string;

  @ApiPropertyOptional({ description: "% IVA" })
  @IsOptional()
  @Transform(numberAsString)
  @IsString()
  vatPercent?: string;

  @ApiPropertyOptional({ description: "Precio por unidad con IVA" })
  @IsOptional()
  @Transform(numberAsString)
  @IsString()
  priceWithVat?: string;

  @ApiPropertyOptional({ description: "ID del producto asignado" })
  @IsOptional()
  @IsString()
  matchedProductId?: string;

  @ApiPropertyOptional({
    description:
      "Qué es 1 ud cuando el precio no lo aclara: FORMAT (la caja entera) o SINGLE (una unidad suelta); null para que se deduzca del precio",
    enum: LineUnitBasis,
    nullable: true,
  })
  @IsOptional()
  @IsEnum(LineUnitBasis)
  unitBasis?: LineUnitBasis | null;

  @ApiPropertyOptional({
    description:
      "Almacén donde se guarda esta línea; null para que decida su artículo o categoría",
    nullable: true,
  })
  @IsOptional()
  @IsString()
  warehouseId?: string | null;
}

export class MatchLineDto {
  @ApiProperty({ description: "ID del producto a asignar" })
  @IsString()
  productId: string;
}

export class CorrectAlbaranLinePriceDto {
  @ApiProperty({ description: "Precio por unidad corregido (sin IVA)" })
  @Transform(numberAsString)
  @IsString()
  unitPrice: string;

  @ApiPropertyOptional({
    description:
      "Importe neto de la línea según papel (con descuento). null lo limpia; ausente conserva el actual.",
  })
  @IsOptional()
  @Transform(numberAsString)
  @IsString()
  totalPrice?: string | null;
}

export class CorrectAlbaranLineQuantityDto {
  @ApiProperty({
    description: "Cantidad corregida de la línea (peso o unidades)",
  })
  @Transform(numberAsString)
  @IsString()
  quantity: string;
}

export class CorrectAlbaranLineVatDto {
  @ApiProperty({ description: "Tipo de IVA corregido de la línea (%)" })
  @Transform(numberAsString)
  @IsString()
  vatPercent: string;
}

/**
 * Corrección de la fecha del albarán (p. ej. el OCR leyó mal el año escrito a
 * mano). Día natural sin hora: AAAA-MM-DD.
 */
export class UpdateAlbaranDateDto {
  @ApiProperty({ description: "Fecha del albarán (AAAA-MM-DD)" })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: "La fecha debe tener el formato AAAA-MM-DD",
  })
  date: string;
}
