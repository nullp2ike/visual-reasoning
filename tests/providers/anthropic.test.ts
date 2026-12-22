import { describe, it, expect, vi, beforeEach } from "vitest";
import { AnthropicDriver } from "../../src/providers/anthropic.js";
import {
  VisualAIAuthError,
  VisualAIRateLimitError,
  VisualAIProviderError,
  VisualAITruncationError,
} from "../../src/errors.js";
import type { NormalizedImage } from "../../src/types.js";

const mockCreate = vi.fn();

let capturedAnthropicOptions: Record<string, unknown> | undefined;

vi.mock("@anthropic-ai/sdk", () => ({
  default: class MockAnthropic {
    constructor(opts: Record<string, unknown>) {
      capturedAnthropicOptions = opts;
    }
    messages = { create: mockCreate };
  },
}));

function makeImage(): NormalizedImage {
  return {
    data: Buffer.from("fake"),
    mimeType: "image/png",
    base64: "ZmFrZQ==",
  };
}

describe("AnthropicDriver", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends image and prompt, returns text and usage", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: '{"pass": true, "reasoning": "ok"}' }],
      usage: { input_tokens: 100, output_tokens: 50 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      maxTokens: 4096,
    });
    const result = await driver.sendMessage([makeImage()], "Check this");

    expect(result.text).toBe('{"pass": true, "reasoning": "ok"}');
    expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 50 });

    expect(mockCreate).toHaveBeenCalledOnce();
    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("model", "claude-sonnet-4-6");
  });

  it("never sends cache_control (prompt caching is not requested)", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 100, output_tokens: 50 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      maxTokens: 4096,
    });
    await driver.sendMessage([makeImage()], "test");

    const args = mockCreate.mock.calls[0]![0] as {
      messages: { content: Record<string, unknown>[] }[];
    };
    for (const block of args.messages[0]!.content) {
      expect(block).not.toHaveProperty("cache_control");
    }
  });

  it("reports cache_read_input_tokens as cachedInputTokens", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      // Anthropic reports cache reads in their own bucket, NOT inside
      // input_tokens (unlike OpenAI, where cached_tokens is a subset). We
      // surface the bucket verbatim and leave inputTokens untouched.
      usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 1800 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      maxTokens: 4096,
    });
    const result = await driver.sendMessage([makeImage()], "test");
    expect(result.usage).toEqual({
      inputTokens: 100,
      outputTokens: 50,
      cachedInputTokens: 1800,
    });
  });

  it("omits cached input tokens when not present", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 100, output_tokens: 50 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      maxTokens: 4096,
    });
    const result = await driver.sendMessage([makeImage()], "test");
    expect(result.usage).not.toHaveProperty("cachedInputTokens");
  });

  it("formats image as base64 with media_type", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      maxTokens: 4096,
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    const messages = callArgs.messages as { content: Record<string, unknown>[] }[];
    const imageBlock = messages[0]!.content[0]!;
    expect(imageBlock).toEqual({
      type: "image",
      source: {
        type: "base64",
        media_type: "image/png",
        data: "ZmFrZQ==",
      },
    });
  });

  it("ignores imageDetail — Claude has no detail parameter", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      maxTokens: 4096,
      imageDetail: "high",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    const messages = callArgs.messages as { content: Record<string, unknown>[] }[];
    // Image block is unchanged (no detail field) and no top-level resolution knob is sent.
    expect(messages[0]!.content[0]).toEqual({
      type: "image",
      source: { type: "base64", media_type: "image/png", data: "ZmFrZQ==" },
    });
    expect(callArgs).not.toHaveProperty("mediaResolution");
  });

  it("sends multiple images", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      maxTokens: 4096,
    });
    await driver.sendMessage([makeImage(), makeImage()], "compare");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    const messages = callArgs.messages as { content: Record<string, unknown>[] }[];
    // 2 images + 1 text block
    expect(messages[0]!.content).toHaveLength(3);
  });

  it("uses custom model", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-opus-4-6",
      maxTokens: 4096,
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("model", "claude-opus-4-6");
  });

  it("maps 401 to VisualAIAuthError", async () => {
    const err = Object.assign(new Error("Unauthorized"), { status: 401 });
    mockCreate.mockRejectedValueOnce(err);

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      maxTokens: 4096,
    });
    await expect(driver.sendMessage([makeImage()], "test")).rejects.toThrow(VisualAIAuthError);
  });

  it("maps 429 to VisualAIRateLimitError", async () => {
    const err = Object.assign(new Error("Rate limited"), {
      status: 429,
      headers: { "retry-after": "30" },
    });
    mockCreate.mockRejectedValueOnce(err);

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      maxTokens: 4096,
    });
    await expect(driver.sendMessage([makeImage()], "test")).rejects.toThrow(VisualAIRateLimitError);
  });

  it("maps 500 to VisualAIProviderError", async () => {
    const err = Object.assign(new Error("Server error"), { status: 500 });
    mockCreate.mockRejectedValueOnce(err);

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      maxTokens: 4096,
    });
    await expect(driver.sendMessage([makeImage()], "test")).rejects.toThrow(VisualAIProviderError);
  });

  it("includes thinking and output_config when reasoningEffort is set", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      maxTokens: 4096,
      reasoningEffort: "high",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("thinking", { type: "adaptive" });
    expect(callArgs).toHaveProperty("output_config", { effort: "high" });
  });

  it("maps xhigh reasoning effort to max for Opus 4.6", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-opus-4-6",
      maxTokens: 4096,
      reasoningEffort: "xhigh",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("thinking", { type: "adaptive" });
    expect(callArgs).toHaveProperty("output_config", { effort: "max" });
  });

  it("maps xhigh reasoning effort to xhigh for Opus 4.7", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-opus-4-7",
      maxTokens: 4096,
      reasoningEffort: "xhigh",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("thinking", { type: "adaptive" });
    expect(callArgs).toHaveProperty("output_config", { effort: "xhigh" });
  });

  it("maps xhigh reasoning effort to xhigh for Opus 4.8", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-opus-4-8",
      maxTokens: 4096,
      reasoningEffort: "xhigh",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("output_config", { effort: "xhigh" });
  });

  it("maps xhigh reasoning effort to xhigh for Opus 5.6", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-opus-5-6",
      maxTokens: 4096,
      reasoningEffort: "xhigh",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("thinking", { type: "adaptive" });
    expect(callArgs).toHaveProperty("output_config", { effort: "xhigh" });
  });

  it("maps xhigh reasoning effort to xhigh for Sonnet 5.6", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-5-6",
      maxTokens: 4096,
      reasoningEffort: "xhigh",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("thinking", { type: "adaptive" });
    expect(callArgs).toHaveProperty("output_config", { effort: "xhigh" });
  });

  it("maps xhigh reasoning effort to xhigh for Sonnet 5.5", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-5-5",
      maxTokens: 4096,
      reasoningEffort: "xhigh",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("thinking", { type: "adaptive" });
    expect(callArgs).toHaveProperty("output_config", { effort: "xhigh" });
  });

  it("maps xhigh reasoning effort to xhigh for Sonnet 5", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-5",
      maxTokens: 4096,
      reasoningEffort: "xhigh",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("output_config", { effort: "xhigh" });
  });

  it("maps xhigh reasoning effort to xhigh for Opus 5.5", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-opus-5-5",
      maxTokens: 4096,
      reasoningEffort: "xhigh",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("output_config", { effort: "xhigh" });
  });

  it("maps xhigh reasoning effort to xhigh for Opus 5", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-opus-5",
      maxTokens: 4096,
      reasoningEffort: "xhigh",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("output_config", { effort: "xhigh" });
  });

  it("maps xhigh reasoning effort to xhigh for Fable 5", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-fable-5",
      maxTokens: 4096,
      reasoningEffort: "xhigh",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("output_config", { effort: "xhigh" });
  });

  it("passes high reasoning effort through unchanged on Opus 4.7", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-opus-4-7",
      maxTokens: 4096,
      reasoningEffort: "high",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("output_config", { effort: "high" });
  });

  it("uses adaptive thinking and passes xhigh through for Haiku 5.5", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-haiku-5-5",
      maxTokens: 4096,
      reasoningEffort: "xhigh",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    // Unlike Haiku 4.5, Haiku 5.5 rejects budget_tokens with a 400.
    expect(callArgs).toHaveProperty("thinking", { type: "adaptive" });
    expect(callArgs).toHaveProperty("output_config", { effort: "xhigh" });
    expect(callArgs.max_tokens).toBe(4096);
  });

  it("uses budget-based thinking for Haiku 4.5, which rejects adaptive thinking", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-haiku-4-5",
      maxTokens: 4096,
      reasoningEffort: "medium",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("thinking", { type: "enabled", budget_tokens: 4096 });
    expect(callArgs).not.toHaveProperty("output_config");
  });

  it("uses the low thinking budget for minimal effort on budget-based models", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-haiku-4-5",
      maxTokens: 4096,
      reasoningEffort: "minimal",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("thinking", { type: "enabled", budget_tokens: 1024 });
  });

  it("raises max_tokens above the thinking budget for budget-based models", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-haiku-4-5",
      maxTokens: 4096,
      reasoningEffort: "xhigh",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("thinking", { type: "enabled", budget_tokens: 16384 });
    // Budget tokens share the max_tokens budget, so the cap must exceed the budget.
    expect(callArgs.max_tokens).toBe(16384 + 4096);
  });

  it("keeps a user-set max_tokens when it already exceeds the thinking budget", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-haiku-4-5",
      maxTokens: 32768,
      reasoningEffort: "low",
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).toHaveProperty("thinking", { type: "enabled", budget_tokens: 1024 });
    expect(callArgs.max_tokens).toBe(32768);
  });

  it("does not include thinking params when reasoningEffort is not set", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: "{}" }],
      usage: { input_tokens: 0, output_tokens: 0 },
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      maxTokens: 4096,
    });
    await driver.sendMessage([makeImage()], "test");

    const callArgs = mockCreate.mock.calls[0]![0] as Record<string, unknown>;
    expect(callArgs).not.toHaveProperty("thinking");
    expect(callArgs).not.toHaveProperty("output_config");
  });

  it("throws VisualAIAuthError when no API key", async () => {
    const originalEnv = process.env.ANTHROPIC_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;

    const driver = new AnthropicDriver({
      apiKey: undefined,
      model: "claude-sonnet-4-6",
      maxTokens: 4096,
    });
    await expect(driver.sendMessage([makeImage()], "test")).rejects.toThrow(VisualAIAuthError);

    process.env.ANTHROPIC_API_KEY = originalEnv;
  });

  it("throws VisualAITruncationError when stop_reason is max_tokens", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: '{"pass": tr' }],
      usage: { input_tokens: 100, output_tokens: 4096 },
      stop_reason: "max_tokens",
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      maxTokens: 4096,
    });

    const err = await driver.sendMessage([makeImage()], "test").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(VisualAITruncationError);
    const truncErr = err as VisualAITruncationError;
    expect(truncErr.code).toBe("RESPONSE_TRUNCATED");
    expect(truncErr.partialResponse).toBe('{"pass": tr');
    expect(truncErr.maxTokens).toBe(4096);
  });

  it("does not throw on stop_reason end_turn", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: '{"pass": true}' }],
      usage: { input_tokens: 100, output_tokens: 50 },
      stop_reason: "end_turn",
    });

    const driver = new AnthropicDriver({
      apiKey: "test-key",
      model: "claude-sonnet-4-6",
      maxTokens: 4096,
    });
    const result = await driver.sendMessage([makeImage()], "test");
    expect(result.text).toBe('{"pass": true}');
  });

  it("forwards timeout to the Anthropic client", async () => {
    mockCreate.mockResolvedValueOnce({
      content: [{ type: "text", text: '{"pass":true}' }],
      usage: { input_tokens: 10, output_tokens: 5 },
      stop_reason: "end_turn",
    });
    const driver = new AnthropicDriver({
      apiKey: "k",
      model: "claude-sonnet-4-6",
      maxTokens: 100,
      timeout: 45_000,
    });
    await driver.sendMessage([makeImage()], "p");
    expect(capturedAnthropicOptions?.timeout).toBe(45_000);
  });
});
