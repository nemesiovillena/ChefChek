import { Logger } from "@nestjs/common";
import {
  AiAssistantConfigResolved,
  AiAssistantProvider,
} from "./config/dto/ai-assistant-config.dto";
import {
  ChatMessage,
  ProviderAdapter,
  ProviderChatResult,
  ToolSchema,
} from "./providers/provider-adapter.interface";

/**
 * Llama al proveedor principal del asistente y, si falla por cualquier motivo
 * (saturación, modelo retirado, clave o cuota), reintenta una vez con el modelo
 * de respaldo configurado. Si no hay respaldo, o también falla, relanza el error
 * del último intento para que el llamador muestre su mensaje.
 */
export async function chatWithFallback(
  adapters: Record<AiAssistantProvider, ProviderAdapter>,
  config: AiAssistantConfigResolved,
  messages: ChatMessage[],
  tools: ToolSchema[],
  logger: Logger,
): Promise<ProviderChatResult> {
  try {
    return await adapters[config.provider].chat(
      config.apiKey,
      config.model,
      messages,
      tools,
    );
  } catch (e: any) {
    const fallback = config.fallback;
    if (!fallback) {
      throw e;
    }
    logger.warn(
      `Fallo en ${config.provider}/${config.model}; se reintenta con respaldo ${fallback.provider}/${fallback.model}: ${e?.message ?? e}`,
    );
    return adapters[fallback.provider].chat(
      fallback.apiKey,
      fallback.model,
      messages,
      tools,
    );
  }
}
