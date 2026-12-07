import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";
import type { DashboardView, DashboardWidgetSlot } from "../dashboard-widgets";
import {
  DASHBOARD_TITLE_MAX_LENGTH,
  DASHBOARD_VIEWS,
  DASHBOARD_WIDGET_IDS,
} from "../dashboard-widgets";

/** Pantalla de un dispositivo: título y cards visibles, en orden. */
export class UpdateDashboardLayoutDto {
  @IsString()
  @MaxLength(DASHBOARD_TITLE_MAX_LENGTH)
  title: string;

  /** `{ id, cols (1-3), rows (1-2) }` en orden; el servicio valida cada una. */
  @IsArray()
  @ArrayMaxSize(DASHBOARD_WIDGET_IDS.length)
  widgets: DashboardWidgetSlot[];

  /** Sin indicar: rejilla de cards. */
  @IsOptional()
  @IsIn(DASHBOARD_VIEWS)
  view?: DashboardView;
}
