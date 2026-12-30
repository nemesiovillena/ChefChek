import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PrismaService } from "../../common/services/prisma.service";
import { roundMoney } from "../../common/utils/stock-valuation.util";
import { PortionLedgerService } from "../raciones/services/portion-ledger.service";
import { AddInventoryRecipeEntryDto } from "./dto/almacenes.dto";
import { lockOpenInventory } from "./inventory-count-entry.service";

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** Lo contado estos días en otro almacén se enseña para no contarlo dos veces. */
const ELSEWHERE_DAYS = 7;

const RECIPE_FIELDS = {
  id: true,
  name: true,
  portions: true,
  portionSize: true,
  totalYieldWeight: true,
  totalCost: true,
} as const;

interface CostedRecipe {
  portions: number;
  portionSize: number;
  totalYieldWeight: number | null;
  totalCost: number;
}

/** Coste de una ración, con todo lo que lleva la receta. */
export const portionCostOf = (r: CostedRecipe) =>
  r.portions > 0 ? r.totalCost / r.portions : r.totalCost;

/** Gramos de una ración; null si la receta no dice cuánto pesa lo elaborado. */
export const portionGramsOf = (r: CostedRecipe) =>
  r.totalYieldWeight && r.totalYieldWeight > 0 && r.portions > 0
    ? r.totalYieldWeight / r.portions
    : r.portionSize > 1
      ? r.portionSize
      : null;

interface RecipeEntry {
  id: string;
  recipeId: string;
  recipeName: string;
  portions: number | null;
  kilos: number | null;
  quantity: number;
  unitCost: number | null;
  userId: string;
  createdAt: Date;
}

/**
 * Platos elaborados en el inventario. Se cuentan por raciones (o por kilos, que
 * se pasan a raciones con el peso de la receta) y valen lo que cuesta hacerlos.
 * No tienen stock propio: suman valor al inventario, que queda fijo al cerrar.
 */
@Injectable()
export class InventoryRecipesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly portions: PortionLedgerService,
  ) {}

  /**
   * Los elaborados que toca enseñar en el recuento: los ya contados y, mientras
   * está abierto, los que se guardan en este almacén según su contador de platos
   * (aunque marque 0) y los que la última vez se contaron aquí.
   */
  async linesOf(
    tenantId: string,
    inventory: { id: string; warehouseId: string; status: string },
  ) {
    const open = inventory.status === "PENDING";
    const entries: RecipeEntry[] =
      await this.prisma.inventoryRecipeEntry.findMany({
        where: { tenantId, inventoryId: inventory.id },
        orderBy: { createdAt: "asc" },
      });
    const expected = open
      ? (
          await Promise.all([
            this.portions.recipesStoredIn(tenantId, inventory.warehouseId),
            this.lastCountedIn(tenantId, inventory.warehouseId),
          ])
        ).flat()
      : [];
    const ids = [...new Set([...entries.map((e) => e.recipeId), ...expected])];
    if (ids.length === 0) {
      return [];
    }
    const [recipes, users, counters] = await Promise.all([
      this.prisma.recipe.findMany({
        where: { tenantId, id: { in: ids } },
        select: RECIPE_FIELDS,
      }),
      this.prisma.user.findMany({
        where: { id: { in: [...new Set(entries.map((e) => e.userId))] } },
        select: { id: true, name: true },
      }),
      open
        ? this.portions.availableByRecipe(tenantId, ids)
        : new Map<string, number>(),
    ]);
    const recipeOf = new Map(recipes.map((r) => [r.id, r]));
    const nameOf = new Map(users.map((u) => [u.id, u.name]));

    return ids
      .flatMap((recipeId) => {
        const recipe = recipeOf.get(recipeId);
        const own = entries.filter((e) => e.recipeId === recipeId);
        // Esperada aquí pero ya borrada: no hay nada que contar.
        if (!recipe && own.length === 0) {
          return [];
        }
        const counted =
          own.length > 0
            ? round4(own.reduce((sum, e) => sum + e.quantity, 0))
            : null;
        // Abierto: coste de hoy. Cerrado: el que quedó guardado.
        const unitCost = open
          ? recipe
            ? portionCostOf(recipe)
            : 0
          : (own[0]?.unitCost ?? 0);
        return [
          {
            recipeId,
            recipeName: recipe?.name ?? own[0].recipeName,
            portionGrams: recipe ? portionGramsOf(recipe) : null,
            unitCost,
            // Lo que marca su contador, sumando todos los sitios.
            counterPortions: counters.get(recipeId) ?? null,
            counted,
            value: counted === null ? null : roundMoney(counted * unitCost),
            entries: own.map((e) => ({
              id: e.id,
              userName: nameOf.get(e.userId) ?? "Usuario borrado",
              portions: e.portions,
              kilos: e.kilos,
              quantity: e.quantity,
              createdAt: e.createdAt,
            })),
          },
        ];
      })
      .sort((a, b) => a.recipeName.localeCompare(b.recipeName, "es"));
  }

  /**
   * Todas las recetas que se pueden contar, con lo que ya se sabe de cada una:
   * su contador de platos, sus etiquetas sin retirar y si estos días se ha
   * contado en otro almacén.
   */
  async candidates(tenantId: string, inventoryId: string) {
    const inventory = await this.prisma.inventory.findFirst({
      where: { id: inventoryId, tenantId },
      select: { id: true },
    });
    if (!inventory) {
      throw new NotFoundException("Inventario no encontrado");
    }
    const since = new Date(Date.now() - ELSEWHERE_DAYS * 86_400_000);
    const [recipes, labels, others] = await Promise.all([
      this.prisma.recipe.findMany({
        where: { tenantId, isActive: true, isDrink: false, deletedAt: null },
        select: RECIPE_FIELDS,
        orderBy: { name: "asc" },
      }),
      this.prisma.foodLabel.groupBy({
        by: ["recipeId"],
        where: {
          tenantId,
          labelType: "ELABORATED",
          recipeId: { not: null },
          voidedAt: null,
          retiredAt: null,
        },
        _count: { _all: true },
        _sum: { portions: true },
      }),
      this.prisma.inventoryRecipeEntry.findMany({
        where: {
          tenantId,
          inventoryId: { not: inventoryId },
          inventory: {
            OR: [{ status: "PENDING" }, { completedAt: { gte: since } }],
          },
        },
        select: {
          recipeId: true,
          quantity: true,
          inventoryId: true,
          inventory: { select: { warehouse: { select: { name: true } } } },
        },
      }),
    ]);
    const counters = await this.portions.availableByRecipe(
      tenantId,
      recipes.map((r) => r.id),
    );
    const labelOf = new Map(labels.map((l) => [l.recipeId, l]));
    return recipes.map((r) => {
      const label = labelOf.get(r.id);
      const elsewhere = new Map<
        string,
        { warehouse: string; quantity: number }
      >();
      for (const e of others.filter((o) => o.recipeId === r.id)) {
        const seen = elsewhere.get(e.inventoryId);
        elsewhere.set(e.inventoryId, {
          warehouse: e.inventory.warehouse.name,
          quantity: round4((seen?.quantity ?? 0) + e.quantity),
        });
      }
      return {
        recipeId: r.id,
        recipeName: r.name,
        portionGrams: portionGramsOf(r),
        unitCost: portionCostOf(r),
        counterPortions: counters.get(r.id) ?? null,
        labels: label?._count._all ?? 0,
        labelPortions: label?._sum.portions ?? null,
        elsewhere: [...elsewhere.values()],
      };
    });
  }

  async addEntry(
    tenantId: string,
    userId: string,
    inventoryId: string,
    recipeId: string,
    dto: AddInventoryRecipeEntryDto,
  ) {
    const portions = dto.portions ?? null;
    const kilos = dto.kilos ?? null;
    if (portions === null && kilos === null) {
      throw new BadRequestException("Escribe cuánto has contado");
    }
    const recipe = await this.prisma.recipe.findFirst({
      where: { id: recipeId, tenantId, deletedAt: null },
      select: RECIPE_FIELDS,
    });
    if (!recipe) {
      throw new NotFoundException("Receta no encontrada");
    }
    const grams = portionGramsOf(recipe);
    if (kilos !== null && grams === null) {
      throw new BadRequestException(
        "La receta no dice cuánto pesa lo elaborado: cuéntala por raciones",
      );
    }
    const quantity = round4(
      (portions ?? 0) + (grams ? ((kilos ?? 0) * 1000) / grams : 0),
    );
    return this.prisma.$transaction(async (tx) => {
      await lockOpenInventory(tx, tenantId, inventoryId);
      const entry = await tx.inventoryRecipeEntry.create({
        data: {
          tenantId,
          inventoryId,
          recipeId,
          recipeName: recipe.name,
          portions,
          kilos,
          quantity,
          userId,
        },
      });
      return { entryId: entry.id, recipeId, quantity };
    });
  }

  async deleteEntry(tenantId: string, inventoryId: string, entryId: string) {
    return this.prisma.$transaction(async (tx) => {
      await lockOpenInventory(tx, tenantId, inventoryId);
      const { count } = await tx.inventoryRecipeEntry.deleteMany({
        where: { id: entryId, inventoryId, tenantId },
      });
      if (count === 0) {
        throw new NotFoundException("Recuento no encontrado");
      }
      return { success: true };
    });
  }

  /**
   * Al cerrar: guarda el coste por ración de cada elaborado contado, para que el
   * inventario siga valiendo lo mismo aunque luego cambien los precios.
   */
  async freezeCosts(
    tx: any,
    tenantId: string,
    inventoryId: string,
  ): Promise<{ counted: number; value: number }> {
    const entries: { recipeId: string; quantity: number }[] =
      await tx.inventoryRecipeEntry.findMany({
        where: { tenantId, inventoryId },
        select: { recipeId: true, quantity: true },
      });
    const ids = [...new Set(entries.map((e) => e.recipeId))];
    if (ids.length === 0) {
      return { counted: 0, value: 0 };
    }
    const recipes = await tx.recipe.findMany({
      where: { tenantId, id: { in: ids } },
      select: RECIPE_FIELDS,
    });
    let value = 0;
    for (const recipeId of ids) {
      const recipe = recipes.find((r: { id: string }) => r.id === recipeId);
      const unitCost = recipe ? portionCostOf(recipe) : 0;
      const quantity = round4(
        entries
          .filter((e) => e.recipeId === recipeId)
          .reduce((sum, e) => sum + e.quantity, 0),
      );
      value += roundMoney(quantity * unitCost);
      await tx.inventoryRecipeEntry.updateMany({
        where: { tenantId, inventoryId, recipeId },
        data: { unitCost },
      });
    }
    return { counted: ids.length, value: roundMoney(value) };
  }

  /** Recetas con existencias en el último inventario cerrado de este almacén. */
  private async lastCountedIn(
    tenantId: string,
    warehouseId: string,
  ): Promise<string[]> {
    const last = await this.prisma.inventory.findFirst({
      where: {
        tenantId,
        warehouseId,
        status: "COMPLETED",
        recipeEntries: { some: {} },
      },
      orderBy: { completedAt: "desc" },
      select: {
        recipeEntries: {
          where: { quantity: { gt: 0 } },
          select: { recipeId: true },
        },
      },
    });
    return [...new Set((last?.recipeEntries ?? []).map((e) => e.recipeId))];
  }
}
