import {
  IsString,
  IsOptional,
  IsNumber,
  IsDateString,
  IsArray,
  ValidateNested,
  IsEnum,
  IsBoolean,
  Min,
} from "class-validator";
import { Type } from "class-transformer";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";

export class CreateAlbaranLineDto {
  @ApiPropertyOptional({ description: "Código de artículo del proveedor" })
  @IsOptional()
  @IsString()
  articleNumber?: string;

  @ApiPropertyOptional({ description: "Lote" })
  @IsOptional()
  @IsString()
  lot?: string;

  @ApiProperty({ description: "Descripción del producto" })
  @IsString()
  description: string;

  @ApiProperty({ description: "Cantidad" })
  @IsNumber()
  @Min(0)
  quantity: number;

  @ApiPropertyOptional({ description: "Unidad", default: "ud" })
  @IsOptional()
  @IsString()
  unit?: string;

  @ApiProperty({ description: "Precio por unidad (sin IVA)" })
  @IsNumber()
  @Min(0)
  unitPrice: number;

  @ApiPropertyOptional({ description: "% IVA", default: 10 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  vatPercent?: number;

  @ApiPropertyOptional({ description: "Precio por unidad con IVA" })
  @IsOptional()
  @IsNumber()
  @Min(0)
  priceWithVat?: number;

  @ApiPropertyOptional({
    description:
      "Importe neto de la línea leído del papel (sin IVA, con descuento si lo hay)",
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  totalPrice?: number;

  @ApiPropertyOptional({ description: "Importe de línea bruto (sin IVA)" })
  @IsOptional()
  @IsNumber()
  @Min(0)
  lineAmount?: number;

  @ApiPropertyOptional({
    description:
      "Artículo vinculado. Obligatorio al añadir la línea a un albarán ya confirmado: la línea nace confirmada y asienta stock/precios.",
  })
  @IsOptional()
  @IsString()
  matchedProductId?: string;
}

export class CreateAlbaranDto {
  @ApiPropertyOptional({ description: "ID del proveedor" })
  @IsOptional()
  @IsString()
  supplierId?: string;

  @ApiPropertyOptional({ description: "Número de albarán del proveedor" })
  @IsOptional()
  @IsString()
  albaranNumber?: string;

  @ApiPropertyOptional({
    description: "Pedido de compra que este albarán recibe (conciliación)",
  })
  @IsOptional()
  @IsString()
  purchaseOrderId?: string;

  @ApiPropertyOptional({ description: "Fecha del albarán" })
  @IsOptional()
  @IsDateString()
  date?: string;

  @ApiPropertyOptional({ description: "Total bruto (antes de IVA)" })
  @IsOptional()
  @IsNumber()
  @Min(0)
  grossAmount?: number;

  @ApiPropertyOptional({ description: "Base imponible" })
  @IsOptional()
  @IsNumber()
  @Min(0)
  base?: number;

  @ApiPropertyOptional({ description: "Total IVA" })
  @IsOptional()
  @IsNumber()
  @Min(0)
  vatTotal?: number;

  @ApiPropertyOptional({
    description: "Desglose de IVA por tipo: [{rate, base, amount}]",
  })
  @IsOptional()
  vatBreakdown?: Array<{ rate: number; base: number; amount: number }>;

  @ApiPropertyOptional({ description: "Total con IVA" })
  @IsOptional()
  @IsNumber()
  @Min(0)
  total?: number;

  @ApiPropertyOptional({
    description:
      "Al confirmar, usar el neto del papel como coste en las líneas con descuento (activado por defecto)",
  })
  @IsOptional()
  @IsBoolean()
  applyDiscountToCost?: boolean;

  @ApiPropertyOptional({ description: "ID del almacén para entrada de stock" })
  @IsOptional()
  @IsString()
  warehouseId?: string;

  @ApiPropertyOptional({ description: "Notas" })
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiProperty({
    description: "Líneas del albarán",
    type: [CreateAlbaranLineDto],
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateAlbaranLineDto)
  lines: CreateAlbaranLineDto[];
}
