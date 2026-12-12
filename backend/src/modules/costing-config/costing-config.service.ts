import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../common/services/prisma.service";
import {
  CostingConfigResponse,
  UpdateCostingConfigDto,
} from "./dto/costing-config.dto";

const TARGET_COST_PERCENTAGE_KEY = "RECIPE_TARGET_COST_PERCENTAGE";
const THEORETICAL_PRICE_MULTIPLIER_KEY = "RECIPE_THEORETICAL_PRICE_MULTIPLIER";
const PRICE_CHANGE_ALERT_PERCENTAGE_KEY = "PRICE_CHANGE_ALERT_PERCENTAGE";
const DEFAULT_TARGET_COST_PERCENTAGE = 30;
const DEFAULT_THEORETICAL_PRICE_MULTIPLIER = 4;
const DEFAULT_PRICE_CHANGE_ALERT_PERCENTAGE = 10;

@Injectable()
export class CostingConfigService {
  constructor(private readonly prisma: PrismaService) {}

  async getConfig(tenantId: string): Promise<CostingConfigResponse> {
    const rows = await this.prisma.configuration.findMany({
      where: {
        tenantId,
        key: {
          in: [
            TARGET_COST_PERCENTAGE_KEY,
            THEORETICAL_PRICE_MULTIPLIER_KEY,
            PRICE_CHANGE_ALERT_PERCENTAGE_KEY,
          ],
        },
      },
    });
    const targetCostPercentageRow = rows.find(
      (r) => r.key === TARGET_COST_PERCENTAGE_KEY,
    );
    const multiplierRow = rows.find(
      (r) => r.key === THEORETICAL_PRICE_MULTIPLIER_KEY,
    );
    const priceChangeAlertRow = rows.find(
      (r) => r.key === PRICE_CHANGE_ALERT_PERCENTAGE_KEY,
    );

    return {
      targetCostPercentage: targetCostPercentageRow
        ? Number(targetCostPercentageRow.value)
        : DEFAULT_TARGET_COST_PERCENTAGE,
      theoreticalPriceMultiplier: multiplierRow
        ? Number(multiplierRow.value)
        : DEFAULT_THEORETICAL_PRICE_MULTIPLIER,
      priceChangeAlertPercentage: priceChangeAlertRow
        ? Number(priceChangeAlertRow.value)
        : DEFAULT_PRICE_CHANGE_ALERT_PERCENTAGE,
    };
  }

  /** Acepta la transacción de quien llama para no abrir otra conexión dentro. */
  async getPriceChangeAlertPercentage(
    tenantId: string,
    client: PrismaService | Prisma.TransactionClient = this.prisma,
  ): Promise<number> {
    const row = await client.configuration.findUnique({
      where: {
        tenantId_key: { tenantId, key: PRICE_CHANGE_ALERT_PERCENTAGE_KEY },
      },
    });
    return row ? Number(row.value) : DEFAULT_PRICE_CHANGE_ALERT_PERCENTAGE;
  }

  async updateConfig(
    tenantId: string,
    dto: UpdateCostingConfigDto,
    userId: string,
  ): Promise<CostingConfigResponse> {
    if (dto.targetCostPercentage !== undefined) {
      await this.prisma.configuration.upsert({
        where: {
          tenantId_key: { tenantId, key: TARGET_COST_PERCENTAGE_KEY },
        },
        create: {
          tenantId,
          key: TARGET_COST_PERCENTAGE_KEY,
          value: String(dto.targetCostPercentage),
          category: "COSTING",
          description:
            "Coste objetivo máximo (%) aplicado por defecto a las recetas",
          updatedBy: userId,
        },
        update: {
          value: String(dto.targetCostPercentage),
          updatedBy: userId,
        },
      });
    }

    if (dto.theoreticalPriceMultiplier !== undefined) {
      await this.prisma.configuration.upsert({
        where: {
          tenantId_key: { tenantId, key: THEORETICAL_PRICE_MULTIPLIER_KEY },
        },
        create: {
          tenantId,
          key: THEORETICAL_PRICE_MULTIPLIER_KEY,
          value: String(dto.theoreticalPriceMultiplier),
          category: "COSTING",
          description:
            "Multiplicador aplicado al coste por ración para calcular el PVP teórico",
          updatedBy: userId,
        },
        update: {
          value: String(dto.theoreticalPriceMultiplier),
          updatedBy: userId,
        },
      });
    }

    if (dto.priceChangeAlertPercentage !== undefined) {
      const value = String(dto.priceChangeAlertPercentage);
      await this.prisma.configuration.upsert({
        where: {
          tenantId_key: { tenantId, key: PRICE_CHANGE_ALERT_PERCENTAGE_KEY },
        },
        create: {
          tenantId,
          key: PRICE_CHANGE_ALERT_PERCENTAGE_KEY,
          value,
          category: "COSTING",
          description:
            "Cambio de precio (%) a partir del cual avisan los albaranes",
          updatedBy: userId,
        },
        update: { value, updatedBy: userId },
      });
    }

    return this.getConfig(tenantId);
  }
}
