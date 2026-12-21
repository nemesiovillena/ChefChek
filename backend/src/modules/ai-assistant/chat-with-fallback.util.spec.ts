import { Logger } from "@nestjs/common";
import { chatWithFallback } from "./chat-with-fallback.util";
import { AiAssistantConfigResolved } from "./config/dto/ai-assistant-config.dto";

describe("chatWithFallback", () => {
  const messages = [{ role: "user" as const, content: "hola" }];
  const primary = { chat: jest.fn() };
  const backup = { chat: jest.fn() };
  const adapters = {
    openai: primary,
    gemini: { chat: jest.fn() },
    anthropic: { chat: jest.fn() },
    opencode: { chat: jest.fn() },
    openrouter: backup,
  } as any;
  const logger = { warn: jest.fn() } as unknown as Logger;

  const config: AiAssistantConfigResolved = {
    provider: "openai",
    model: "gpt-4o-mini",
    apiKey: "sk-main",
    fallback: {
      provider: "openrouter",
      model: "openai/gpt-4o-mini",
      apiKey: "sk-or",
    },
  };

  beforeEach(() => jest.resetAllMocks());

  it("usa el principal y no toca el respaldo si responde", async () => {
    primary.chat.mockResolvedValue({ content: "ok" });

    const result = await chatWithFallback(
      adapters,
      config,
      messages,
      [],
      logger,
    );

    expect(result).toEqual({ content: "ok" });
    expect(primary.chat).toHaveBeenCalledWith(
      "sk-main",
      "gpt-4o-mini",
      messages,
      [],
    );
    expect(backup.chat).not.toHaveBeenCalled();
  });

  it("reintenta con el respaldo cuando el principal falla", async () => {
    primary.chat.mockRejectedValue(new Error("503 saturado"));
    backup.chat.mockResolvedValue({ content: "desde respaldo" });

    const result = await chatWithFallback(
      adapters,
      config,
      messages,
      [],
      logger,
    );

    expect(result).toEqual({ content: "desde respaldo" });
    expect(backup.chat).toHaveBeenCalledWith(
      "sk-or",
      "openai/gpt-4o-mini",
      messages,
      [],
    );
    expect(logger.warn).toHaveBeenCalled();
  });

  it("relanza el error del principal si no hay respaldo", async () => {
    primary.chat.mockRejectedValue(new Error("404 modelo retirado"));

    await expect(
      chatWithFallback(
        adapters,
        { ...config, fallback: undefined },
        messages,
        [],
        logger,
      ),
    ).rejects.toThrow("404 modelo retirado");
    expect(backup.chat).not.toHaveBeenCalled();
  });

  it("relanza el error del respaldo si también falla", async () => {
    primary.chat.mockRejectedValue(new Error("503 saturado"));
    backup.chat.mockRejectedValue(new Error("401 clave inválida"));

    await expect(
      chatWithFallback(adapters, config, messages, [], logger),
    ).rejects.toThrow("401 clave inválida");
  });
});
