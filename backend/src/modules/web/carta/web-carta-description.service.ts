import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PrismaService } from "../../../common/services/prisma.service";
import {
  AssistantCompletionError,
  AssistantCompletionService,
} from "../../ai-assistant/assistant-completion.service";
import { CUINER_POS_SOURCE } from "../../cuiner/cuiner-pos-product";
import {
  DescriptionCheck,
  DescriptionTone,
  checkDescription,
  descriptionPrompt,
} from "./web-carta-description-check.util";

const TIMEOUT_MS = 60_000;

export interface DescriptionSuggestion {
  /** Texto propuesto; null si la comprobación lo rechazó. */
  description: string | null;
  /** Motivo del rechazo, para mostrarlo al usuario. */
  rejected: string | null;
}

/**
 * Propone una descripción de un plato de la carta web a partir de su ficha
 * técnica (receta). No guarda nada: el restaurante la revisa y la guarda
 * desde la edición del plato.
 */
@Injectable()
export class WebCartaDescriptionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly completion: AssistantCompletionService,
  ) {}

  /**
   * Receta del plato: la propia, o la del plato del TPV enlazado (precio →
   * artículo de Cuiner → mapa de platos), igual que los alérgenos de la carta.
   */
  private async recipeIdOf(
    tenantId: string,
    dishId: string,
    ownRecipeId: string | null,
  ): Promise<string | null> {
    if (ownRecipeId) {
      return ownRecipeId;
    }
    const prices = await this.prisma.webDishPrice.findMany({
      where: { tenantId, webDishId: dishId, posProductId: { not: null } },
      select: { posProductId: true },
    });
    const posIds = prices.map((p) => p.posProductId as string);
    const products = posIds.length
      ? await this.prisma.posProduct.findMany({
          where: { tenantId, id: { in: posIds }, source: CUINER_POS_SOURCE },
          select: { type: true, code: true },
        })
      : [];
    if (products.length === 0) {
      return null;
    }
    const maps = await this.prisma.cuinerDishMap.findMany({
      where: {
        tenantId,
        OR: products.map((p) => ({ tipo: p.type, producto: p.code })),
        recipeId: { not: null },
      },
      select: { recipeId: true },
    });
    return maps[0]?.recipeId ?? null;
  }

  async suggest(
    tenantId: string,
    dishId: string,
    tone: DescriptionTone,
  ): Promise<DescriptionSuggestion> {
    const dish = await this.prisma.webDish.findFirst({
      where: { id: dishId, tenantId },
      select: {
        name: true,
        recipeId: true,
        category: { select: { name: true } },
      },
    });
    if (!dish) {
      throw new NotFoundException("Plato no encontrado.");
    }
    const recipeId = await this.recipeIdOf(tenantId, dishId, dish.recipeId);
    if (!recipeId) {
      throw new BadRequestException(
        "Este plato no tiene ficha técnica: no se puede generar la descripción.",
      );
    }

    const recipe = await this.prisma.recipe.findFirst({
      where: { id: recipeId, tenantId },
      select: {
        ingredients: { select: { product: { select: { name: true } } } },
      },
    });
    const ingredients = [
      ...new Set(
        (recipe?.ingredients ?? [])
          .map((i) => i.product.name.trim())
          .filter(Boolean),
      ),
    ];
    if (ingredients.length === 0) {
      throw new BadRequestException(
        "La ficha técnica de este plato no tiene ingredientes.",
      );
    }

    const { system, user } = descriptionPrompt({
      dishName: dish.name,
      sectionName: dish.category.name,
      ingredients,
      tone,
    });
    let content: string;
    try {
      const result = await this.completion.complete(
        tenantId,
        [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        { timeoutMs: TIMEOUT_MS, maxOutputTokens: 300 },
      );
      content = result.content ?? "";
    } catch (error) {
      if (error instanceof AssistantCompletionError) {
        throw new ServiceUnavailableException(error.message);
      }
      throw error;
    }

    const check: DescriptionCheck = checkDescription(content, ingredients);
    return { description: check.description, rejected: check.reason };
  }
}
