import {
  IsString,
  IsNumber,
  IsOptional,
  IsArray,
  Min,
  Max,
  MinLength,
  MaxLength,
  IsPositive,
  IsBoolean,
  ValidateNested,
  IsIn,
  IsInt,
  IsDateString,
  ValidateIf,
} from "class-validator";
import { Transform, Type } from "class-transformer";
import { STORAGE_CONDITIONS } from "../../../common/constants/storage-condition.constant";

export class NutritionalInfoDto {
  @IsOptional() @IsNumber() @Min(0) energyKj?: number;
  @IsOptional() @IsNumber() @Min(0) energyKcal?: number;
  @IsOptional() @IsNumber() @Min(0) fat?: number;
  @IsOptional() @IsNumber() @Min(0) saturatedFat?: number;
  @IsOptional() @IsNumber() @Min(0) transFat?: number;
  @IsOptional() @IsNumber() @Min(0) monounsaturatedFat?: number;
  @IsOptional() @IsNumber() @Min(0) polyunsaturatedFat?: number;
  @IsOptional() @IsNumber() @Min(0) omega3?: number;
  @IsOptional() @IsNumber() @Min(0) cholesterol?: number;
  @IsOptional() @IsNumber() @Min(0) carbohydrates?: number;
  @IsOptional() @IsNumber() @Min(0) sugars?: number;
  @IsOptional() @IsNumber() @Min(0) protein?: number;
  @IsOptional() @IsNumber() @Min(0) salt?: number;
}

/** Mínimo y máximo de stock del artículo en un almacén concreto. */
export class StockLevelDto {
  @IsString()
  warehouseId: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  minimumStock?: number;

  // null quita el máximo
  @IsOptional()
  @IsNumber()
  @Min(0)
  maximumStock?: number | null;
}

export class CreateProductDto {
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  supplier?: string;

  @IsOptional()
  @IsString()
  lot?: string;

  // Unidad de referencia
  @IsOptional()
  @IsString()
  purchaseFormat?: string;

  @IsOptional()
  @IsString()
  referenceUnit?: string; // Validated against UnitOfMeasure table in service

  @IsOptional()
  @IsNumber()
  @Min(1)
  unitsPerFormat?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.001)
  referenceUnitSize?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.001)
  unitSize?: number; // Backward compat — auto-calculated from unitsPerFormat * referenceUnitSize

  // Precios
  @IsOptional()
  @IsNumber()
  @Min(0)
  purchasePrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  netPrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  profitMargin?: number;

  // Descuento fijo del proveedor: descuenta sobre purchasePrice en el coste
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  discountPercentage?: number;

  // Rendimiento
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  wastePercentage?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(2)
  yieldFactor?: number;

  // Prueba de rendimiento (Peso Bruto/Neto → deriva yieldFactor/wastePercentage) + ración
  @IsOptional()
  @IsNumber()
  @Min(0)
  grossWeight?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  netWeight?: number;

  /**
   * Peso (kg) o volumen (L) medio de una pieza, para artículos que se compran
   * por kilo o litro pero se venden o reciben por unidades (zamburiña 0,04 kg).
   * Lo usa la recepción ud↔kg y la medida «Unidad» al vender por Cuiner.
   */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumber()
  @Min(0.001)
  @Max(25)
  avgUnitWeight?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  portionWeight?: number;

  // Alérgenos
  @IsOptional()
  @IsArray()
  @IsNumber({}, { each: true })
  allergens?: number[];

  // Campos extendidos
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  iva?: number;

  @IsOptional()
  @IsString()
  qr?: string;

  @IsOptional()
  @IsString()
  barcode?: string;

  @IsOptional()
  @IsString()
  brand?: string;

  @IsOptional()
  @IsBoolean()
  hideAllergens?: boolean;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  // false = cargo de servicio (portes, logística...): al confirmar un
  // albarán no genera Lot/StockMovement/Stock para este producto
  @IsOptional()
  @IsBoolean()
  tracksInventory?: boolean;

  // «Puede guardarse limpio»: además del stock sucio lleva stock limpio (sin
  // la merma).
  @IsOptional()
  @IsBoolean()
  storedClean?: boolean;

  // Información nutricional
  @IsOptional()
  @ValidateNested()
  @Type(() => NutritionalInfoDto)
  nutritionalInfo?: NutritionalInfoDto;

  // Stock
  @IsOptional()
  @IsNumber()
  @Min(0)
  minimumStock?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  maximumStock?: number;

  // ── Conservación / vida útil tras apertura o manipulación (etiquetado) ──
  // Caducidad secundaria: valores por defecto al emitir una etiqueta de
  // artículo manipulado/reenvasado; editables en cada etiqueta.
  @IsOptional()
  @IsInt()
  @Min(0)
  secondaryShelfLifeDays?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  shelfLifeFrozenDays?: number;

  @IsOptional()
  @IsIn(STORAGE_CONDITIONS as unknown as string[])
  storageCondition?: (typeof STORAGE_CONDITIONS)[number];

  @IsOptional()
  @IsNumber()
  storageTempMin?: number;

  @IsOptional()
  @IsNumber()
  storageTempMax?: number;
}

export class UpdateProductDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  supplier?: string;

  @IsOptional()
  @IsString()
  lot?: string;

  @IsOptional()
  @IsString()
  purchaseFormat?: string;

  @IsOptional()
  @IsString()
  referenceUnit?: string; // Validated against UnitOfMeasure table in service

  @IsOptional()
  @IsNumber()
  @Min(1)
  unitsPerFormat?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.001)
  referenceUnitSize?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.001)
  unitSize?: number; // Backward compat — auto-calculated from unitsPerFormat * referenceUnitSize

  @IsOptional()
  @IsNumber()
  @Min(0)
  purchasePrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  netPrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  profitMargin?: number;

  // Descuento fijo del proveedor: descuenta sobre purchasePrice en el coste
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  discountPercentage?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  wastePercentage?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(2)
  yieldFactor?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  grossWeight?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  netWeight?: number;

  /**
   * Peso (kg) o volumen (L) medio de una pieza, para artículos que se compran
   * por kilo o litro pero se venden o reciben por unidades (zamburiña 0,04 kg).
   * Lo usa la recepción ud↔kg y la medida «Unidad» al vender por Cuiner.
   */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsNumber()
  @Min(0.001)
  @Max(25)
  avgUnitWeight?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  portionWeight?: number;

  @IsOptional()
  @IsArray()
  @IsNumber({}, { each: true })
  allergens?: number[];

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  // Fecha de compra manual (editable desde el listado). null = limpiar.
  @IsOptional()
  @IsDateString()
  manualPurchaseDate?: string | null;

  // Campos extendidos
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  iva?: number;

  @IsOptional()
  @IsString()
  qr?: string;

  @IsOptional()
  @IsString()
  barcode?: string;

  @IsOptional()
  @IsString()
  brand?: string;

  @IsOptional()
  @IsBoolean()
  hideAllergens?: boolean;

  @IsOptional()
  @IsString()
  imageUrl?: string;

  // false = cargo de servicio (portes, logística...): al confirmar un
  // albarán no genera Lot/StockMovement/Stock para este producto
  @IsOptional()
  @IsBoolean()
  tracksInventory?: boolean;

  // «Puede guardarse limpio»: además del stock sucio lleva stock limpio (sin
  // la merma).
  @IsOptional()
  @IsBoolean()
  storedClean?: boolean;

  // Información nutricional
  @IsOptional()
  @ValidateNested()
  @Type(() => NutritionalInfoDto)
  nutritionalInfo?: NutritionalInfoDto;

  // Stock
  @IsOptional()
  @IsNumber()
  @Min(0)
  minimumStock?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  maximumStock?: number;

  // Mínimo/máximo por almacén. minimumStock/maximumStock sueltos se aplican al
  // almacén predeterminado.
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => StockLevelDto)
  stockLevels?: StockLevelDto[];

  // ── Conservación / vida útil tras apertura o manipulación (etiquetado) ──
  // Caducidad secundaria: valores por defecto al emitir una etiqueta de
  // artículo manipulado/reenvasado; editables en cada etiqueta.
  @IsOptional()
  @IsInt()
  @Min(0)
  secondaryShelfLifeDays?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  shelfLifeFrozenDays?: number;

  @IsOptional()
  @IsIn(STORAGE_CONDITIONS as unknown as string[])
  storageCondition?: (typeof STORAGE_CONDITIONS)[number];

  @IsOptional()
  @IsNumber()
  storageTempMin?: number;

  @IsOptional()
  @IsNumber()
  storageTempMax?: number;
}

export class ProductsQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  category?: string;

  @IsOptional()
  @IsString()
  categoryIds?: string; // CSV de ids; resuelto en frontend desde el árbol de categorías

  @IsOptional()
  @IsString()
  supplier?: string;

  // Llega como string en querystring ('true'/'false'); sin @Transform,
  // @IsBoolean() rechaza cualquier valor con 400 (ValidationPipe transform:true
  // no aplica conversión implícita sin @Type/@Transform explícito).
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === "string" ? value === "true" : value,
  )
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @IsIn(["low", "empty"])
  stockStatus?: "low" | "empty";

  @IsOptional()
  @IsString()
  @IsIn(["createdAt", "lastPurchaseDate"])
  dateField?: "createdAt" | "lastPurchaseDate";

  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;

  @IsOptional()
  @IsString()
  sortBy?: string;

  @IsOptional()
  @IsString()
  sortOrder?: "asc" | "desc";

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  page?: number;

  @IsOptional()
  @IsNumber()
  @Type(() => Number)
  limit?: number;

  @IsOptional()
  @IsString()
  @IsIn(["true", "false"])
  export?: string; // "true" activa el modo sin paginar; se parsea a bool en el service
}
