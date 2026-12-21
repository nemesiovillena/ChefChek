import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../../../common/services/prisma.service";
import {
  AssistantCompletionError,
  AssistantCompletionService,
} from "../../ai-assistant/assistant-completion.service";
import { WebSiteService } from "../services/web-site.service";
import { GROUP_FIELDS, MENU_FIELDS } from "../menus/web-menu-content";
import {
  CARTA_FIELDS,
  mergeTranslations,
  missingTranslation,
  parseTranslationResponse,
  sanitizeTranslations,
  TranslatableItem,
  TranslationFields,
  Translations,
  translationPrompt,
} from "./web-carta-translations";

/** Elementos por llamada a la IA: respuestas cortas y un fallo no pierde mucho. */
/** Solo la descripción: el nombre y las etiquetas no cambian al guardar. */
const DESCRIPTION_FIELDS: TranslationFields = {
  description: CARTA_FIELDS.description,
};

const BATCH_SIZE = 25;
const MENU_BATCH_SIZE = 4;

/** Elementos de un tipo pendientes de traducir y cómo guardarlos. */
interface Kind {
  fields: TranslationFields;
  batch: number;
  save: (id: string, translations: Prisma.InputJsonValue) => Promise<unknown>;
  rows: { item: TranslatableItem; current: unknown }[];
}

/** Tope por pulsación de «Traducir lo que falta»: cabe en el tiempo de una petición. */
const MAX_ITEMS_PER_RUN = 100;
const TIMEOUT_MS = 90_000;

/**
 * Traduce con la IA configurada del restaurante los textos de la carta a los
 * idiomas activos de su web. Lo escrito a mano no se pisa al rellenar lo que
 * falta.
 */
@Injectable()
export class WebCartaTranslateService {
  private readonly logger = new Logger(WebCartaTranslateService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly completion: AssistantCompletionService,
    private readonly sites: WebSiteService,
  ) {}

  /** Idioma principal e idiomas a los que se traduce (los demás activos). */
  async siteLocales(tenantId: string) {
    const site = await this.prisma.webSite.findUnique({
      where: { tenantId },
      select: { defaultLocale: true, locales: true },
    });
    const source = site?.defaultLocale ?? "es";
    return {
      source,
      targets: (site?.locales ?? []).filter((l) => l !== source),
    };
  }

  /**
   * Vuelve a traducir la descripción de un plato tras guardarla. Solo rellena
   * los idiomas que no la tienen; lo editado a mano se conserva.
   */
  async refreshDishDescription(tenantId: string, dishId: string) {
    const dish = await this.prisma.webDish.findFirst({
      where: { id: dishId, tenantId },
      select: { description: true, translations: true },
    });
    if (!dish?.description?.trim()) {
      return;
    }
    const { source, targets } = await this.siteLocales(tenantId);
    if (!targets.length) {
      return;
    }
    const result = await this.translateBatch(
      tenantId,
      [{ key: dishId, fields: { description: dish.description } }],
      source,
      targets,
      DESCRIPTION_FIELDS,
    );
    const incoming = result.get(dishId);
    if (!incoming) {
      this.logger.warn(
        `La IA no devolvió traducción para el plato ${dishId}; queda el texto principal.`,
      );
      return;
    }
    const merged = mergeTranslations(
      sanitizeTranslations(dish.translations, targets),
      incoming,
      false,
    );
    await this.prisma.webDish.update({
      where: { id: dishId },
      data: { translations: merged as Prisma.InputJsonValue },
    });
  }

  /** Propuesta para la ficha del plato: no guarda nada. */
  async preview(
    tenantId: string,
    dto: { name: string; description?: string | null; labels?: string[] },
  ): Promise<Translations> {
    const item = {
      fields: { name: dto.name, description: dto.description },
      labels: dto.labels,
    };
    const { source, targets } = await this.requireTargets(tenantId);
    const result = await this.translateBatch(
      tenantId,
      [{ ...item, key: "item" }],
      source,
      targets,
    );
    return result.get("item") ?? {};
  }

  /** Propuesta para la ficha de un menú: no guarda nada. */
  async previewMenu(
    tenantId: string,
    fields: Record<string, string | null>,
  ): Promise<Translations> {
    const { source, targets } = await this.requireTargets(tenantId);
    const known = Object.fromEntries(
      Object.keys(MENU_FIELDS).map((f) => [f, fields[f] ?? null]),
    );
    const result = await this.translateBatch(
      tenantId,
      [{ key: "item", fields: known }],
      source,
      targets,
      MENU_FIELDS,
    );
    return result.get("item") ?? {};
  }

  /**
   * Traduce y guarda lo que falta en la carta (platos y categorías) y en los
   * menús y sus grupos.
   */
  async translateMissing(tenantId: string) {
    const { source, targets } = await this.requireTargets(tenantId);
    const [categories, dishes, menus, groups] = await Promise.all([
      this.prisma.webDishCategory.findMany({
        where: { tenantId },
        select: { id: true, name: true, translations: true },
      }),
      this.prisma.webDish.findMany({
        where: { tenantId },
        select: {
          id: true,
          name: true,
          description: true,
          translations: true,
          prices: { select: { label: true } },
        },
      }),
      this.prisma.webMenu.findMany({ where: { tenantId } }),
      this.prisma.webMenuGroup.findMany({ where: { tenantId } }),
    ]);
    const save =
      (model: "webDishCategory" | "webDish" | "webMenu" | "webMenuGroup") =>
      (id: string, translations: Prisma.InputJsonValue) =>
        (
          this.prisma[model] as unknown as {
            update: (a: unknown) => Promise<unknown>;
          }
        ).update({ where: { id }, data: { translations } });
    const kinds: Kind[] = [
      {
        fields: CARTA_FIELDS,
        batch: BATCH_SIZE,
        save: save("webDishCategory"),
        rows: categories.map((c) => ({
          item: { key: c.id, fields: { name: c.name } },
          current: c.translations,
        })),
      },
      {
        fields: CARTA_FIELDS,
        batch: BATCH_SIZE,
        save: save("webDish"),
        rows: dishes.map((d) => ({
          item: {
            key: d.id,
            fields: { name: d.name, description: d.description },
            labels: [
              ...new Set(
                d.prices
                  .map((p) => p.label?.trim())
                  .filter((l): l is string => !!l),
              ),
            ],
          },
          current: d.translations,
        })),
      },
      {
        fields: GROUP_FIELDS,
        batch: BATCH_SIZE,
        save: save("webMenuGroup"),
        rows: groups.map((g) => ({
          item: {
            key: g.id,
            fields: { name: g.name, description: g.description },
          },
          current: g.translations,
        })),
      },
      {
        fields: MENU_FIELDS,
        // Las descripciones de los menús son largas: pocos por llamada.
        batch: MENU_BATCH_SIZE,
        save: save("webMenu"),
        rows: menus.map((m) => ({
          item: {
            key: m.id,
            fields: Object.fromEntries(
              Object.keys(MENU_FIELDS).map((f) => [
                f,
                (m as unknown as Record<string, string | null>)[f],
              ]),
            ),
          },
          current: m.translations,
        })),
      },
    ];

    let budget = MAX_ITEMS_PER_RUN;
    let translated = 0;
    let pendingTotal = 0;
    for (const kind of kinds) {
      const pending = kind.rows.filter((r) =>
        missingTranslation(r.item, r.current, targets, kind.fields),
      );
      pendingTotal += pending.length;
      const run = pending.slice(0, Math.max(0, budget));
      budget -= run.length;
      for (let i = 0; i < run.length; i += kind.batch) {
        const batch = run.slice(i, i + kind.batch);
        const result = await this.translateBatch(
          tenantId,
          batch.map((r) => r.item),
          source,
          targets,
          kind.fields,
        );
        for (const r of batch) {
          const incoming = result.get(r.item.key);
          if (!incoming) {
            continue;
          }
          const merged = mergeTranslations(
            sanitizeTranslations(r.current, targets, kind.fields),
            incoming,
            false,
          ) as Prisma.InputJsonValue;
          await kind.save(r.item.key, merged);
          translated++;
        }
      }
    }
    if (translated) {
      await this.sites.revalidateTenant(tenantId);
    }
    return { translated, remaining: pendingTotal - translated };
  }

  private async requireTargets(tenantId: string) {
    const locales = await this.siteLocales(tenantId);
    if (!locales.targets.length) {
      throw new BadRequestException(
        "La web no tiene otros idiomas activos: actívalos en Web → Configuración.",
      );
    }
    return locales;
  }

  private async translateBatch(
    tenantId: string,
    items: TranslatableItem[],
    source: string,
    targets: string[],
    fields: TranslationFields = CARTA_FIELDS,
  ): Promise<Map<string, Translations>> {
    const { system, user } = translationPrompt(items, source, targets);
    let content = "";
    try {
      const result = await this.completion.complete(
        tenantId,
        [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        { jsonMode: true, timeoutMs: TIMEOUT_MS, maxOutputTokens: 16384 },
      );
      content = result.content ?? "";
      return parseTranslationResponse(
        content,
        items.map((i) => i.key),
        targets,
        fields,
      );
    } catch (error) {
      if (error instanceof AssistantCompletionError) {
        throw new ServiceUnavailableException(error.message);
      }
      this.logger.warn(
        `Traducción no aprovechable (${content.length} caracteres): ${content.slice(0, 400)}`,
      );
      throw new ServiceUnavailableException(
        "La IA no ha devuelto una traducción válida. Inténtalo de nuevo.",
      );
    }
  }
}
