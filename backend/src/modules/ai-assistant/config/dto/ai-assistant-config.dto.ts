import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";

export const AI_ASSISTANT_PROVIDERS = [
  "openai",
  "gemini",
  "anthropic",
  "opencode",
  "openrouter",
] as const;
export type AiAssistantProvider = (typeof AI_ASSISTANT_PROVIDERS)[number];

/**
 * Configuración del proveedor IA del asistente "Chefchek", guardada por tenant.
 * Todos los campos son opcionales: omitirlos deja el valor existente tal cual
 * (permite cambiar de modelo sin retipear la API key, y viceversa) — mismo
 * comportamiento que OcrConfigDto.
 */
export class AiAssistantConfigDto {
  @IsIn(AI_ASSISTANT_PROVIDERS)
  @IsOptional()
  provider?: AiAssistantProvider;

  @IsString()
  @MaxLength(100)
  @IsOptional()
  model?: string;

  /** API key del proveedor. Vacío/undefined = conservar la existente. */
  @IsString()
  @MaxLength(512)
  @IsOptional()
  apiKey?: string;

  /** Modelo de respaldo: se usa si el principal falla. Va con su propia key. */
  @IsIn(AI_ASSISTANT_PROVIDERS)
  @IsOptional()
  fallbackProvider?: AiAssistantProvider;

  @IsString()
  @MaxLength(100)
  @IsOptional()
  fallbackModel?: string;

  /** API key del proveedor de respaldo. Vacío/undefined = conservar la existente. */
  @IsString()
  @MaxLength(512)
  @IsOptional()
  fallbackApiKey?: string;

  /** true = quitar el modelo de respaldo guardado. */
  @IsBoolean()
  @IsOptional()
  clearFallback?: boolean;
}

/** Vista pública de la config: nunca expone la API key, solo si hay una guardada. */
export interface AiAssistantConfigPublic {
  provider: AiAssistantProvider | null;
  model: string | null;
  hasApiKey: boolean;
  /** Proveedor, modelo y clave presentes: se puede llamar a la IA. */
  isReady: boolean;
  fallbackProvider: AiAssistantProvider | null;
  fallbackModel: string | null;
  hasFallbackApiKey: boolean;
}

/** Destino de llamada ya resuelto (con la key descifrada). */
export interface AiAssistantTarget {
  provider: AiAssistantProvider;
  model: string;
  apiKey: string;
}

/** Vista interna resuelta (con las keys descifradas) para el orquestador. */
export interface AiAssistantConfigResolved extends AiAssistantTarget {
  /** Respaldo a usar si el principal falla. Ausente si no hay uno distinto. */
  fallback?: AiAssistantTarget;
}
