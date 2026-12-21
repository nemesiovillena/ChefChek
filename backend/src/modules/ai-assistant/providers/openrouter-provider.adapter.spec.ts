import { BadGatewayException } from "@nestjs/common";
import { OpenRouterProviderAdapter } from "./openrouter-provider.adapter";

describe("OpenRouterProviderAdapter", () => {
  let adapter: OpenRouterProviderAdapter;
  const originalFetch = global.fetch;

  beforeEach(() => {
    adapter = new OpenRouterProviderAdapter();
  });
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("llama al endpoint de OpenRouter con Bearer y el slug del modelo", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { role: "assistant", content: "Hola." } }],
      }),
    });
    global.fetch = fetchMock as any;

    const result = await adapter.chat(
      "sk-or-v1-x",
      "anthropic/claude-haiku-4.5",
      [{ role: "user", content: "hola" }],
      [],
    );

    expect(result).toEqual({ content: "Hola.", toolCalls: undefined });
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://openrouter.ai/api/v1/chat/completions",
    );
    expect((fetchMock.mock.calls[0][1] as any).headers.Authorization).toBe(
      "Bearer sk-or-v1-x",
    );
    expect(JSON.parse((fetchMock.mock.calls[0][1] as any).body).model).toBe(
      "anthropic/claude-haiku-4.5",
    );
  });

  it("etiqueta los errores como OpenRouter", async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => "Invalid API key",
    }) as any;

    await expect(
      adapter.chat(
        "sk-bad",
        "openai/gpt-4o-mini",
        [{ role: "user", content: "?" }],
        [],
      ),
    ).rejects.toThrow(/OpenRouter respondió 401/);
    await expect(
      adapter.chat(
        "sk-bad",
        "openai/gpt-4o-mini",
        [{ role: "user", content: "?" }],
        [],
      ),
    ).rejects.toThrow(BadGatewayException);
  });
});
