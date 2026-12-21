import { Injectable } from "@nestjs/common";
import { OpenAiProviderAdapter } from "./openai-provider.adapter";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

/**
 * Adaptador para OpenRouter (https://openrouter.ai), router de modelos con API
 * compatible con la Chat Completions de OpenAI. Reutiliza la traducción de
 * mensajes, tools y adjuntos del adaptador de OpenAI; el `model` es el slug
 * del router (p. ej. `openai/gpt-4o-mini`).
 */
@Injectable()
export class OpenRouterProviderAdapter extends OpenAiProviderAdapter {
  protected readonly url: string = OPENROUTER_URL;
  protected readonly providerLabel: string = "OpenRouter";
}
