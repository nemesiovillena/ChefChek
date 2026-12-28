import {
  IsString,
  IsOptional,
  IsNumber,
  IsInt,
  IsBoolean,
  IsArray,
  ArrayNotEmpty,
  ArrayMaxSize,
  Min,
  Max,
  IsNotEmpty,
  MinLength,
  MaxLength,
  IsPositive,
  IsIn,
  ValidateNested,
  Matches,
} from "class-validator";
import { Type } from "class-transformer";
import {
  STOCK_STATES,
  type StockState,
} from "../../../common/utils/stock-state.util";

// DTO para crear almacén
export class CreateWarehouseDto {
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  location?: string;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  capacity?: number;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  conservationZone?: string; // FROZEN, REFRIGERATED, DRY_GOODS, AMBIENT

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

// DTO para actualizar almacén
export class UpdateWarehouseDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  location?: string;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  capacity?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  conservationZone?: string;

  /** Las ventas descuentan primero de este almacén mientras tenga stock. */
  @IsOptional()
  @IsBoolean()
  sellFirst?: boolean;
}

// DTO para movimiento de stock
export class CreateStockMovementDto {
  @IsString()
  productId: string;

  @IsOptional()
  @IsString()
  warehouseId?: string;

  @IsString()
  @IsNotEmpty()
  type: string; // ENTRANCE, EXIT, ADJUSTMENT

  @IsNumber()
  quantity: number;

  @IsString()
  @IsNotEmpty()
  unit: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reference?: string; // Número de albarán, orden de compra, etc.

  // Sucio (RAW, por defecto) o limpio (CLEAN, solo si el artículo puede
  // guardarse limpio).
  @IsOptional()
  @IsIn(STOCK_STATES)
  state?: StockState;
}

// DTO para stock
export class StockDto {
  @IsString()
  productId: string;

  @IsOptional()
  @IsString()
  warehouseId?: string;

  @IsOptional()
  @IsNumber()
  quantity?: number;

  @IsOptional()
  @IsNumber()
  reservedStock?: number;

  @IsOptional()
  @IsNumber()
  minimumStock?: number;

  @IsOptional()
  @IsNumber()
  maximumStock?: number;

  @IsOptional()
  @IsNumber()
  reorderLevel?: number;

  // Sucio (RAW, por defecto) o limpio (CLEAN, solo si el artículo puede
  // guardarse limpio).
  @IsOptional()
  @IsIn(STOCK_STATES)
  state?: StockState;
}

// Inventario físico: ADJUST fija el stock del almacén a lo contado;
// DISTRIBUTE trae lo contado desde el almacén predeterminado (reparto inicial).
export type InventoryMode = "ADJUST" | "DISTRIBUTE";

export class CreateInventoryDto {
  @IsString()
  @IsNotEmpty()
  warehouseId: string;

  @IsOptional()
  @IsIn(["ADJUST", "DISTRIBUTE"])
  mode?: InventoryMode;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

// Cerrar un inventario
export class CompleteInventoryDto {
  /** Pone a 0 los artículos del almacén que nadie ha contado (solo en ajuste). */
  @IsOptional()
  @IsBoolean()
  zeroUncounted?: boolean;
}

// Un recuento de una persona: cajas del formato de compra y/o sueltas en la
// unidad de referencia. El total lo calcula el servidor.
export class AddInventoryCountEntryDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1_000_000)
  boxes?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1_000_000)
  loose?: number;

  /** Lo suelto se ha pesado ya limpio: se le suma la merma. */
  @IsOptional()
  @IsBoolean()
  looseClean?: boolean;

  /** Piezas ya porcionadas; necesitan `pieceWeight`. */
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1_000_000)
  pieces?: number;

  /** Peso limpio de cada pieza, en g (o ml). Queda guardado en el artículo. */
  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(1_000_000)
  pieceWeight?: number;

  /** Sucio (por defecto) o limpio. */
  @IsOptional()
  @IsIn(STOCK_STATES)
  state?: StockState;
}

// Un recuento de un plato elaborado: raciones y/o kilos ya hechos.
export class AddInventoryRecipeEntryDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1_000_000)
  portions?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1_000_000)
  kilos?: number;
}

// Código de barras del envase que se guarda en un artículo
export class SetProductBarcodeDto {
  @IsString()
  @MinLength(3)
  @MaxLength(64)
  @Matches(/^[\x21-\x7E]+$/, {
    message: "El código solo puede tener letras, números y signos",
  })
  barcode: string;
}

// Balda de un artículo en un almacén; null la quita
export class SetProductShelfDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(999)
  shelf: number | null;
}

// Dónde se guarda una categoría o un artículo; null lo quita
export type LeftoverStockAction = "MOVE" | "ZERO" | "KEEP";

export class MoveOutOfWarehouseDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  productIds: string[];

  /** Almacén donde van; null si aún no se sabe. */
  @IsOptional()
  @IsString()
  warehouseId?: string | null;

  /** Qué hacer si aquí figuran existencias. Sin elegir, se dejan. */
  @IsOptional()
  @IsIn(["MOVE", "ZERO", "KEEP"])
  leftover?: LeftoverStockAction;
}

export class SetStorageWarehouseDto {
  @IsOptional()
  @IsString()
  warehouseId: string | null;
}

// DTO para consulta de stock
export class StockQueryDto {
  @IsOptional()
  @IsString()
  warehouseId?: string;

  @IsOptional()
  @IsString()
  productId?: string;

  @IsOptional()
  @IsBoolean()
  includeLowStock?: boolean;

  @IsOptional()
  @IsBoolean()
  includeReserved?: boolean;
}

// DTO para traspasar stock de un almacén a otro
export class TransferStockDto {
  @IsString()
  @IsNotEmpty()
  productId: string;

  @IsString()
  @IsNotEmpty()
  fromWarehouseId: string;

  @IsString()
  @IsNotEmpty()
  toWarehouseId: string;

  @IsNumber()
  @IsPositive()
  quantity: number;

  @IsString()
  @IsNotEmpty()
  unit: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  // Sucio (RAW, por defecto) o limpio (CLEAN, solo si el artículo puede
  // guardarse limpio).
  @IsOptional()
  @IsIn(STOCK_STATES)
  state?: StockState;
}

export class ConfirmStockUnitRowDto {
  // Fila de stock (artículo en un almacén)
  @IsString()
  stockId: string;

  // Cantidad en la unidad de referencia del artículo
  @IsNumber()
  quantity: number;
}

export class ConfirmStockUnitsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ConfirmStockUnitRowDto)
  rows: ConfirmStockUnitRowDto[];
}
