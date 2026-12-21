import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../common/services/prisma.service";
import {
  decryptSecret,
  encryptSecret,
} from "../../../common/utils/encryption.util";
import {
  AiAssistantConfigDto,
  AiAssistantConfigPublic,
  AiAssistantConfigResolved,
  AiAssistantProvider,
  AiAssistantTarget,
} from "./dto/ai-assistant-config.dto";

/** Valores crudos guardados (las keys siguen cifradas). */
interface StoredValues {
  provider?: string;
  model?: string;
  apiKey?: string;
  fallbackProvider?: string;
  fallbackModel?: string;
  fallbackApiKey?: string;
}

/**
 * Configuración del proveedor IA del asistente "Chefchek", por tenant.
 * Independiente de OcrConfigService (dominio distinto: chat de negocio vs.
 * extracción de albaranes), guardada en la misma tabla `Configuration` con
 * su propia categoría/keys y su propio salt de cifrado.
 */
const ASSISTANT_CATEGORY = "ASSISTANT";
const KEY_PROVIDER = "assistant.provider";
const KEY_MODEL = "assistant.model";
const KEY_API_KEY = "assistant.api_key";
const KEY_FALLBACK_PROVIDER = "assistant.fallback_provider";
const KEY_FALLBACK_MODEL = "assistant.fallback_model";
const KEY_FALLBACK_API_KEY = "assistant.fallback_api_key";
const FALLBACK_KEYS = [
  KEY_FALLBACK_PROVIDER,
  KEY_FALLBACK_MODEL,
  KEY_FALLBACK_API_KEY,
];
const ALL_KEYS = [KEY_PROVIDER, KEY_MODEL, KEY_API_KEY, ...FALLBACK_KEYS];
const SALT = "chefchek-assistant";

@Injectable()
export class AiAssistantConfigService {
  constructor(private readonly prisma: PrismaService) {}

  async getPublicConfig(tenantId: string): Promise<AiAssistantConfigPublic> {
    const v = await this.readValues(tenantId);
    return {
      provider: (v.provider as AiAssistantConfigPublic["provider"]) ?? null,
      model: v.model ?? null,
      hasApiKey: Boolean(v.apiKey),
      isReady: Boolean(v.provider && v.model && v.apiKey),
      fallbackProvider:
        (v.fallbackProvider as AiAssistantConfigPublic["fallbackProvider"]) ??
        null,
      fallbackModel: v.fallbackModel ?? null,
      hasFallbackApiKey: Boolean(v.fallbackApiKey),
    };
  }

  async saveConfig(
    tenantId: string,
    dto: AiAssistantConfigDto,
    userId: string,
  ): Promise<AiAssistantConfigPublic> {
    if (dto.clearFallback) {
      await this.prisma.configuration.deleteMany({
        where: { tenantId, key: { in: FALLBACK_KEYS } },
      });
    }
    const entries: Array<[string, string, string]> = [];
    if (dto.provider !== undefined) {
      entries.push([
        KEY_PROVIDER,
        dto.provider,
        "Proveedor IA del asistente Chefchek",
      ]);
    }
    if (dto.model !== undefined) {
      entries.push([KEY_MODEL, dto.model, "Modelo IA del asistente Chefchek"]);
    }
    // apiKey vacía/omitida → conservar la existente (mismo patrón que SMTP/OCR).
    if (dto.apiKey !== undefined && dto.apiKey !== "") {
      entries.push([
        KEY_API_KEY,
        encryptSecret(dto.apiKey, SALT),
        "API key del proveedor IA del asistente (cifrada)",
      ]);
    }
    // Respaldo: mismo criterio (omitido = conservar). Quitarlo va por clearFallback.
    if (!dto.clearFallback && dto.fallbackProvider !== undefined) {
      entries.push([
        KEY_FALLBACK_PROVIDER,
        dto.fallbackProvider,
        "Proveedor IA de respaldo del asistente Chefchek",
      ]);
    }
    if (!dto.clearFallback && dto.fallbackModel !== undefined) {
      entries.push([
        KEY_FALLBACK_MODEL,
        dto.fallbackModel,
        "Modelo IA de respaldo del asistente Chefchek",
      ]);
    }
    if (!dto.clearFallback && dto.fallbackApiKey) {
      entries.push([
        KEY_FALLBACK_API_KEY,
        encryptSecret(dto.fallbackApiKey, SALT),
        "API key del proveedor IA de respaldo del asistente (cifrada)",
      ]);
    }

    if (entries.length) {
      await this.prisma.$transaction(
        entries.map(([key, value, description]) =>
          this.prisma.configuration.upsert({
            where: { tenantId_key: { tenantId, key } },
            create: {
              tenantId,
              key,
              value,
              category: ASSISTANT_CATEGORY,
              description,
              updatedBy: userId,
            },
            update: { value, updatedBy: userId },
          }),
        ),
      );
    }
    return this.getPublicConfig(tenantId);
  }

  /**
   * Resuelve la config completa (con la key descifrada) para que el
   * orquestador (AiAssistantService) pueda llamar al proveedor. Devuelve
   * null si falta proveedor, modelo o key — el llamador debe degradar con
   * el mensaje de "configura tu proveedor" en ese caso.
   */
  async resolveForRequest(
    tenantId: string,
  ): Promise<AiAssistantConfigResolved | null> {
    const v = await this.readValues(tenantId);
    if (!v.provider || !v.model || !v.apiKey) {
      return null;
    }
    const primary = {
      provider: v.provider as AiAssistantProvider,
      model: v.model,
      apiKey: decryptSecret(v.apiKey, SALT),
    };
    const fallback = this.resolveFallback(v, primary);
    return fallback ? { ...primary, fallback } : primary;
  }

  /** Respaldo completo y distinto del principal; si no, undefined. */
  private resolveFallback(
    v: StoredValues,
    primary: AiAssistantTarget,
  ): AiAssistantTarget | undefined {
    if (!v.fallbackProvider || !v.fallbackModel || !v.fallbackApiKey) {
      return undefined;
    }
    if (
      v.fallbackProvider === primary.provider &&
      v.fallbackModel === primary.model
    ) {
      return undefined;
    }
    return {
      provider: v.fallbackProvider as AiAssistantProvider,
      model: v.fallbackModel,
      apiKey: decryptSecret(v.fallbackApiKey, SALT),
    };
  }

  private async readValues(tenantId: string): Promise<StoredValues> {
    const rows = await this.prisma.configuration.findMany({
      where: { tenantId, key: { in: ALL_KEYS } },
    });
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      provider: byKey[KEY_PROVIDER],
      model: byKey[KEY_MODEL],
      apiKey: byKey[KEY_API_KEY],
      fallbackProvider: byKey[KEY_FALLBACK_PROVIDER],
      fallbackModel: byKey[KEY_FALLBACK_MODEL],
      fallbackApiKey: byKey[KEY_FALLBACK_API_KEY],
    };
  }
}
