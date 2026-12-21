import {
  sanitizeTranslations,
  Translations,
  withoutStaleDescriptions,
} from "./web-carta-translations";
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Logger,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../common/services/prisma.service";
import { WebSiteService } from "../services/web-site.service";
import {
  AddDishesFromPosDto,
  CreateWebDishDto,
  SaveWebCategoryDto,
  UpdateWebCategoryDto,
  UpdateWebDishDto,
  WebDishPriceDto,
} from "./web-carta.dto";
import { WebCartaQueryService } from "./web-carta-query.service";
import { WebCartaTranslateService } from "./web-carta-translate.service";

/** Altas, cambios y orden de la carta de la web. Cada cambio refresca la web publicada. */
@Injectable()
export class WebCartaEditService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly query: WebCartaQueryService,
    private readonly sites: WebSiteService,
    private readonly translator: WebCartaTranslateService,
  ) {}

  private readonly logger = new Logger(WebCartaEditService.name);

  // ─── Categorías ──────────────────────────────────────────────────────────

  async createCategory(tenantId: string, dto: SaveWebCategoryDto) {
    await this.assertParent(tenantId, dto.parentId ?? null, null);
    const last = await this.prisma.webDishCategory.aggregate({
      where: { tenantId },
      _max: { order: true },
    });
    const category = await this.prisma.webDishCategory.create({
      data: {
        tenantId,
        name: dto.name.trim(),
        parentId: dto.parentId ?? null,
        visible: dto.visible ?? true,
        order: (last._max.order ?? -1) + 1,
      },
    });
    await this.sites.revalidateTenant(tenantId);
    return category;
  }

  async updateCategory(
    tenantId: string,
    id: string,
    dto: UpdateWebCategoryDto,
  ) {
    await this.requireCategory(tenantId, id);
    if (dto.parentId !== undefined) {
      await this.assertParent(tenantId, dto.parentId, id);
    }
    const category = await this.prisma.webDishCategory.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.parentId !== undefined ? { parentId: dto.parentId } : {}),
        ...(dto.visible !== undefined ? { visible: dto.visible } : {}),
      },
    });
    await this.sites.revalidateTenant(tenantId);
    return category;
  }

  /** Solo se borra vacía: los platos y subcategorías no se pierden sin querer. */
  async deleteCategory(tenantId: string, id: string) {
    await this.requireCategory(tenantId, id);
    const [dishes, children] = await Promise.all([
      this.prisma.webDish.count({ where: { tenantId, categoryId: id } }),
      this.prisma.webDishCategory.count({ where: { tenantId, parentId: id } }),
    ]);
    if (dishes || children) {
      throw new BadRequestException(
        "La categoría tiene platos o subcategorías: muévelos antes de borrarla.",
      );
    }
    await this.prisma.webDishCategory.delete({ where: { id } });
    await this.sites.revalidateTenant(tenantId);
  }

  async reorderCategories(tenantId: string, ids: string[]) {
    await this.assertOwned("webDishCategory", tenantId, ids);
    await this.prisma.$transaction(
      ids.map((id, order) =>
        this.prisma.webDishCategory.update({ where: { id }, data: { order } }),
      ),
    );
    await this.sites.revalidateTenant(tenantId);
    return this.query.categories(tenantId);
  }

  // ─── Platos ──────────────────────────────────────────────────────────────

  async createDish(tenantId: string, dto: CreateWebDishDto) {
    await this.requireCategory(tenantId, dto.categoryId);
    await this.assertRefs(tenantId, dto);
    const last = await this.prisma.webDish.aggregate({
      where: { tenantId, categoryId: dto.categoryId },
      _max: { order: true },
    });
    const dish = await this.prisma.webDish.create({
      data: {
        tenantId,
        name: dto.name.trim(),
        categoryId: dto.categoryId,
        description: dto.description?.trim() || null,
        photoUrl: dto.photoUrl ?? null,
        visible: dto.visible ?? false,
        recipeId: dto.recipeId ?? null,
        manualAllergens: dto.manualAllergens ?? [],
        allergensReviewed: dto.allergensReviewed ?? false,
        order: (last._max.order ?? -1) + 1,
        prices: { create: this.priceRows(tenantId, dto.prices ?? []) },
      },
    });
    await this.sites.revalidateTenant(tenantId);
    return this.dishView(tenantId, dish.id);
  }

  async updateDish(tenantId: string, id: string, dto: UpdateWebDishDto) {
    const current = await this.requireDish(tenantId, id);
    if (dto.categoryId) {
      await this.requireCategory(tenantId, dto.categoryId);
    }
    await this.assertRefs(tenantId, dto);
    const descriptionChanged =
      dto.description !== undefined &&
      (dto.description?.trim() || null) !== current.description;
    let translations =
      dto.translations === undefined
        ? undefined
        : await this.cleanTranslations(tenantId, dto.translations);
    if (descriptionChanged) {
      // Sin traducciones en la petición, se parte de las guardadas.
      const sent = (translations ??
        (current.translations as Translations | null) ??
        {}) as Translations;
      translations = withoutStaleDescriptions(
        sent,
        current.translations,
      ) as Prisma.InputJsonValue;
    }
    await this.prisma.$transaction([
      ...(dto.prices
        ? [this.prisma.webDishPrice.deleteMany({ where: { webDishId: id } })]
        : []),
      this.prisma.webDish.update({
        where: { id },
        data: {
          ...this.dishData(dto),
          ...(translations ? { translations } : {}),
          ...(dto.prices
            ? { prices: { create: this.priceRows(tenantId, dto.prices) } }
            : {}),
        },
      }),
    ]);
    await this.sites.revalidateTenant(tenantId);
    if (descriptionChanged && dto.description?.trim()) {
      // Fuera de la petición: la IA puede tardar y el guardado ya es válido.
      this.translator
        .refreshDishDescription(tenantId, id)
        .catch((error: unknown) =>
          this.logger.warn(
            `Traducción de la descripción no actualizada: ${String(error)}`,
          ),
        );
    }
    return this.dishView(tenantId, id);
  }

  async deleteDish(tenantId: string, id: string) {
    await this.requireDish(tenantId, id);
    await this.prisma.webDish.delete({ where: { id } });
    await this.sites.revalidateTenant(tenantId);
  }

  /** Orden de los platos dentro de una categoría (arrastrar en el listado). */
  async reorderDishes(tenantId: string, categoryId: string, ids: string[]) {
    await this.requireCategory(tenantId, categoryId);
    await this.assertOwned("webDish", tenantId, ids);
    await this.prisma.$transaction(
      ids.map((id, order) =>
        this.prisma.webDish.update({
          where: { id },
          data: { order, categoryId },
        }),
      ),
    );
    await this.sites.revalidateTenant(tenantId);
    return this.query.dishes(tenantId, { categoryId });
  }

  /**
   * Añade productos del TPV como platos de la web, ocultos hasta revisarlos.
   * Cada producto es un plato con un precio enlazado; la «Ración» y el «Doble»
   * se juntan después en la ficha.
   */
  async addFromPos(tenantId: string, dto: AddDishesFromPosDto) {
    await this.requireCategory(tenantId, dto.categoryId);
    const products = await this.prisma.posProduct.findMany({
      where: { tenantId, id: { in: dto.posProductIds } },
    });
    if (products.length !== dto.posProductIds.length) {
      throw new NotFoundException("Algún producto del TPV no existe.");
    }
    const byId = new Map(products.map((p) => [p.id, p]));
    const last = await this.prisma.webDish.aggregate({
      where: { tenantId, categoryId: dto.categoryId },
      _max: { order: true },
    });
    let order = (last._max.order ?? -1) + 1;
    await this.prisma.$transaction(
      dto.posProductIds.map((posProductId) =>
        this.prisma.webDish.create({
          data: {
            tenantId,
            categoryId: dto.categoryId,
            name: sentenceCase(byId.get(posProductId)!.name),
            visible: false,
            order: order++,
            prices: { create: [{ tenantId, posProductId, order: 0 }] },
          },
        }),
      ),
    );
    return this.query.dishes(tenantId, { categoryId: dto.categoryId });
  }

  // ─── Ayudas ──────────────────────────────────────────────────────────────

  private async dishView(tenantId: string, id: string) {
    const [view] = await this.query.dishes(tenantId, { id });
    return view;
  }

  /** Traducciones del panel, solo con los idiomas activos de la web. */
  private async cleanTranslations(
    tenantId: string,
    input: unknown,
  ): Promise<Prisma.InputJsonValue> {
    const site = await this.prisma.webSite.findUnique({
      where: { tenantId },
      select: { defaultLocale: true, locales: true },
    });
    const targets = (site?.locales ?? []).filter(
      (l) => l !== site?.defaultLocale,
    );
    return sanitizeTranslations(input, targets) as Prisma.InputJsonValue;
  }

  private dishData(dto: UpdateWebDishDto): Prisma.WebDishUncheckedUpdateInput {
    const data: Prisma.WebDishUncheckedUpdateInput = {};
    if (dto.name !== undefined) {
      data.name = dto.name.trim();
    }
    if (dto.description !== undefined) {
      data.description = dto.description?.trim() || null;
    }
    if (dto.photoUrl !== undefined) {
      data.photoUrl = dto.photoUrl;
    }
    if (dto.categoryId !== undefined) {
      data.categoryId = dto.categoryId;
    }
    if (dto.visible !== undefined) {
      data.visible = dto.visible;
    }
    if (dto.recipeId !== undefined) {
      data.recipeId = dto.recipeId;
    }
    if (dto.manualAllergens !== undefined) {
      data.manualAllergens = dto.manualAllergens;
    }
    if (dto.allergensReviewed !== undefined) {
      data.allergensReviewed = dto.allergensReviewed;
    }
    return data;
  }

  private priceRows(tenantId: string, prices: WebDishPriceDto[]) {
    return prices.map((p, order) => ({
      tenantId,
      label: p.label?.trim() || null,
      posProductId: p.posProductId ?? null,
      manualPrice: p.manualPrice ?? null,
      order,
    }));
  }

  /** La receta y los productos del TPV tienen que ser del mismo restaurante. */
  private async assertRefs(tenantId: string, dto: UpdateWebDishDto) {
    if (dto.recipeId) {
      const ok = await this.prisma.recipe.count({
        where: { tenantId, id: dto.recipeId },
      });
      if (!ok) {
        throw new NotFoundException("La receta no existe.");
      }
    }
    const posIds = (dto.prices ?? [])
      .map((p) => p.posProductId)
      .filter(Boolean) as string[];
    if (posIds.length) {
      const found = await this.prisma.posProduct.count({
        where: { tenantId, id: { in: posIds } },
      });
      if (found !== new Set(posIds).size) {
        throw new NotFoundException("Algún producto del TPV no existe.");
      }
    }
  }

  private async requireCategory(tenantId: string, id: string) {
    const row = await this.prisma.webDishCategory.findFirst({
      where: { id, tenantId },
    });
    if (!row) {
      throw new NotFoundException("La categoría no existe.");
    }
    return row;
  }

  private async requireDish(tenantId: string, id: string) {
    const row = await this.prisma.webDish.findFirst({
      where: { id, tenantId },
    });
    if (!row) {
      throw new NotFoundException("El plato no existe.");
    }
    return row;
  }

  /** Subcategorías de un solo nivel: el padre no puede ser hija ni ella misma. */
  private async assertParent(
    tenantId: string,
    parentId: string | null,
    selfId: string | null,
  ) {
    if (!parentId) {
      return;
    }
    if (parentId === selfId) {
      throw new BadRequestException(
        "Una categoría no puede ser su propia subcategoría.",
      );
    }
    const parent = await this.requireCategory(tenantId, parentId);
    if (parent.parentId) {
      throw new BadRequestException("Solo hay un nivel de subcategorías.");
    }
    if (
      selfId &&
      (await this.prisma.webDishCategory.count({
        where: { tenantId, parentId: selfId },
      }))
    ) {
      throw new BadRequestException(
        "Una categoría con subcategorías no puede ser subcategoría.",
      );
    }
  }

  private async assertOwned(
    model: "webDish" | "webDishCategory",
    tenantId: string,
    ids: string[],
  ) {
    const where = { tenantId, id: { in: ids } };
    const count =
      model === "webDish"
        ? await this.prisma.webDish.count({ where })
        : await this.prisma.webDishCategory.count({ where });
    if (count !== ids.length) {
      throw new NotFoundException();
    }
  }
}

/** «CHULETON VACUNO» → «Chuleton vacuno»: punto de partida para el nombre de la web. */
export function sentenceCase(name: string): string {
  const lower = name.trim().toLocaleLowerCase("es");
  return lower.charAt(0).toLocaleUpperCase("es") + lower.slice(1);
}
