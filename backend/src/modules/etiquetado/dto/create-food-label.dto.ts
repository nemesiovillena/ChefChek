import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { Transform, Type } from "class-transformer";
import {
  LABEL_TYPES,
  STORAGE_CONDITIONS,
} from "../constants/storage-condition.constant";

/** Un ingrediente directo de la receta con el lote declarado al etiquetar. */
export class IngredientLotDto {
  @IsOptional()
  @IsString()
  productId?: string;

  @IsString()
  productName!: string;

  /** Id de un `Lot` registrado, si el usuario eligió uno. */
  @IsOptional()
  @IsString()
  lotId?: string;

  /** Nº de lote (texto libre / snapshot). "" o "SIN ESPECIFICAR" permitido. */
  @IsString()
  lotNumber!: string;

  @IsOptional()
  @IsNumber()
  quantityUsed?: number;

  @IsOptional()
  @IsString()
  unit?: string;
}

export class CreateFoodLabelDto {
  @IsIn(LABEL_TYPES as unknown as string[])
  labelType!: (typeof LABEL_TYPES)[number];

  /**
   * ELABORATED: receta de la que sale el plato. Si no se manda, es un plato
   * sin receta en el sistema y hacen falta `itemName` (y `allergens`).
   */
  @IsOptional()
  @IsString()
  recipeId?: string;

  /** ELABORATED sin receta: nombre del plato tal cual se imprime. */
  @IsOptional()
  @IsString()
  @MaxLength(120)
  itemName?: string;

  /** ELABORATED sin receta: alérgenos declarados (ids del catálogo). */
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(1, { each: true })
  allergens?: number[];

  /** Requerido si labelType === HANDLED. */
  @IsOptional()
  @IsString()
  productId?: string;

  /** HANDLED: `Lot` de proveedor del que sale el artículo manipulado. */
  @IsOptional()
  @IsString()
  sourceLotId?: string;

  /**
   * HANDLED sin lote: id de la línea de albarán confirmado de la que sale el
   * artículo. La etiqueta hereda proveedor y fecha de compra, y se imprime
   * "LOTE compra <fecha>" en vez de un nº de lote.
   */
  @IsOptional()
  @IsString()
  sourcePurchaseLineId?: string;

  /**
   * HANDLED: nº de lote en texto libre cuando no hay `Lot` registrado
   * (`sourceLotId`). Si se pasa `sourceLotId`, este campo se ignora y se toma
   * el del `Lot`.
   */
  @IsOptional()
  @IsString()
  lotNumber?: string;

  /** Vínculo opcional (sin picker en v1, aceptado a nivel de API). */
  @IsOptional()
  @IsString()
  productionOrderId?: string;

  /** Fecha/hora de elaboración o de manipulación. Por defecto: ahora. */
  @IsOptional()
  @IsISO8601()
  preparedAt?: string;

  /** HANDLED: caducidad original del fabricante. */
  @IsOptional()
  @IsISO8601()
  manufacturerExpiryDate?: string;

  /**
   * Consumo preferente explícito. Obligatorio solo si no hay días de vida útil
   * (ni en la entidad ni en el override) para poder calcularlo.
   */
  @IsOptional()
  @IsISO8601()
  useByDate?: string;

  /** Si se marca, se congela: `frozenAt` (por defecto ahora) y cálculo congelado. */
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === "string" ? value === "true" : value,
  )
  @IsBoolean()
  freeze?: boolean;

  @IsOptional()
  @IsISO8601()
  frozenAt?: string;

  // ── Overrides puntuales de conservación / vida útil ────────────────────
  @IsOptional()
  @IsIn(STORAGE_CONDITIONS as unknown as string[])
  storageCondition?: (typeof STORAGE_CONDITIONS)[number];

  @IsOptional()
  @IsNumber()
  storageTempMin?: number;

  @IsOptional()
  @IsNumber()
  storageTempMax?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  shelfLifeDays?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  shelfLifeFrozenDays?: number;

  // ── Contenido ─────────────────────────────────────────────────────────
  @IsOptional()
  @IsNumber()
  quantity?: number;

  @IsOptional()
  @IsString()
  quantityUnit?: string;

  @IsOptional()
  @IsNumber()
  portions?: number;

  /**
   * Con contador de platos: true si estas raciones ya se sumaron sin etiqueta
   * (a mano o en el TPV) y no deben contarse otra vez; false si son otras.
   */
  @IsOptional()
  @IsBoolean()
  portionsAlreadyCounted?: boolean;

  @IsOptional()
  @IsString()
  notes?: string;

  /**
   * Responsable real de la elaboración/manipulación (puede no ser quien tiene
   * la sesión abierta: dispositivo compartido en cocina). Si se manda, prima
   * sobre `responsibleName` y se resuelve al nombre actual de ese usuario.
   */
  @IsOptional()
  @IsString()
  responsibleUserId?: string;

  /** Responsable en texto libre (opción "Otro" cuando no está en Usuarios). */
  @IsOptional()
  @IsString()
  responsibleName?: string;

  /** Solo ELABORATED: lotes de los ingredientes directos. */
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => IngredientLotDto)
  ingredientLots?: IngredientLotDto[];
}
