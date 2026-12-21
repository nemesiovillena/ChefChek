import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { AiAssistantConfigService } from "./config/ai-assistant-config.service";
import {
  AiAssistantConfigResolved,
  AiAssistantProvider,
} from "./config/dto/ai-assistant-config.dto";
import { OpenAiProviderAdapter } from "./providers/openai-provider.adapter";
import { GeminiProviderAdapter } from "./providers/gemini-provider.adapter";
import { AnthropicProviderAdapter } from "./providers/anthropic-provider.adapter";
import { OpenCodeProviderAdapter } from "./providers/opencode-provider.adapter";
import { OpenRouterProviderAdapter } from "./providers/openrouter-provider.adapter";
import {
  ChatMessage,
  ChatOptions,
  ProviderAdapter,
  ProviderChatResult,
} from "./providers/provider-adapter.interface";
import { toUserFacingProviderError } from "./provider-error-message.util";

export const AI_NOT_CONFIGURED_MESSAGE =
  "Configura el proveedor de IA en Configuración → Asistente IA (proveedor, modelo y API key).";

/** Fallo de la llamada al proveedor, ya con un mensaje apto para el usuario. */
export class AssistantCompletionError extends Error {}

/**
 * Llamada única a la IA del tenant, sin tools ni conversación: para otros
 * módulos que necesitan que el modelo transforme un contenido (p. ej. captura
 * de recetas). Usa la misma configuración y adaptadores que el chat.
 */
@Injectable()
export class AssistantCompletionService {
  private readonly logger = new Logger(AssistantCompletionService.name);
  private readonly adapters: Record<AiAssistantProvider, ProviderAdapter>;

  constructor(
    private readonly configService: AiAssistantConfigService,
    openai: OpenAiProviderAdapter,
    gemini: GeminiProviderAdapter,
    anthropic: AnthropicProviderAdapter,
    opencode: OpenCodeProviderAdapter,
    openrouter: OpenRouterProviderAdapter,
  ) {
    this.adapters = { openai, gemini, anthropic, opencode, openrouter };
  }

  /** Lanza 400 con un mensaje accionable si falta proveedor, modelo o clave. */
  async assertConfigured(tenantId: string): Promise<void> {
    const config = await this.configService.resolveForRequest(tenantId);
    if (!config) {
      throw new BadRequestException(AI_NOT_CONFIGURED_MESSAGE);
    }
  }

  async complete(
    tenantId: string,
    messages: ChatMessage[],
    options?: ChatOptions,
  ): Promise<ProviderChatResult> {
    const config = await this.configService.resolveForRequest(tenantId);
    if (!config) {
      throw new AssistantCompletionError(AI_NOT_CONFIGURED_MESSAGE);
    }
    return this.completeWith(config, messages, options);
  }

  /**
   * Igual que `complete` pero con una config ya resuelta. Lo usan los módulos
   * que tienen su propia config de IA (p. ej. captura de recetas) y solo caen a
   * la del asistente como respaldo. `settingsLocation` es la pantalla donde se
   * configuró esa config, para que el mensaje de error mande al sitio correcto.
   */
  async completeWith(
    config: AiAssistantConfigResolved,
    messages: ChatMessage[],
    options?: ChatOptions,
    settingsLocation?: string,
  ): Promise<ProviderChatResult> {
    try {
      return await this.callProvider(
        config.provider,
        config.apiKey,
        config.model,
        messages,
        options,
      );
    } catch (e: any) {
      // Proveedor y modelo sí; nunca la API key ni el contenido enviado.
      this.logger.error(
        `complete falló (provider=${config.provider}, model=${config.model}): ${e?.message ?? e}`,
        e?.stack,
      );
      const fallback = config.fallback;
      if (fallback) {
        this.logger.warn(
          `Se reintenta con respaldo ${fallback.provider}/${fallback.model}.`,
        );
        try {
          return await this.callProvider(
            fallback.provider,
            fallback.apiKey,
            fallback.model,
            messages,
            options,
          );
        } catch (fallbackError: any) {
          this.logger.error(
            `complete con respaldo falló (provider=${fallback.provider}, model=${fallback.model}): ${fallbackError?.message ?? fallbackError}`,
          );
          e = fallbackError;
        }
      }
      throw new AssistantCompletionError(
        toUserFacingProviderError(e, settingsLocation),
      );
    }
  }

  private callProvider(
    provider: AiAssistantProvider,
    apiKey: string,
    model: string,
    messages: ChatMessage[],
    options?: ChatOptions,
  ): Promise<ProviderChatResult> {
    return this.adapters[provider].chat(apiKey, model, messages, [], options);
  }
}
