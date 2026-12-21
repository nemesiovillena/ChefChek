import { useApiQuery, useApiMutation, useInvalidateQueries } from './use-api';
import type { AiAssistantProvider } from '@/lib/ai-models';

/**
 * Configuración del proveedor IA del asistente "ChefChek", guardada por
 * tenant en el servidor (proveedor + modelo + API key cifrada). Config
 * propia, independiente de use-ocr-config (dominio distinto: chat de
 * negocio vs. extracción de albaranes).
 */
export type { AiAssistantProvider };

export interface AiAssistantConfig {
  provider: AiAssistantProvider | null;
  model: string | null;
  hasApiKey: boolean;
  /** Proveedor, modelo y clave presentes: se puede llamar a la IA. */
  isReady: boolean;
  /** Modelo de respaldo: se usa si el principal falla. */
  fallbackProvider: AiAssistantProvider | null;
  fallbackModel: string | null;
  hasFallbackApiKey: boolean;
}

export interface AiAssistantConfigInput {
  provider?: AiAssistantProvider;
  model?: string;
  apiKey?: string; // omitir para conservar la key guardada
  fallbackProvider?: AiAssistantProvider;
  fallbackModel?: string;
  fallbackApiKey?: string; // omitir para conservar la key de respaldo guardada
  clearFallback?: boolean; // quitar el modelo de respaldo
}

const AI_ASSISTANT_CONFIG_KEY = ['ai-assistant-config'];

export function useAiAssistantConfig() {
  return useApiQuery<AiAssistantConfig>(AI_ASSISTANT_CONFIG_KEY, '/v1/ai-assistant/config');
}

export function useSaveAiAssistantConfig() {
  const invalidateQueries = useInvalidateQueries();
  return useApiMutation<AiAssistantConfig, AiAssistantConfigInput>(
    '/v1/ai-assistant/config',
    'PUT',
    {
      onSuccess: () => {
        invalidateQueries([AI_ASSISTANT_CONFIG_KEY]);
      },
    },
  );
}
