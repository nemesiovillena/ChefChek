import { IsNumber, IsOptional, Max, Min } from "class-validator";

export class UpdateCostingConfigDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  targetCostPercentage?: number;

  @IsOptional()
  @IsNumber()
  @Min(0.1)
  @Max(100)
  theoreticalPriceMultiplier?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(100)
  priceChangeAlertPercentage?: number;
}

export interface CostingConfigResponse {
  targetCostPercentage: number;
  theoreticalPriceMultiplier: number;
  /** Los albaranes avisan cuando un precio cambia más de este %. */
  priceChangeAlertPercentage: number;
}
