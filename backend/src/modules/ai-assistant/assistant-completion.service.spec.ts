import { BadRequestException } from "@nestjs/common";
import {
  AI_NOT_CONFIGURED_MESSAGE,
  AssistantCompletionError,
  AssistantCompletionService,
} from "./assistant-completion.service";
import {
  MODEL_UNAVAILABLE_MESSAGE,
  PROVIDER_ERROR_MESSAGE,
  PROVIDER_OVERLOADED_MESSAGE,
  PROVIDER_QUOTA_MESSAGE,
} from "./provider-error-message.util";

describe("AssistantCompletionService", () => {
  const config = { resolveForRequest: jest.fn() };
  const openai = { chat: jest.fn() };
  const gemini = { chat: jest.fn() };
  const anthropic = { chat: jest.fn() };
  const opencode = { chat: jest.fn() };
  const openrouter = { chat: jest.fn() };
  let service: AssistantCompletionService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new AssistantCompletionService(
      config as any,
      openai as any,
      gemini as any,
      anthropic as any,
      opencode as any,
      openrouter as any,
    );
    jest.spyOn((service as any).logger, "error").mockImplementation(() => {});
  });

  it("llama al adaptador del proveedor configurado, sin tools y con las opciones", async () => {
    config.resolveForRequest.mockResolvedValue({
      provider: "gemini",
      model: "gemini-x",
      apiKey: "k",
    });
    gemini.chat.mockResolvedValue({ content: "{}" });
    const messages = [{ role: "user" as const, content: "hola" }];

    const result = await service.complete("t1", messages, {
      maxOutputTokens: 4096,
    });

    expect(result).toEqual({ content: "{}" });
    expect(gemini.chat).toHaveBeenCalledWith("k", "gemini-x", messages, [], {
      maxOutputTokens: 4096,
    });
    expect(openai.chat).not.toHaveBeenCalled();
  });

  it("enruta al adaptador de OpenCode Zen cuando el proveedor configurado es opencode", async () => {
    config.resolveForRequest.mockResolvedValue({
      provider: "opencode",
      model: "deepseek-v4-flash",
      apiKey: "sk-oc",
    });
    opencode.chat.mockResolvedValue({ content: "ok" });

    const result = await service.complete("t1", [
      { role: "user", content: "hola" },
    ]);

    expect(result).toEqual({ content: "ok" });
    expect(opencode.chat).toHaveBeenCalledWith(
      "sk-oc",
      "deepseek-v4-flash",
      [{ role: "user", content: "hola" }],
      [],
      undefined,
    );
  });

  it("enruta al adaptador de OpenRouter cuando el proveedor configurado es openrouter", async () => {
    config.resolveForRequest.mockResolvedValue({
      provider: "openrouter",
      model: "openai/gpt-4o-mini",
      apiKey: "sk-or-v1-x",
    });
    openrouter.chat.mockResolvedValue({ content: "ok" });

    const result = await service.complete("t1", [
      { role: "user", content: "hola" },
    ]);

    expect(result).toEqual({ content: "ok" });
    expect(openrouter.chat).toHaveBeenCalledWith(
      "sk-or-v1-x",
      "openai/gpt-4o-mini",
      [{ role: "user", content: "hola" }],
      [],
      undefined,
    );
  });

  it("assertConfigured lanza 400 accionable si la config está incompleta", async () => {
    config.resolveForRequest.mockResolvedValue(null);

    await expect(service.assertConfigured("t1")).rejects.toThrow(
      new BadRequestException(AI_NOT_CONFIGURED_MESSAGE),
    );
  });

  it.each([
    ["Gemini respondió 404: models/x not found", MODEL_UNAVAILABLE_MESSAGE],
    ["OpenAI respondió 503: overloaded", PROVIDER_OVERLOADED_MESSAGE],
    ["Gemini respondió 429: resource exhausted", PROVIDER_OVERLOADED_MESSAGE],
    [
      "Gemini respondió 429: You exceeded your current quota, please check your plan and billing details",
      PROVIDER_QUOTA_MESSAGE,
    ],
    [
      'OpenAI respondió 429: {"code":"insufficient_quota"}',
      PROVIDER_QUOTA_MESSAGE,
    ],
    [
      'Anthropic respondió 400: {"type":"invalid_request_error","message":"Your credit balance is too low to access the Anthropic API."}',
      PROVIDER_QUOTA_MESSAGE,
    ],
    [
      'Anthropic respondió 400: {"type":"invalid_request_error","message":"max_tokens: must be >= 1"}',
      PROVIDER_ERROR_MESSAGE,
    ],
    ['Anthropic respondió 401: {"secret":"sk-abc"}', PROVIDER_ERROR_MESSAGE],
  ])(
    "traduce el error del proveedor y nunca muestra el cuerpo crudo: %s",
    async (raw, expected) => {
      config.resolveForRequest.mockResolvedValue({
        provider: "openai",
        model: "m",
        apiKey: "k",
      });
      openai.chat.mockRejectedValue(new Error(raw));

      const error = await service
        .complete("t1", [{ role: "user", content: "x" }])
        .catch((e) => e);

      expect(error).toBeInstanceOf(AssistantCompletionError);
      expect(error.message).toBe(expected);
      expect(error.message).not.toContain("sk-abc");
    },
  );

  it("manda a la pantalla donde se configuró el modelo usado", async () => {
    openai.chat.mockRejectedValue(
      new Error("Gemini respondió 503: overloaded"),
    );

    const error = await service
      .completeWith(
        { provider: "openai", model: "m", apiKey: "k" } as any,
        [{ role: "user", content: "x" }],
        undefined,
        "Configuración → Captura de recetas",
      )
      .catch((e) => e);

    expect(error.message).toContain("saturado");
    expect(error.message).toContain("Configuración → Captura de recetas");
    expect(error.message).not.toContain("Asistente IA");
  });

  it("si falla el principal, reintenta una vez con el modelo de respaldo", async () => {
    config.resolveForRequest.mockResolvedValue({
      provider: "gemini",
      model: "gemini-x",
      apiKey: "k",
      fallback: { provider: "openrouter", model: "llama", apiKey: "k2" },
    });
    gemini.chat.mockRejectedValue(new Error("503 high demand"));
    openrouter.chat.mockResolvedValue({ content: "ok" });
    const r = await service.complete("t", [{ role: "user", content: "hola" }], {
      jsonMode: true,
    });
    expect(r.content).toBe("ok");
    expect(openrouter.chat).toHaveBeenCalledWith(
      "k2",
      "llama",
      [{ role: "user", content: "hola" }],
      [],
      { jsonMode: true },
    );
  });

  it("si fallan principal y respaldo, lanza el error del respaldo", async () => {
    config.resolveForRequest.mockResolvedValue({
      provider: "gemini",
      model: "gemini-x",
      apiKey: "k",
      fallback: { provider: "openrouter", model: "llama", apiKey: "k2" },
    });
    gemini.chat.mockRejectedValue(new Error("503"));
    openrouter.chat.mockRejectedValue(new Error("429 quota"));
    await expect(
      service.complete("t", [{ role: "user", content: "hola" }]),
    ).rejects.toBeInstanceOf(AssistantCompletionError);
    expect(openrouter.chat).toHaveBeenCalledTimes(1);
  });
});
