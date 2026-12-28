import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import {
  REPORT_GROUP_BY,
  ReportGroupBy,
} from "../cuiner-sales-report-grouping";
import {
  SALES_REPORT_FORMATS,
  SalesReportFormat,
} from "../cuiner-sales-report-export.service";

/** Códigos de Cuiner: numéricos con ceros a la izquierda (centro "02", proveedor "00009"). */
const CUINER_CODE = /^\d{1,10}$/;

// ─── Usuario (JWT) ──────────────────────────────────────────────────────────

export class UpdateCuinerConfigDto {
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @IsOptional()
  @IsIn(["DRY_RUN", "LIVE"])
  mode?: "DRY_RUN" | "LIVE";

  @IsOptional()
  @Matches(CUINER_CODE)
  centro?: string;

  @IsOptional()
  @Matches(CUINER_CODE)
  almacen?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Matches(CUINER_CODE)
  actUsuario?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  warehouseId?: string | null;

  /** Descontar las ventas del stock sin pulsar «Aplicar ventas». */
  @IsOptional()
  @IsBoolean()
  autoApplySales?: boolean;
}

export class SetSupplierMapDto {
  @IsString()
  supplierId!: string;

  @Matches(CUINER_CODE)
  codigo!: string;
}

export class SetProductMapDto {
  @IsString()
  productId!: string;

  @Matches(CUINER_CODE)
  articulo!: string;
}

export class SetDishMapDto {
  /** P plato, I ingrediente/modificador, M menú (el código depende del tipo). */
  @IsIn(["P", "I", "M"])
  tipo!: "P" | "I" | "M";

  @Matches(CUINER_CODE)
  producto!: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  recipeId?: string | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  productId?: string | null;

  /** Solo con productId: cuánto sale del artículo en cada venta. */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  servingMeasureId?: string | null;

  /** Plato que no descuenta stock (cabecera a 0 € con el tamaño en un modificador). */
  @IsOptional()
  @IsBoolean()
  noStock?: boolean;
}

export class SetDishMapsBulkDto {
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => SetDishMapDto)
  items!: SetDishMapDto[];
}

export class DishKeyDto {
  @IsIn(["P", "I", "M"])
  tipo!: "P" | "I" | "M";

  @Matches(CUINER_CODE)
  producto!: string;
}

export class DeleteDishMapsBulkDto {
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => DishKeyDto)
  items!: DishKeyDto[];
}

export class MenuShareKeyDto {
  @IsIn(["M", "P"])
  menuTipo!: "M" | "P";

  @Matches(CUINER_CODE)
  menuProducto!: string;

  @Matches(CUINER_CODE)
  producto!: string;
}

export class SetMenuShareDto extends MenuShareKeyDto {
  @IsString()
  recipeId!: string;

  /** Personas que comen de una ración de la receta. */
  @IsNumber()
  @Min(0.1)
  @Max(1000)
  people!: number;
}

export class CreateServingMeasureDto {
  @IsString()
  @MaxLength(60)
  name!: string;

  @IsNumber()
  @Min(0.0001)
  quantity!: number;

  @IsString()
  @MaxLength(10)
  unit!: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  keywords?: string[];
}

export class UpdateServingMeasureDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  name?: string;

  @IsOptional()
  @IsNumber()
  @Min(0.0001)
  quantity?: number;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  unit?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  keywords?: string[];
}

// ─── Conector (token) ───────────────────────────────────────────────────────

export class CatalogSupplierDto {
  @Matches(CUINER_CODE)
  codigo!: string;

  @IsString()
  @MaxLength(200)
  nombre!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  razon?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  cif?: string | null;

  @IsBoolean()
  baja!: boolean;
}

export class CatalogArticleDto {
  @Matches(CUINER_CODE)
  codigo!: string;

  @IsString()
  @MaxLength(200)
  descripcion!: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  manipulacion?: string | null;

  @IsOptional()
  @IsNumber()
  medida?: number | null;

  @IsBoolean()
  baja!: boolean;
}

export class CatalogArticleSupplierDto {
  @Matches(CUINER_CODE)
  articulo!: string;

  @Matches(CUINER_CODE)
  proveedor!: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  refProveedor?: string | null;

  @IsOptional()
  @IsDateString()
  ultFecha?: string | null;

  @IsOptional()
  @IsNumber()
  ultImporte?: number | null;

  @IsOptional()
  @IsNumber()
  ultIva?: number | null;

  @IsOptional()
  @IsNumber()
  ultUnPorCaja?: number | null;

  @IsOptional()
  @IsBoolean()
  ultImporteUC?: boolean | null;
}

/** PVP con IVA de cada tarifa de la carta del TPV. */
export class CatalogDishPricesDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100000)
  mesas?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100000)
  barra?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100000)
  terraza?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100000)
  domicilio?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100000)
  llevar?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100000)
  otra?: number | null;
}

export class CatalogDishDto {
  /** P plato, I ingrediente/modificador, M menú (el código depende del tipo). */
  @IsIn(["P", "I", "M"])
  tipo!: "P" | "I" | "M";

  @Matches(CUINER_CODE)
  producto!: string;

  @IsString()
  @MaxLength(200)
  nombre!: string;

  /** Ruta de familia de la carta («BEBIDAS ALCOHOL-LICORES-TUBO L»). */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  familia?: string | null;

  /** PVP con IVA por tarifa de la carta vigente. Un conector antiguo no lo envía. */
  @IsOptional()
  @ValidateNested()
  @Type(() => CatalogDishPricesDto)
  precios?: CatalogDishPricesDto;

  /** El precio es por kilo. */
  @IsOptional()
  @IsBoolean()
  peso?: boolean;

  /** Precio libre: se fija al cobrar. */
  @IsOptional()
  @IsBoolean()
  precioLibre?: boolean;

  /** Oculto en el TPV. */
  @IsOptional()
  @IsBoolean()
  ocultar?: boolean;

  /** false: el código ya no está en la carta vigente (solo quedan filas antiguas). */
  @IsOptional()
  @IsBoolean()
  enCarta?: boolean;
}

/** Lotes acotados: el conector trocea catálogos grandes (≈3.000 artículos). */
export class UploadCatalogDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => CatalogSupplierDto)
  suppliers?: CatalogSupplierDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => CatalogArticleDto)
  articles?: CatalogArticleDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => CatalogArticleSupplierDto)
  articleSuppliers?: CatalogArticleSupplierDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => CatalogDishDto)
  dishes?: CatalogDishDto[];
}

export class SaleLineDto {
  @IsInt()
  @Min(1)
  idVentasCab!: number;

  @IsInt()
  @Min(0)
  linea!: number;

  @IsDateString()
  fecha!: string;

  @IsString()
  @MaxLength(2)
  tipo!: string;

  @IsString()
  @MaxLength(20)
  producto!: string;

  @IsNumber()
  unidades!: number;

  @IsBoolean()
  anulada!: boolean;

  // Opcionales: un conector antiguo no los envía.
  @IsOptional()
  @IsNumber()
  base?: number;

  @IsOptional()
  @IsNumber()
  impuesto?: number;

  @IsOptional()
  @IsBoolean()
  invitacion?: boolean;
}

export class UploadSalesDto {
  /** Id_VentasCab más alto incluido en el lote: nuevo cursor. */
  @IsInt()
  @Min(0)
  cursor!: number;

  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => SaleLineDto)
  lines!: SaleLineDto[];
}

/** Lote del histórico: tickets anteriores al conector, de más nuevo a más viejo. */
export class UploadSalesHistoryDto {
  /** Id_VentasCab más bajo incluido en el lote: nuevo tope del histórico. */
  @IsInt()
  @Min(0)
  cursor!: number;

  /** No quedan tickets más antiguos en Cuiner. */
  @IsBoolean()
  done!: boolean;

  @IsArray()
  @ArrayMaxSize(5000)
  @ValidateNested({ each: true })
  @Type(() => SaleLineDto)
  lines!: SaleLineDto[];
}

export class BootstrapCursorDto {
  /** MAX(Id_VentasCab) actual en Cuiner: las ventas anteriores no se importan. */
  @IsInt()
  @Min(0)
  maxVentasCabId!: number;
}

export class ExportResultDto {
  @IsBoolean()
  ok!: boolean;

  /** true si se procesó en DRY_RUN (ROLLBACK, nada escrito en Cuiner). */
  @IsBoolean()
  simulated!: boolean;

  @IsOptional()
  @IsInt()
  idDocsCab?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  error?: string;
}

// ─── Informe de ventas ───────────────────────────────────────────────────────

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export class SalesReportQueryDto {
  @Matches(ISO_DAY)
  from!: string;

  @Matches(ISO_DAY)
  to!: string;

  @IsIn(REPORT_GROUP_BY)
  groupBy!: ReportGroupBy;

  /** 1-3 nivel de familia, 4 plato a plato. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(4)
  level!: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  family?: string;
}

export class SalesReportExportQueryDto extends SalesReportQueryDto {
  @IsIn(SALES_REPORT_FORMATS)
  format!: SalesReportFormat;
}

const HH_MM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Cabecera de un ticket (VentasCab) para Gestión. */
export class TicketHeaderDto {
  @IsInt()
  @Min(1)
  idVentasCab!: number;

  @IsDateString()
  fecha!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  mesa?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  comensales?: number;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  turno?: string;

  @IsOptional()
  @Matches(HH_MM)
  openedAt?: string;

  @IsOptional()
  @Matches(HH_MM)
  closedAt?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  camarero?: string;

  @IsOptional()
  @IsNumber()
  total?: number;

  @IsBoolean()
  invitacion!: boolean;

  @IsBoolean()
  consumoPersonal!: boolean;
}

/** Cobro de un ticket (VentasFormasDePago). */
export class TicketPaymentDto {
  @IsInt()
  @Min(1)
  idVentasCab!: number;

  @IsInt()
  @Min(0)
  linea!: number;

  @IsString()
  @MaxLength(40)
  formaPago!: string;

  @IsNumber()
  importe!: number;

  @IsBoolean()
  anulada!: boolean;
}

/** Camarero del TPV (PersonalLin): número y nombre. */
export class TicketWaiterDto {
  @IsString()
  @Matches(/^\d{1,6}$/)
  code!: string;

  @IsString()
  @MaxLength(60)
  name!: string;

  @IsBoolean()
  active!: boolean;
}

/** Lote de cabeceras y cobros: tickets con cursor previo < Id_VentasCab <= cursor. */
export class UploadTicketsDto {
  @IsInt()
  @Min(0)
  cursor!: number;

  @IsArray()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => TicketHeaderDto)
  tickets!: TicketHeaderDto[];

  @IsArray()
  @ArrayMaxSize(3000)
  @ValidateNested({ each: true })
  @Type(() => TicketPaymentDto)
  payments!: TicketPaymentDto[];

  /** Lista de camareros del centro (opcional: un conector antiguo no la manda). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => TicketWaiterDto)
  waiters?: TicketWaiterDto[];
}
