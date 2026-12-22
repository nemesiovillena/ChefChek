import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from "@nestjs/common";
import { Cron } from "@nestjs/schedule";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../common/services/prisma.service";
import {
  calculateNetPrice,
  calculateProductCostPerUnit,
  calculateSubRecipeCost,
  wasteYieldFactor,
} from "../../common/utils/product-costing.util";
import { CostingConfigService } from "../costing-config/costing-config.service";
import { CreateRecipeDto } from "./dto/create-recipe.dto";
import { RecipesQueryDto } from "./dto/recipes-query.dto";
import {
  computeLiveCosts,
  costPerYieldUnit,
  LiveCost,
  LiveCostProduct,
  LiveCostRecipe,
} from "./recipe-live-cost";
import {
  RecipeInitialLetter,
  RECIPE_INITIAL_LETTERS,
  recipeInitialLetter,
  recipeNameStartsWithWhere,
} from "./recipe-initial-letter";
import {
  RecipeResponse,
  IngredientResponse,
  SubRecipeResponse,
  RecipeCostBreakdown,
  RecipeCostResponse,
  RecipePricing,
} from "./dto/recipe-response.dto";

// IVA hostelería (ES) fijo al 10%: PVP sin IVA = PVP con IVA / 1.10
const RECIPE_VAT_RATE = 0.1;

function deriveSellingPriceFromVat(
  sellingPriceWithVat: number | null | undefined,
): number | null | undefined {
  if (sellingPriceWithVat === null) {
    return null;
  }
  if (sellingPriceWithVat === undefined) {
    return undefined;
  }
  return Math.round((sellingPriceWithVat / (1 + RECIPE_VAT_RATE)) * 100) / 100;
}

/** Roles que ven también las recetas desactivadas en el listado. */
const INACTIVE_RECIPE_VIEWER_ROLES = ["ADMIN", "OWNER"];
/** Quienes enlazan platos de Cuiner: ven las desactivadas solo en ese selector. */
const INACTIVE_RECIPE_OPTION_ROLES = [
  ...INACTIVE_RECIPE_VIEWER_ROLES,
  "USER_CUINER",
];

@Injectable()
export class RecipesService {
  private readonly logger = new Logger(RecipesService.name);

  constructor(
    private prisma: PrismaService,
    private costingConfigService: CostingConfigService,
  ) {}

  // ─── Detección advisory de duplicados por nombre ────────────────
  // Normaliza acentos (español) para comparar Paella = Paëlla = PAELLA.
  // Advisory-only: NO bloquea create/update/duplicate; solo alimenta el
  // aviso de la UI. Ambos lados se pasan por lower() antes de mapear acentos,
  // por eso solo hace falta el set de acentos en minúscula (16 = 16).
  private static readonly ACCENTS_FROM = "áàäéèëíïóòöúùüñç";
  private static readonly ACCENTS_TO = "aaaeeeiiooouuunc";

  async findNameMatches(
    tenantId: string,
    name: string,
    excludeId?: string,
  ): Promise<
    { id: string; name: string; isActive: boolean; isDrink: boolean }[]
  > {
    const trimmed = (name ?? "").trim();
    if (trimmed.length < 2) {
      return [];
    }

    // Matching "exacto + contiene" (accent-insensitive): avisa no solo si el
    // nombre es idéntico, sino si lo escrito está contenido en uno existente o
    // viceversa. NO detecta typos. Se normaliza una sola vez (CTE + subquery).
    const matches = await this.prisma.$queryRaw<
      { id: string; name: string; isActive: boolean; isDrink: boolean }[]
    >(Prisma.sql`
      WITH norm AS (
        SELECT translate(lower(trim(${trimmed})), ${RecipesService.ACCENTS_FROM}, ${RecipesService.ACCENTS_TO}) AS input
      )
      SELECT q.id, q.name, q."isActive", q."isDrink"
      FROM (
        SELECT r.id, r.name, r."isActive", r."isDrink",
               translate(lower(trim(r.name)), ${RecipesService.ACCENTS_FROM}, ${RecipesService.ACCENTS_TO}) AS pn
        FROM recipes r
        WHERE r."tenantId" = ${tenantId}
          AND r."deletedAt" IS NULL
          ${excludeId ? Prisma.sql`AND r.id <> ${excludeId}` : Prisma.empty}
          ${
            excludeId
              ? Prisma.sql`AND NOT EXISTS (
                  SELECT 1 FROM recipe_duplicate_dismissals d
                  WHERE d."tenantId" = ${tenantId}
                    AND d."recipeId" = ${excludeId}
                    AND d."dismissedRecipeId" = r.id
                )`
              : Prisma.empty
          }
      ) q
      CROSS JOIN norm
      WHERE strpos(q.pn, norm.input) > 0
         OR strpos(norm.input, q.pn) > 0
      ORDER BY (q.pn = norm.input) DESC, LENGTH(q.name), q.name
      LIMIT 5
    `);
    return matches;
  }

  // Guarda el descarte en ambos sentidos: al editar cualquiera de las dos
  // recetas, el aviso de duplicado ya no debe mostrar a la otra.
  async dismissDuplicate(
    tenantId: string,
    recipeId: string,
    dismissedRecipeId: string,
  ): Promise<void> {
    if (recipeId === dismissedRecipeId) {
      return;
    }
    await this.prisma.$transaction([
      this.prisma.recipeDuplicateDismissal.upsert({
        where: {
          tenantId_recipeId_dismissedRecipeId: {
            tenantId,
            recipeId,
            dismissedRecipeId,
          },
        },
        create: { tenantId, recipeId, dismissedRecipeId },
        update: {},
      }),
      this.prisma.recipeDuplicateDismissal.upsert({
        where: {
          tenantId_recipeId_dismissedRecipeId: {
            tenantId,
            recipeId: dismissedRecipeId,
            dismissedRecipeId: recipeId,
          },
        },
        create: {
          tenantId,
          recipeId: dismissedRecipeId,
          dismissedRecipeId: recipeId,
        },
        update: {},
      }),
    ]);
  }

  async create(
    tenantId: string,
    createRecipeDto: CreateRecipeDto,
    // `id` permite reservar el identificador antes de crear, para que quien
    // llama pueda comprobar después si la receta llegó a existir.
    opts: { id?: string } = {},
  ): Promise<RecipeResponse> {
    const {
      name,
      description,
      elaboration,
      imageUrl,
      notes = null,
      sourceUrl = null,
      isActive = true,
      isDrink = false,
      portions = 1,
      portionSize = 1,
      totalYieldWeight,
      preparationTimeMinutes = null,
      cookingTimeMinutes = null,
      ingredients = [],
      subRecipes = [],
      isPublic = false,
      categoryIds = [],
      allergens = [],
      sellingPriceWithVat,
      shelfLifeDays = null,
      shelfLifeFrozenDays = null,
      storageCondition = null,
      storageTempMin = null,
      storageTempMax = null,
    } = createRecipeDto;
    const sellingPrice = deriveSellingPriceFromVat(sellingPriceWithVat);
    const yield_ = this.resolveYield({
      portions,
      portionSize,
      totalYieldWeight,
    });

    // Validar que elaboration, si viene, sea JSON válido (pasos estructurados)
    let parsedElaboration;
    if (elaboration !== undefined && elaboration !== null) {
      try {
        parsedElaboration = JSON.parse(elaboration);
      } catch (error) {
        throw new BadRequestException("Elaboration must be valid JSON");
      }
    }

    await this.applyIngredientWasteToProducts(tenantId, ingredients);

    // Calcular costos iniciales
    const costBreakdown = await this.calculateCost(
      tenantId,
      ingredients,
      subRecipes,
      yield_.portions,
      yield_.portionSize,
    );

    // Crear receta
    const recipe = await this.prisma.recipe.create({
      data: {
        ...(opts.id ? { id: opts.id } : {}),
        tenantId,
        name,
        description,
        elaboration:
          parsedElaboration !== undefined
            ? JSON.stringify(parsedElaboration)
            : null,
        imageUrl,
        notes,
        sourceUrl,
        isActive,
        isDrink,
        portions: yield_.portions,
        portionSize: yield_.portionSize,
        totalYieldWeight: yield_.totalYieldWeight,
        preparationTimeMinutes,
        cookingTimeMinutes,
        shelfLifeDays,
        shelfLifeFrozenDays,
        storageCondition,
        storageTempMin,
        storageTempMax,
        totalCost: costBreakdown.totalCost,
        totalCostPerUnit: costBreakdown.costPerUnit,
        sellingPriceWithVat,
        sellingPrice,
        version: 1,
        isPublic,
        allergens,
        ingredients: {
          create: ingredients.map((ing) => ({
            productId: ing.productId,
            quantity: ing.quantity,
            unit: ing.unit,
            note: ing.note,
          })),
        },
        subRecipes:
          subRecipes.length > 0
            ? {
                create: subRecipes.map((sub) => ({
                  subRecipeId: sub.subRecipeId,
                  quantity: sub.quantity,
                  unit: sub.unit,
                  note: sub.note,
                })),
              }
            : undefined,
        categories:
          categoryIds.length > 0
            ? {
                create: categoryIds.map((categoryId) => ({
                  categoryId,
                })),
              }
            : undefined,
      },
      include: this.recipeInclude,
    });

    return this.formatRecipeResponse(recipe);
  }

  /**
   * Filtros comunes del listado (pestaña, activas según rol, búsqueda y
   * categoría). Sin la letra: la comparten `findAll` y `findInitials`.
   */
  private buildListWhere(
    tenantId: string,
    query: RecipesQueryDto | undefined,
    role: string | undefined,
    canViewDrinks: boolean,
  ): any {
    const { search, category, kind = "food" } = query ?? {};

    const where: any = {
      tenantId,
      // Pestañas Comida / Bebidas. Sin la sección `recipes.drinks` el rol solo
      // ve comida aunque pida bebidas.
      isDrink: canViewDrinks && kind === "drink",
      // Recetas desactivadas (toggle isActive): solo ADMIN y OWNER las ven en
      // el listado. Para USER/VIEWER no existen — su reactivación queda en
      // manos de quien administra. A ellos no se les filtra porque si no, al
      // desactivar una receta (o al pasar una captura con ingredientes
      // pendientes, que nace inactiva) desaparecería de su lista y no podrían
      // reactivarla.
      ...(!INACTIVE_RECIPE_VIEWER_ROLES.includes(role ?? "") && {
        isActive: true,
      }),
      ...(search && {
        OR: [
          { name: { contains: search, mode: "insensitive" as const } },
          {
            description: {
              contains: search,
              mode: "insensitive" as const,
            },
          },
        ],
      }),
    };

    if (category) {
      where.categories = {
        some: {
          categoryId: category,
        },
      };
    }

    return where;
  }

  /**
   * Letras del abecedario con al menos una receta bajo los filtros actuales
   * (sin contar la letra elegida). El abecedario atenúa el resto.
   */
  async findInitials(
    tenantId: string,
    query?: RecipesQueryDto,
    role?: string,
    canViewDrinks = true,
  ): Promise<RecipeInitialLetter[]> {
    const recipes = await this.prisma.recipe.findMany({
      where: this.buildListWhere(tenantId, query, role, canViewDrinks),
      select: { name: true },
    });
    const present = new Set(recipes.map((r) => recipeInitialLetter(r.name)));
    return RECIPE_INITIAL_LETTERS.filter((l) => present.has(l));
  }

  async findAll(
    tenantId: string,
    query?: RecipesQueryDto,
    includeCost = true,
    role?: string,
    canViewDrinks = true,
  ): Promise<{
    data: RecipeResponse[];
    meta: { total: number; page: number; limit: number; totalPages: number };
  }> {
    const {
      letter,
      sortBy = "name",
      sortOrder = "asc",
      page = 1,
      limit = 20,
    } = query ?? {};

    const where = this.buildListWhere(tenantId, query, role, canViewDrinks);
    if (letter) {
      // AND: `search` ya ocupa el OR de nivel superior.
      where.AND = [recipeNameStartsWithWhere(letter)];
    }

    const skip = (page - 1) * limit;

    // Nota: "category" (nombre de la primera categoría alfabéticamente) y
    // "costPerUnit" son calculados en cliente/formatRecipeResponse, no
    // columnas — no se ofrecen como sortBy aquí (allowlist = name/createdAt).
    const [recipes, total] = await Promise.all([
      this.prisma.recipe.findMany({
        where,
        include: this.recipeInclude,
        orderBy: { [sortBy]: sortOrder },
        skip,
        take: limit,
      }),
      this.prisma.recipe.count({ where }),
    ]);

    // Una sola carga del coste de hoy de todas las sub-recetas de la página.
    const subIds = recipes.flatMap((r: any) =>
      (r.subRecipes ?? []).map((sub: any) => sub.subRecipeId),
    );
    const subCosts =
      includeCost && subIds.length > 0
        ? await this.liveCosts(tenantId, subIds)
        : new Map<string, LiveCost>();
    const [formatted, cuinerDishes] = await Promise.all([
      Promise.all(
        recipes.map((recipe) =>
          this.formatRecipeResponse(recipe, includeCost, subCosts),
        ),
      ),
      this.cuinerDishesByRecipe(
        tenantId,
        recipes.map((r) => r.id),
      ),
    ]);
    const data = formatted.map((r) => ({
      ...r,
      cuinerDishes: cuinerDishes.get(r.id) ?? [],
    }));

    return {
      data,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  /**
   * Platos de Cuiner (TPV) enlazados a cada receta de la página: el chivato
   * «enlazada a Cuiner» del listado. Dos consultas por página, sin N+1.
   */
  private async cuinerDishesByRecipe(
    tenantId: string,
    recipeIds: string[],
  ): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>();
    if (recipeIds.length === 0) {
      return result;
    }
    const maps = await this.prisma.cuinerDishMap.findMany({
      where: { tenantId, recipeId: { in: recipeIds } },
      select: { recipeId: true, tipo: true, producto: true },
    });
    if (maps.length === 0) {
      return result;
    }
    const dishes = await this.prisma.cuinerDish.findMany({
      where: {
        tenantId,
        OR: maps.map((m) => ({ tipo: m.tipo, producto: m.producto })),
      },
      select: { tipo: true, producto: true, nombre: true },
    });
    const nameOf = new Map(
      dishes.map((d) => [`${d.tipo}-${d.producto}`, d.nombre]),
    );
    for (const m of maps) {
      if (!m.recipeId) {
        continue;
      }
      const name = nameOf.get(`${m.tipo}-${m.producto}`) ?? m.producto;
      result.set(m.recipeId, [...(result.get(m.recipeId) ?? []), name]);
    }
    return result;
  }

  /**
   * Listado ligero (id+nombre) sin paginar, para pickers (combobox de
   * sub-recetas) — separado de findAll() porque ese ahora pagina y un
   * picker necesita poder elegir entre TODAS las recetas activas, no solo
   * la página visible del listado principal.
   *
   * `inactiveForRole`: el selector que admite desactivadas (enlace de platos
   * de Cuiner) pasa el rol; solo quien puede verlas las recibe, con `isActive`
   * para marcarlas. El resto de pickers siguen viendo solo las activas.
   */
  async findAllOptions(
    tenantId: string,
    includeCost = true,
    canViewDrinks = true,
    inactiveForRole?: string,
  ): Promise<
    {
      id: string;
      name: string;
      pricePerKgOrL: number | null;
      isActive?: boolean;
    }[]
  > {
    const withInactive = INACTIVE_RECIPE_OPTION_ROLES.includes(
      inactiveForRole ?? "",
    );
    const recipes = await this.prisma.recipe.findMany({
      // Las bebidas pueden ser sub-receta de un plato (café en el tiramisú),
      // pero solo las ofrece el selector a quien puede verlas.
      where: {
        tenantId,
        ...(!withInactive && { isActive: true }),
        ...(!canViewDrinks && { isDrink: false }),
      },
      select: {
        id: true,
        name: true,
        isActive: true,
        totalCostPerUnit: true,
        portions: true,
        portionSize: true,
        totalYieldWeight: true,
      },
      orderBy: { name: "asc" },
    });

    const live = includeCost
      ? await this.liveCosts(
          tenantId,
          recipes.map((r) => r.id),
        )
      : new Map<string, LiveCost>();
    return recipes.map((r) => {
      const hasValidYield =
        (r.totalYieldWeight ?? r.portions * r.portionSize) > 0;
      const perUnit = live.get(r.id)?.totalCostPerUnit ?? r.totalCostPerUnit;
      return {
        id: r.id,
        name: r.name,
        // Coste de hoy por unidad de rendimiento (€/g o €/ml) × 1000. kg y L
        // se tratan como equivalentes a g/ml (densidad=1), igual que en el
        // cálculo de coste de sub-recetas.
        pricePerKgOrL:
          includeCost && hasValidYield
            ? Math.round(perUnit * 1000 * 100) / 100
            : null,
        ...(withInactive && { isActive: r.isActive }),
      };
    });
  }

  async findOne(
    tenantId: string,
    id: string,
    includeCost = true,
    canViewDrinks = true,
  ): Promise<RecipeResponse> {
    const recipe = await this.prisma.recipe.findFirst({
      // Una bebida no se abre sin `recipes.drinks` (404, como si no existiera).
      // Dentro de un plato que la usa como sub-receta se sigue viendo.
      where: { id, tenantId, ...(!canViewDrinks && { isDrink: false }) },
      include: {
        ingredients: {
          include: {
            product: true,
          },
        },
        subRecipes: {
          include: {
            subRecipe: {
              include: {
                ingredients: {
                  include: {
                    product: true,
                  },
                },
                subRecipes: {
                  include: {
                    subRecipe: true,
                  },
                },
                categories: {
                  include: {
                    category: true,
                  },
                },
              },
            },
          },
        },
        categories: {
          include: {
            category: true,
          },
        },
      },
    });

    if (!recipe) {
      throw new NotFoundException(`Recipe with ID ${id} not found`);
    }

    return this.formatRecipeResponse(recipe, includeCost);
  }

  async update(
    tenantId: string,
    id: string,
    updateRecipeDto: Partial<CreateRecipeDto>,
  ): Promise<RecipeResponse> {
    const recipe = await this.prisma.recipe.findFirst({
      where: { id, tenantId },
      include: {
        ingredients: true,
        subRecipes: true,
      },
    });

    if (!recipe) {
      throw new NotFoundException(`Recipe with ID ${id} not found`);
    }

    // Crear nueva versión si hay cambios significativos
    let version = recipe.version;
    let parentVersion = recipe.parentVersion;

    if (
      updateRecipeDto.name ||
      updateRecipeDto.ingredients ||
      updateRecipeDto.subRecipes
    ) {
      version += 1;
      parentVersion = recipe.id;

      // Crear versión anterior como snapshot
      await this.createVersionSnapshot(recipe.id);
    }

    const {
      name = recipe.name,
      description = recipe.description,
      elaboration = recipe.elaboration,
      imageUrl = recipe.imageUrl,
      // Sin valor en la petición se conservan: un guardado que no las envíe
      // no debe borrar los ingredientes pendientes que guardan las notas.
      notes = recipe.notes,
      sourceUrl = recipe.sourceUrl,
      portions = recipe.portions,
      portionSize = recipe.portionSize,
      preparationTimeMinutes = recipe.preparationTimeMinutes,
      cookingTimeMinutes = recipe.cookingTimeMinutes,
      ingredients,
      subRecipes,
      isPublic = recipe.isPublic,
      categoryIds,
      allergens = recipe.allergens,
      isActive = recipe.isActive,
      isDrink = recipe.isDrink,
      sellingPriceWithVat = recipe.sellingPriceWithVat,
      shelfLifeDays = recipe.shelfLifeDays,
      shelfLifeFrozenDays = recipe.shelfLifeFrozenDays,
      storageCondition = recipe.storageCondition,
      storageTempMin = recipe.storageTempMin,
      storageTempMax = recipe.storageTempMax,
    } = updateRecipeDto;
    const sellingPrice = deriveSellingPriceFromVat(sellingPriceWithVat);

    // El cuerpo del PATCH no pasa por las validaciones de CreateRecipeDto:
    // la fuente se muestra como enlace, así que solo se admite http(s).
    if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) {
      throw new BadRequestException("sourceUrl must be an http(s) URL");
    }
    if (notes && notes.length > 5000) {
      throw new BadRequestException("notes must be at most 5000 characters");
    }

    // Rendimiento: el frontend envía portions + totalYieldWeight ya reconciliados.
    // - totalYieldWeight explícito → es el ancla (portionSize = total / portions).
    // - portions y/o portionSize sin ancla (cliente API) → el peso total se recalcula
    //   desde portions × portionSize, conservando el peso ración indicado/actual.
    // - nada de rendimiento tocado → se conservan los valores actuales.
    const yieldAnchorProvided =
      updateRecipeDto.totalYieldWeight !== undefined &&
      updateRecipeDto.totalYieldWeight !== null;
    const yieldFieldsTouched =
      updateRecipeDto.portionSize !== undefined ||
      updateRecipeDto.portions !== undefined;
    const effectiveTotalYieldWeight = yieldAnchorProvided
      ? updateRecipeDto.totalYieldWeight
      : yieldFieldsTouched
        ? null
        : recipe.totalYieldWeight;
    const yield_ = this.resolveYield({
      portions,
      portionSize,
      totalYieldWeight: effectiveTotalYieldWeight,
    });

    // Validar y parsear elaboration si se actualiza
    if (
      elaboration !== undefined &&
      elaboration !== null &&
      elaboration !== recipe.elaboration
    ) {
      try {
        JSON.parse(elaboration);
      } catch (error) {
        throw new BadRequestException("Elaboration must be valid JSON");
      }
    }

    if (ingredients) {
      await this.applyIngredientWasteToProducts(tenantId, ingredients);
    }

    // Recalcular costos si hay cambios en ingredientes
    // Siempre con los precios de hoy: guardar deja el coste al día aunque
    // no cambien las líneas (los precios de compra sí pueden haber cambiado).
    const { totalCost } = await this.calculateCost(
      tenantId,
      ingredients || recipe.ingredients,
      subRecipes || recipe.subRecipes,
      yield_.portions,
      yield_.portionSize,
    );

    // El costo por unidad de rendimiento depende de porciones y tamaño,
    // así que se recalcula siempre a partir del costo total vigente
    const totalCostPerUnit = this.computeCostPerYieldUnit(
      totalCost,
      yield_.portions,
      yield_.portionSize,
    );

    const updatedRecipe = await this.prisma.recipe.update({
      where: { id },
      data: {
        name,
        description,
        elaboration,
        imageUrl,
        notes,
        sourceUrl,
        portions: yield_.portions,
        portionSize: yield_.portionSize,
        totalYieldWeight: yield_.totalYieldWeight,
        preparationTimeMinutes,
        cookingTimeMinutes,
        shelfLifeDays,
        shelfLifeFrozenDays,
        storageCondition,
        storageTempMin,
        storageTempMax,
        totalCost,
        totalCostPerUnit,
        version,
        parentVersion,
        isPublic,
        allergens,
        isActive,
        isDrink,
        sellingPriceWithVat,
        sellingPrice,
      },
      include: {
        ingredients: {
          include: {
            product: true,
          },
        },
        subRecipes: {
          include: {
            subRecipe: true,
          },
        },
      },
    });

    // Actualizar ingredientes y sub-recetas si se proporcionan
    if (ingredients) {
      await this.prisma.recipeIngredient.deleteMany({
        where: { recipeId: id },
      });
      await this.prisma.recipeIngredient.createMany({
        data: ingredients.map((ing) => ({
          recipeId: id,
          productId: ing.productId,
          quantity: ing.quantity,
          unit: ing.unit,
          note: ing.note,
        })),
      });
    }

    if (subRecipes) {
      await this.prisma.recipeSubRecipe.deleteMany({
        where: { parentRecipeId: id },
      });
      await this.prisma.recipeSubRecipe.createMany({
        data: subRecipes.map((sub) => ({
          parentRecipeId: id,
          subRecipeId: sub.subRecipeId,
          quantity: sub.quantity,
          unit: sub.unit,
          note: sub.note,
        })),
      });
    }

    if (categoryIds) {
      await this.prisma.recipeCategory.deleteMany({
        where: { recipeId: id },
      });
      if (categoryIds.length > 0) {
        await this.prisma.recipeCategory.createMany({
          data: categoryIds.map((categoryId) => ({
            recipeId: id,
            categoryId,
          })),
        });
      }
    }

    // Recargar con relaciones actualizadas
    const finalRecipe = await this.prisma.recipe.findUnique({
      where: { id },
      include: this.recipeInclude,
    });

    return this.formatRecipeResponse(finalRecipe);
  }

  async remove(tenantId: string, id: string): Promise<void> {
    // La existencia se comprueba solo por id+tenant; el ext de soft-delete ya
    // añade deletedAt: null. NO filtrar por isActive: las recetas desactivadas
    // (toggle propio de la UI) también deben poder eliminarse definitivamente.
    const recipe = await this.prisma.recipe.findFirst({
      where: { id, tenantId },
    });

    if (!recipe) {
      throw new NotFoundException(`Recipe with ID ${id} not found`);
    }

    // Soft-delete real (deletedAt) vía la extensión de Prisma: elimina la
    // receta de todos los listados, igual que productos/albaranes/categorías.
    // No basta con isActive:false (es un toggle aparte y no la oculta).
    await this.prisma.recipe.delete({
      where: { id },
    });
  }

  async duplicate(
    tenantId: string,
    id: string,
    newName?: string,
    canViewDrinks = true,
  ): Promise<RecipeResponse> {
    const originalRecipe = await this.findOne(
      tenantId,
      id,
      true,
      canViewDrinks,
    );
    // La respuesta de findOne une los alérgenos guardados con los derivados de
    // los ingredientes. Se copia solo lo guardado: si no, el alérgeno de un
    // ingrediente que se cambie en la copia quedaría fijado como manual. El PVP
    // se lee aquí porque no depende de los cálculos de la respuesta.
    const stored = await this.prisma.recipe.findFirst({
      where: { id, tenantId },
      select: { allergens: true, sellingPriceWithVat: true },
    });
    const trimmedName = typeof newName === "string" ? newName.trim() : "";

    const duplicatedRecipe = await this.create(tenantId, {
      name: trimmedName || `${originalRecipe.name} (Copia)`,
      description: originalRecipe.description,
      elaboration: originalRecipe.elaboration,
      imageUrl: originalRecipe.imageUrl,
      notes: originalRecipe.notes,
      sourceUrl: originalRecipe.sourceUrl,
      // Con ingredientes pendientes la copia está tan incompleta como el
      // original: nace inactiva, igual que al pasar una captura.
      isActive: originalRecipe.notes ? false : undefined,
      isDrink: originalRecipe.isDrink,
      portions: originalRecipe.portions,
      portionSize: originalRecipe.portionSize,
      totalYieldWeight: originalRecipe.totalYieldWeight ?? undefined,
      preparationTimeMinutes:
        originalRecipe.preparationTimeMinutes ?? undefined,
      cookingTimeMinutes: originalRecipe.cookingTimeMinutes ?? undefined,
      shelfLifeDays: originalRecipe.shelfLifeDays ?? undefined,
      shelfLifeFrozenDays: originalRecipe.shelfLifeFrozenDays ?? undefined,
      storageCondition: (originalRecipe.storageCondition ??
        undefined) as CreateRecipeDto["storageCondition"],
      storageTempMin: originalRecipe.storageTempMin ?? undefined,
      storageTempMax: originalRecipe.storageTempMax ?? undefined,
      sellingPriceWithVat: stored?.sellingPriceWithVat ?? undefined,
      allergens: stored?.allergens ?? [],
      ingredients: originalRecipe.ingredients?.map((ing) => ({
        productId: ing.productId,
        quantity: ing.quantity,
        unit: ing.unit,
        note: ing.note ?? undefined,
      })),
      subRecipes: originalRecipe.subRecipes?.map((sub) => ({
        subRecipeId: sub.subRecipeId,
        quantity: sub.quantity,
        unit: sub.unit,
        note: sub.note ?? undefined,
      })),
      categoryIds: originalRecipe.categories?.map((cat) => cat.categoryId),
      isPublic: false,
    });

    return duplicatedRecipe;
  }

  async calculateRecipeCost(
    tenantId: string,
    id: string,
  ): Promise<RecipeCostResponse> {
    const recipe = await this.findOne(tenantId, id);
    return {
      ...recipe.costBreakdown!,
      ingredients: recipe.ingredients || [],
      subRecipes: recipe.subRecipes || [],
      pricing: recipe.pricing!,
    };
  }

  /**
   * Coste actual (precios de hoy, sub-recetas incluidas) de las recetas
   * pedidas. Carga también las sub-recetas que usan, a cualquier
   * profundidad. SQL crudo para incluir artículos y sub-recetas dados de
   * baja que una receta aún referencia (el middleware de soft-delete los
   * ocultaría); se mantiene el alcance por tenant. Una receta que no existe
   * no aparece en el mapa.
   */
  async liveCosts(
    tenantId: string,
    recipeIds: string[],
  ): Promise<Map<string, LiveCost>> {
    const recipes = new Map<string, LiveCostRecipe>();
    let pending = [...new Set(recipeIds)];
    while (pending.length > 0) {
      const [rows, ingredients, subRecipes] = await Promise.all([
        this.prisma.$queryRaw<
          {
            id: string;
            portions: number;
            portionSize: number;
            totalCost: number;
            totalCostPerUnit: number;
          }[]
        >`
          SELECT id, portions::float8 AS portions,
                 "portionSize"::float8 AS "portionSize",
                 "totalCost"::float8 AS "totalCost",
                 "totalCostPerUnit"::float8 AS "totalCostPerUnit"
          FROM recipes
          WHERE id = ANY(${pending}::text[]) AND "tenantId" = ${tenantId}`,
        this.prisma.$queryRaw<
          {
            recipeId: string;
            productId: string;
            quantity: number;
            unit: string;
          }[]
        >`
          SELECT "recipeId", "productId", quantity::float8 AS quantity, unit
          FROM recipe_ingredients
          WHERE "recipeId" = ANY(${pending}::text[])`,
        this.prisma.$queryRaw<
          {
            parentRecipeId: string;
            subRecipeId: string;
            quantity: number;
            unit: string;
          }[]
        >`
          SELECT "parentRecipeId", "subRecipeId", quantity::float8 AS quantity, unit
          FROM recipe_sub_recipes
          WHERE "parentRecipeId" = ANY(${pending}::text[])`,
      ]);
      for (const r of rows) {
        recipes.set(r.id, {
          portions: r.portions,
          portionSize: r.portionSize,
          storedTotalCost: r.totalCost,
          storedTotalCostPerUnit: r.totalCostPerUnit,
          ingredients: [],
          subRecipes: [],
        });
      }
      for (const i of ingredients) {
        recipes.get(i.recipeId)?.ingredients.push(i);
      }
      // Solo las líneas de recetas del tenant (las filas cargadas arriba).
      const ownSubs = subRecipes.filter((sub) =>
        recipes.has(sub.parentRecipeId),
      );
      for (const sub of ownSubs) {
        recipes.get(sub.parentRecipeId)!.subRecipes.push(sub);
      }
      pending = [
        ...new Set(
          ownSubs
            .map((sub) => sub.subRecipeId)
            .filter((id) => !recipes.has(id)),
        ),
      ];
    }

    const productIds = [
      ...new Set(
        [...recipes.values()].flatMap((r) =>
          r.ingredients.map((i) => i.productId),
        ),
      ),
    ];
    const products =
      productIds.length > 0
        ? await this.prisma.$queryRaw<(LiveCostProduct & { id: string })[]>`
            SELECT id,
                   "purchasePrice"::float8 AS "purchasePrice",
                   "unitSize"::float8 AS "unitSize",
                   "referenceUnit",
                   "discountPercentage"::float8 AS "discountPercentage",
                   "wastePercentage"::float8 AS "wastePercentage",
                   "avgUnitWeight"::float8 AS "avgUnitWeight"
            FROM products
            WHERE id = ANY(${productIds}::text[]) AND "tenantId" = ${tenantId}`
        : [];
    return computeLiveCosts(recipes, new Map(products.map((p) => [p.id, p])));
  }

  /**
   * Reescribe el totalCost/totalCostPerUnit guardado de las recetas activas
   * con los precios de hoy. Lo leen menús, asistente, fichas y escandallos;
   * Recetas («Costo») y Gestión calculan en vivo. SQL crudo en la escritura
   * para no tocar updatedAt: no es una edición del usuario.
   */
  async recalculateStoredCosts(): Promise<{ updated: number }> {
    const recipes = await this.prisma.recipe.findMany({
      where: { deletedAt: null },
      select: {
        id: true,
        tenantId: true,
        totalCost: true,
        totalCostPerUnit: true,
      },
    });
    const byTenant = new Map<string, typeof recipes>();
    for (const r of recipes) {
      byTenant.set(r.tenantId, [...(byTenant.get(r.tenantId) ?? []), r]);
    }
    let updated = 0;
    for (const [tenantId, list] of byTenant) {
      const live = await this.liveCosts(
        tenantId,
        list.map((r) => r.id),
      );
      for (const r of list) {
        const cost = live.get(r.id);
        if (
          !cost ||
          (Math.abs(cost.totalCost - r.totalCost) < 1e-6 &&
            Math.abs(cost.totalCostPerUnit - r.totalCostPerUnit) < 1e-9)
        ) {
          continue;
        }
        await this.prisma.$executeRaw`
          UPDATE recipes
          SET "totalCost" = ${cost.totalCost}, "totalCostPerUnit" = ${cost.totalCostPerUnit}
          WHERE id = ${r.id}
        `;
        updated += 1;
      }
    }
    return { updated };
  }

  /** Cada noche, para quien lee el coste guardado de la receta. */
  @Cron("30 4 * * *", { timeZone: "Europe/Madrid" })
  async refreshStoredCostsNightly(): Promise<void> {
    try {
      const { updated } = await this.recalculateStoredCosts();
      this.logger.log(`Costes de receta actualizados: ${updated}`);
    } catch (error) {
      this.logger.error(
        `No se pudieron actualizar los costes de receta: ${(error as Error).message}`,
      );
    }
  }

  private async calculateCost(
    tenantId: string,
    ingredients: any[],
    subRecipes: any[],
    portions: number,
    portionSize: number,
  ): Promise<RecipeCostBreakdown> {
    let ingredientsCost = 0;
    let subRecipesCost = 0;

    // SQL crudo a propósito: el middleware global de soft-delete de
    // PrismaService inyecta `deletedAt: null` en todo findMany/findFirst,
    // lo que excluiría a los artículos dados de baja que la receta aún
    // referencia y haría el guardado fallar con "Product not found". Un
    // artículo borrado conserva precio/alérgenos válidos, así que el costeo
    // debe poder usarlos. $queryRaw no pasa por el middleware.
    // Seleccionamos solo los campos que necesita calculateProductCostPerUnit
    // y se mantiene el alcance por tenant: un id inexistente o de otro
    // tenant sigue ausente del mapa y lanza NotFoundException abajo.
    const productIds = ingredients.map((ing) => ing.productId);
    const products = (await this.prisma.$queryRaw`
      SELECT id,
             "purchasePrice"::float8 AS "purchasePrice",
             "unitSize"::float8       AS "unitSize",
             "referenceUnit",
             "discountPercentage"::float8 AS "discountPercentage",
             "wastePercentage"::float8 AS "wastePercentage",
             "avgUnitWeight"::float8 AS "avgUnitWeight"
      FROM products
      WHERE id = ANY(${productIds}::text[])
        AND "tenantId" = ${tenantId}
    `) as Array<{
      id: string;
      purchasePrice: number;
      unitSize: number;
      referenceUnit: string;
      discountPercentage: number;
      wastePercentage: number;
      avgUnitWeight: number | null;
    }>;
    const productMap = new Map<string, any>(
      products.map((p: any) => [p.id, p]),
    );

    // Calcular costos de ingredientes base
    for (const ingredient of ingredients) {
      const product = productMap.get(ingredient.productId);

      if (!product) {
        throw new NotFoundException(
          `Product with ID ${ingredient.productId} not found`,
        );
      }

      const costPerUnit = calculateProductCostPerUnit(product, ingredient.unit);
      ingredientsCost += ingredient.quantity * costPerUnit;
    }

    // Sub-recetas con su coste de hoy (bajando por las suyas), no con el
    // guardado. Una sub-receta dada de baja se sigue pudiendo costear; un id
    // inexistente o de otro tenant falta del mapa y lanza NotFoundException.
    const subRecipeMap =
      subRecipes.length > 0
        ? await this.liveCosts(
            tenantId,
            subRecipes.map((sub) => sub.subRecipeId),
          )
        : new Map<string, LiveCost>();

    // Calcular costos de sub-recetas (recursivo)
    for (const subRecipe of subRecipes) {
      const subRecipeData = subRecipeMap.get(subRecipe.subRecipeId);

      if (!subRecipeData) {
        throw new NotFoundException(
          `Sub-recipe with ID ${subRecipe.subRecipeId} not found`,
        );
      }

      subRecipesCost += calculateSubRecipeCost(
        subRecipe.quantity,
        subRecipe.unit,
        subRecipeData,
      );
    }

    const totalCost = ingredientsCost + subRecipesCost;

    return {
      ingredientsCost,
      subRecipesCost,
      totalCost,
      costPerPortion: portions > 0 ? totalCost / portions : totalCost,
      costPerUnit: this.computeCostPerYieldUnit(
        totalCost,
        portions,
        portionSize,
      ),
    };
  }

  /**
   * Costo por unidad de rendimiento de la receta (€/g, €/ml o €/ud producido).
   * Es el valor que usan las recetas padre para costear esta receta como
   * sub-receta: cantidad usada × costo por unidad de rendimiento.
   */
  private computeCostPerYieldUnit(
    totalCost: number,
    portions: number,
    portionSize: number,
  ): number {
    return costPerYieldUnit(totalCost, portions, portionSize);
  }

  /**
   * Devuelve el trío de rendimiento coherente con la invariante
   * totalYieldWeight = portions × portionSize.
   * - Si llega totalYieldWeight (> 0) es el ancla: portionSize se recalcula desde él.
   * - Si no, se deriva totalYieldWeight de portions × portionSize (retrocompat con
   *   clientes API que solo mandan portions/portionSize).
   * La reconciliación según qué campo tocó el usuario la hace el frontend, que
   * envía siempre portions + totalYieldWeight ya coherentes.
   */
  private resolveYield(input: {
    portions: number;
    portionSize: number;
    totalYieldWeight?: number | null;
  }): { portions: number; portionSize: number; totalYieldWeight: number } {
    const portions = input.portions > 0 ? input.portions : 1;
    if (
      typeof input.totalYieldWeight === "number" &&
      input.totalYieldWeight > 0
    ) {
      return {
        portions,
        totalYieldWeight: input.totalYieldWeight,
        portionSize: input.totalYieldWeight / portions,
      };
    }
    const portionSize = input.portionSize > 0 ? input.portionSize : 0;
    return {
      portions,
      portionSize,
      totalYieldWeight: portions * portionSize,
    };
  }

  private async createVersionSnapshot(recipeId: string): Promise<void> {
    // Implementar sistema de versionado completo
    // Esto podría crear una tabla RecipeVersion o similar
    // Por ahora, simplemente marcamos la versión en parentVersion
  }

  /**
   * Include común de lectura: ingredientes+producto, sub-recetas con SUS propios
   * ingredientes+producto, y categorías. Necesario para que formatRecipeResponse
   * pueda derivar los alérgenos tanto de ingredientes como de sub-recetas; sin el
   * nivel nested de subRecipe.ingredients, el listado pierde los alérgenos de
   * sub-recetas (ej. Spaghetti → Salsa Boloñesa).
   */
  private get recipeInclude() {
    return {
      ingredients: { include: { product: true } },
      subRecipes: {
        include: {
          subRecipe: {
            include: { ingredients: { include: { product: true } } },
          },
        },
      },
      categories: { include: { category: true } },
    };
  }

  /**
   * La merma que se escribe en una línea de receta es la del artículo: se
   * guarda en Product (una sola merma por artículo), porque la merma suele
   * descubrirse al hacer la receta y así queda para todas. Mismos campos
   * derivados que ProductsService.update: yieldFactor y netPrice; si el
   * artículo tiene prueba de rendimiento (peso bruto), el peso neto se
   * reajusta para que la prueba no devuelva la merma vieja al editarlo.
   */
  private async applyIngredientWasteToProducts(
    tenantId: string,
    ingredients: Array<{
      productId: string;
      wastePercentageOverride?: number | null;
    }>,
  ): Promise<void> {
    const wanted = new Map<string, number>();
    for (const ing of ingredients) {
      const waste = ing.wastePercentageOverride;
      if (waste !== undefined && waste !== null && waste >= 0 && waste < 100) {
        wanted.set(ing.productId, waste);
      }
    }
    if (wanted.size === 0) {
      return;
    }
    const products = await this.prisma.product.findMany({
      where: { id: { in: [...wanted.keys()] }, tenantId },
      select: {
        id: true,
        wastePercentage: true,
        purchasePrice: true,
        profitMargin: true,
        grossWeight: true,
      },
    });
    for (const product of products) {
      const waste = wanted.get(product.id)!;
      if (Math.abs((product.wastePercentage ?? 0) - waste) < 0.005) {
        continue;
      }
      await this.prisma.product.update({
        where: { id: product.id },
        data: {
          wastePercentage: waste,
          yieldFactor: wasteYieldFactor(waste),
          netPrice: calculateNetPrice(
            product.purchasePrice ?? 0,
            waste,
            product.profitMargin ?? 0,
          ),
          ...(product.grossWeight && product.grossWeight > 0
            ? { netWeight: product.grossWeight * wasteYieldFactor(waste) }
            : {}),
        },
      });
    }
  }

  private async formatRecipeResponse(
    recipe: any,
    includeCost = true,
    /** Coste de hoy de sus sub-recetas; si falta, se calcula aquí. */
    subRecipeCosts?: Map<string, LiveCost>,
  ): Promise<RecipeResponse> {
    const subCosts =
      subRecipeCosts ??
      (recipe.subRecipes?.length && includeCost
        ? await this.liveCosts(
            recipe.tenantId,
            recipe.subRecipes.map((sub: any) => sub.subRecipeId),
          )
        : new Map<string, LiveCost>());
    const ingredients: IngredientResponse[] =
      recipe.ingredients?.map((ing: any) => {
        const product = ing.product;
        // Una sola merma por artículo. La cantidad de la línea es peso
        // NETO (lo que va al plato); el bruto es lo que hay que comprar.
        // hasArticleWaste solo indica a la UI si el artículo trae merma.
        const wastePercentage = product?.wastePercentage ?? 0;
        const hasArticleWaste = wastePercentage > 0;
        const yieldFactor = wasteYieldFactor(wastePercentage);
        const unitSize = product?.unitSize > 0 ? product.unitSize : 1;
        // Mismo descuento fijo del proveedor que calculateProductCostPerUnit:
        // el precio de referencia mostrado debe ser el efectivo (bruto × dto),
        // no el bruto, para no driftear del coste de la línea.
        const discountFactor =
          1 - Number(product?.discountPercentage ?? 0) / 100;
        const referencePurchasePrice = product
          ? (product.purchasePrice / unitSize) * discountFactor
          : 0;
        const yieldPercentage = yieldFactor * 100;

        return {
          id: ing.id,
          productId: ing.productId,
          productName: product?.name,
          quantity: ing.quantity,
          unit: ing.unit,
          cost: product
            ? ing.quantity * calculateProductCostPerUnit(product, ing.unit)
            : 0,
          grossWeight: ing.quantity / yieldFactor,
          netWeight: ing.quantity,
          yieldPercentage,
          wastePercentage,
          hasArticleWaste,
          wastePercentageOverride: null,
          referencePurchasePrice,
          realPrice: referencePurchasePrice / yieldFactor,
          referenceUnit: product?.referenceUnit || "kilo",
          allergens: product?.allergens ?? [],
          note: ing.note ?? null,
        };
      }) || [];

    const subRecipes: SubRecipeResponse[] =
      recipe.subRecipes?.map((sub: any) => ({
        id: sub.id,
        subRecipeId: sub.subRecipeId,
        subRecipeName: sub.subRecipe.name,
        quantity: sub.quantity,
        unit: sub.unit,
        totalCost: (subCosts.get(sub.subRecipeId) ?? sub.subRecipe).totalCost,
        costPerUnit: (subCosts.get(sub.subRecipeId) ?? sub.subRecipe)
          .totalCostPerUnit,
        cost: calculateSubRecipeCost(
          sub.quantity,
          sub.unit,
          subCosts.get(sub.subRecipeId) ?? sub.subRecipe,
        ),
        note: sub.note ?? null,
      })) || [];

    const categories =
      recipe.categories?.map((cat: any) => ({
        id: cat.id,
        categoryId: cat.categoryId,
        categoryName: cat.category.name,
        categorySlug: cat.category.slug,
      })) || [];

    // Desglose calculado en vivo desde precios de artículos actuales,
    // sin depender del totalCost persistido (puede estar desactualizado)
    const ingredientsCost = ingredients.reduce((sum, ing) => sum + ing.cost, 0);
    const subRecipesCost = subRecipes.reduce((sum, sub) => sum + sub.cost, 0);
    const totalCost = ingredientsCost + subRecipesCost;

    const costBreakdown: RecipeCostBreakdown = {
      ingredientsCost,
      subRecipesCost,
      totalCost,
      costPerPortion:
        recipe.portions > 0 ? totalCost / recipe.portions : totalCost,
      costPerUnit: this.computeCostPerYieldUnit(
        totalCost,
        recipe.portions,
        recipe.portionSize,
      ),
    };

    // Alérgenos = seleccionados manualmente + unión derivada de ingredientes/sub-recetas.
    // Nunca se ocultan los derivados de ingredientes: solo se pueden añadir extra (ej. contaminación cruzada).
    const allergens = new Set<number>(recipe.allergens || []);
    ingredients.forEach((ing) => {
      const product = recipe.ingredients.find(
        (i: any) => i.id === ing.id,
      )?.product;
      if (product?.allergens) {
        product.allergens.forEach((a: number) => allergens.add(a));
      }
    });
    subRecipes.forEach((sub) => {
      const subRecipeData = recipe.subRecipes.find(
        (s: any) => s.id === sub.id,
      )?.subRecipe;
      // Alérgenos anotados a mano en la subreceta: también cuentan para el
      // padre. La columna persistida es solo la selección manual (los derivados
      // de sus productos se calculan en lectura), así que no hay doble conteo.
      if (subRecipeData?.allergens) {
        subRecipeData.allergens.forEach((a: number) => allergens.add(a));
      }
      if (subRecipeData?.ingredients) {
        subRecipeData.ingredients.forEach((ing: any) => {
          if (ing.product?.allergens) {
            ing.product.allergens.forEach((a: number) => allergens.add(a));
          }
        });
      }
    });

    const pricing = await this.buildPricing(
      recipe,
      costBreakdown.costPerPortion,
    );

    const base = {
      id: recipe.id,
      name: recipe.name,
      description: recipe.description,
      elaboration: recipe.elaboration,
      imageUrl: recipe.imageUrl ?? null,
      notes: recipe.notes ?? null,
      sourceUrl: recipe.sourceUrl ?? null,
      portions: recipe.portions,
      portionSize: recipe.portionSize,
      totalYieldWeight: recipe.totalYieldWeight ?? null,
      preparationTimeMinutes: recipe.preparationTimeMinutes ?? null,
      cookingTimeMinutes: recipe.cookingTimeMinutes ?? null,
      shelfLifeDays: recipe.shelfLifeDays ?? null,
      shelfLifeFrozenDays: recipe.shelfLifeFrozenDays ?? null,
      storageCondition: recipe.storageCondition ?? null,
      storageTempMin: recipe.storageTempMin ?? null,
      storageTempMax: recipe.storageTempMax ?? null,
      version: recipe.version,
      parentVersion: recipe.parentVersion,
      isActive: recipe.isActive,
      isDrink: recipe.isDrink,
      isPublic: recipe.isPublic,
      createdAt: recipe.createdAt,
      updatedAt: recipe.updatedAt,
      categories,
      allergens: Array.from(allergens),
    };

    // Roles without `recipes.cost` must not receive any cost/pricing figure —
    // not just have it hidden in the UI (see authorization-model.md).
    if (!includeCost) {
      return {
        ...base,
        totalCost: 0,
        totalCostPerUnit: 0,
        sellingPriceWithVat: null,
        sellingPrice: null,
        ingredients: ingredients.map((ing) => ({
          ...ing,
          cost: 0,
          referencePurchasePrice: 0,
          realPrice: 0,
        })),
        subRecipes: subRecipes.map((sub) => ({
          ...sub,
          totalCost: 0,
          costPerUnit: 0,
          cost: 0,
        })),
      };
    }

    return {
      ...base,
      totalCost: costBreakdown.totalCost,
      totalCostPerUnit: costBreakdown.costPerUnit,
      sellingPriceWithVat: recipe.sellingPriceWithVat ?? null,
      sellingPrice: recipe.sellingPrice ?? null,
      ingredients,
      subRecipes,
      costBreakdown,
      pricing,
    };
  }

  /**
   * Pricing derivado del escandallo: coste objetivo (global de Configuración,
   * informativo), margen bruto a partir del PVP sin IVA (derivado del PVP con
   * IVA a 1,10), y PVP teórico (coste × multiplicador global de Configuración).
   */
  private async buildPricing(
    recipe: any,
    costPerPortion: number,
  ): Promise<RecipePricing> {
    const config = await this.costingConfigService.getConfig(recipe.tenantId);
    const targetCostPercentage = config.targetCostPercentage;
    const theoreticalPriceMultiplier = config.theoreticalPriceMultiplier;

    const sellingPriceWithVat: number | null =
      recipe.sellingPriceWithVat ?? null;
    const sellingPrice: number | null = recipe.sellingPrice ?? null;
    const hasSellingPrice = sellingPrice !== null && sellingPrice > 0;

    return {
      targetCostPercentage,
      targetGrossMarginPercentage: 100 - targetCostPercentage,
      theoreticalPriceMultiplier,
      theoreticalSellingPrice: costPerPortion * theoreticalPriceMultiplier,
      sellingPriceWithVat,
      sellingPrice,
      grossMargin: hasSellingPrice ? sellingPrice! - costPerPortion : null,
      grossMarginPercentage: hasSellingPrice
        ? ((sellingPrice! - costPerPortion) / sellingPrice!) * 100
        : null,
      costPercentage: hasSellingPrice
        ? (costPerPortion / sellingPrice!) * 100
        : null,
    };
  }
}
