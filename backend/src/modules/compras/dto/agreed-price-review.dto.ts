import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsIn,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  ValidateIf,
  ValidateNested,
} from "class-validator";

export const AGREED_PRICE_ACTIONS = [
  "USE_CURRENT",
  "KEEP",
  "SET",
  "RESTORE",
] as const;
export type AgreedPriceAction = (typeof AGREED_PRICE_ACTIONS)[number];

export class AgreedPriceDecisionDto {
  @IsString()
  offerId: string;

  @IsIn(AGREED_PRICE_ACTIONS)
  action: AgreedPriceAction;

  /** Pactado por kg, litro o unidad (SET y RESTORE). */
  @ValidateIf((d) => d.action === "SET" || d.action === "RESTORE")
  @IsNumber()
  @IsPositive()
  agreedPrice?: number;

  /** Solo para deshacer: la marca de «repasado» que había antes. */
  @IsOptional()
  @IsNumber()
  agreedKeptAtPrice?: number | null;
}

export class ReviewAgreedPricesDto {
  @ArrayNotEmpty()
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => AgreedPriceDecisionDto)
  decisions: AgreedPriceDecisionDto[];
}
