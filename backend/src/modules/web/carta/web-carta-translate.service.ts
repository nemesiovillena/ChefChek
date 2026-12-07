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
import {
  mergeTranslations,
  missingTranslation,
  parseTranslationResponse,
  sanitizeTranslations,
  TranslatableItem,
  Translations,
  translationPrompt,
} from "./web-carta-translations";

/** Elementos por llamada a la IA: respuestas cortas y un fallo no pierde mucho. */
const BATCH_SIZE = 25;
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

  /** Propuesta para la ficha del plato: no guarda nada. */
  async preview(
    tenantId: string,
    item: Omit<TranslatableItem, "key">,
  ): Promise<Translations> {
    const { source, targets } = await this.requireTargets(tenantId);
    const result = await this.translateBatch(
      tenantId,
      [{ ...item, key: "item" }],
      source,
      targets,
    );
    return result.get("item") ?? {};
  }

  /** Traduce y guarda lo que falta en platos y categorías de la carta. */
  async translateMissing(tenantId: string) {
    const { source, targets } = await this.requireTargets(tenantId);
    const [categories, dishes] = await Promise.all([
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
    ]);
    const pending = [
      ...categories.map((c) => ({
        item: { key: `c:${c.id}`, name: c.name },
        current: c.translations,
      })),
      ...dishes.map((d) => ({
        item: {
          key: `d:${d.id}`,
          name: d.name,
          description: d.description,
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
    ].filter((p) => missingTranslation(p.item, p.current, targets));

    const run = pending.slice(0, MAX_ITEMS_PER_RUN);
    let translated = 0;
    for (let i = 0; i < run.length; i += BATCH_SIZE) {
      const batch = run.slice(i, i + BATCH_SIZE);
      const result = await this.translateBatch(
        tenantId,
        batch.map((p) => p.item),
        source,
        targets,
      );
      for (const p of batch) {
        const incoming = result.get(p.item.key);
        if (!incoming) {
          continue;
        }
        const merged = mergeTranslations(
          sanitizeTranslations(p.current, targets),
          incoming,
          false,
        ) as Prisma.InputJsonValue;
        const [kind, id] = [p.item.key.slice(0, 1), p.item.key.slice(2)];
        if (kind === "c") {
          await this.prisma.webDishCategory.update({
            where: { id },
            data: { translations: merged },
          });
        } else {
          await this.prisma.webDish.update({
            where: { id },
            data: { translations: merged },
          });
        }
        translated++;
      }
    }
    if (translated) {
      await this.sites.revalidateTenant(tenantId);
    }
    return { translated, remaining: pending.length - translated };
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
        { jsonMode: true, timeoutMs: TIMEOUT_MS, maxOutputTokens: 8192 },
      );
      content = result.content ?? "";
      return parseTranslationResponse(
        content,
        items.map((i) => i.key),
        targets,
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
