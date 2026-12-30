import { describe, it, expect } from "vitest";
import { calculateCost } from "../../src/core/pricing.js";

describe("calculateCost", () => {
  it("calculates cost for anthropic claude-fable-5-2", () => {
    const cost = calculateCost("anthropic", "claude-fable-5-2", 1000, 500);
    // 1000 * (8/1M) + 500 * (40/1M) = 0.008 + 0.02 = 0.028
    expect(cost).toBeCloseTo(0.028, 10);
  });

  it("calculates cost for anthropic claude-fable-5-1", () => {
    const cost = calculateCost("anthropic", "claude-fable-5-1", 1000, 500);
    // Priced identically to Fable 5: 1000 * (10/1M) + 500 * (50/1M) = 0.035
    expect(cost).toBeCloseTo(0.035, 10);
  });

  it("calculates cost for anthropic claude-fable-5", () => {
    const cost = calculateCost("anthropic", "claude-fable-5", 1000, 500);
    // 1000 * (10/1M) + 500 * (50/1M) = 0.01 + 0.025 = 0.035
    expect(cost).toBeCloseTo(0.035, 10);
  });

  it("calculates cost for anthropic claude-opus-5-6", () => {
    const cost = calculateCost("anthropic", "claude-opus-5-6", 1000, 500);
    // 1000 * (4/1M) + 500 * (20/1M) = 0.004 + 0.01 = 0.014
    expect(cost).toBeCloseTo(0.014, 10);
  });

  it("calculates cost for anthropic claude-sonnet-5-6", () => {
    const cost = calculateCost("anthropic", "claude-sonnet-5-6", 1000, 500);
    // 1000 * (2/1M) + 500 * (10/1M) = 0.002 + 0.005 = 0.007
    expect(cost).toBeCloseTo(0.007, 10);
  });

  it("calculates cost for anthropic claude-opus-5-5", () => {
    const cost = calculateCost("anthropic", "claude-opus-5-5", 1000, 500);
    // 1000 * (4/1M) + 500 * (20/1M) = 0.004 + 0.01 = 0.014
    expect(cost).toBeCloseTo(0.014, 10);
  });

  it("calculates cost for anthropic claude-opus-5", () => {
    const cost = calculateCost("anthropic", "claude-opus-5", 1000, 500);
    // 1000 * (5/1M) + 500 * (25/1M) = 0.005 + 0.0125 = 0.0175
    expect(cost).toBeCloseTo(0.0175, 10);
  });

  it("calculates cost for anthropic claude-opus-4-8", () => {
    const cost = calculateCost("anthropic", "claude-opus-4-8", 1000, 500);
    // 1000 * (5/1M) + 500 * (25/1M) = 0.005 + 0.0125 = 0.0175
    expect(cost).toBeCloseTo(0.0175, 10);
  });

  it("calculates cost for anthropic claude-sonnet-5-5", () => {
    const cost = calculateCost("anthropic", "claude-sonnet-5-5", 1000, 500);
    // 1000 * (2/1M) + 500 * (10/1M) = 0.002 + 0.005 = 0.007
    expect(cost).toBeCloseTo(0.007, 10);
  });

  it("calculates cost for anthropic claude-haiku-5-5", () => {
    const cost = calculateCost("anthropic", "claude-haiku-5-5", 1000, 500);
    // 1000 * (0.1/1M) + 500 * (0.5/1M) = 0.0001 + 0.00025 = 0.00035
    expect(cost).toBeCloseTo(0.00035, 10);
  });

  it("calculates cost for anthropic claude-sonnet-5", () => {
    const cost = calculateCost("anthropic", "claude-sonnet-5", 1000, 500);
    // 1000 * (3/1M) + 500 * (15/1M) = 0.003 + 0.0075 = 0.0105
    expect(cost).toBeCloseTo(0.0105, 10);
  });

  it("calculates cost for anthropic claude-opus-4-7", () => {
    const cost = calculateCost("anthropic", "claude-opus-4-7", 1000, 500);
    // 1000 * (5/1M) + 500 * (25/1M) = 0.005 + 0.0125 = 0.0175
    expect(cost).toBeCloseTo(0.0175, 10);
  });

  it("calculates cost for anthropic claude-sonnet-4-6", () => {
    const cost = calculateCost("anthropic", "claude-sonnet-4-6", 1000, 500);
    // 1000 * (3/1M) + 500 * (15/1M) = 0.003 + 0.0075 = 0.0105
    expect(cost).toBeCloseTo(0.0105, 10);
  });

  it("calculates cost for openai gpt-5-mini", () => {
    const cost = calculateCost("openai", "gpt-5-mini", 1000, 500);
    // 1000 * (0.25/1M) + 500 * (2/1M) = 0.00025 + 0.001 = 0.00125
    expect(cost).toBeCloseTo(0.00125, 10);
  });

  it("calculates cost for openai gpt-5.6-sol", () => {
    const cost = calculateCost("openai", "gpt-5.6-sol", 1000, 500);
    // 1000 * (5/1M) + 500 * (30/1M) = 0.005 + 0.015 = 0.02
    expect(cost).toBeCloseTo(0.02, 10);
  });

  it("calculates cost for openai gpt-5.6-terra", () => {
    const cost = calculateCost("openai", "gpt-5.6-terra", 1000, 500);
    // 1000 * (2/1M) + 500 * (12/1M) = 0.002 + 0.006 = 0.008
    expect(cost).toBeCloseTo(0.008, 10);
  });

  it("calculates cost for openai gpt-6.3-astra", () => {
    const cost = calculateCost("openai", "gpt-6.3-astra", 1000, 500);
    // 1000 * (8/1M) + 500 * (40/1M) = 0.0280000000
    expect(cost).toBeCloseTo(0.028, 10);
  });

  it("calculates cost for openai gpt-6.2-sol", () => {
    const cost = calculateCost("openai", "gpt-6.2-sol", 1000, 500);
    // 1000 * (2/1M) + 500 * (10/1M) = 0.0070000000
    expect(cost).toBeCloseTo(0.007, 10);
  });

  it("calculates cost for openai gpt-6-astra", () => {
    const cost = calculateCost("openai", "gpt-6-astra", 1000, 500);
    // 1000 * (10/1M) + 500 * (50/1M) = 0.01 + 0.025 = 0.035
    expect(cost).toBeCloseTo(0.035, 10);
  });

  it("calculates cost for openai gpt-6.1-terra", () => {
    const cost = calculateCost("openai", "gpt-6.1-terra", 1000, 500);
    // 1000 * (1/1M) + 500 * (5/1M) = 0.001 + 0.0025 = 0.0035
    expect(cost).toBeCloseTo(0.0035, 10);
  });

  it("calculates cost for openai gpt-6.1-sol", () => {
    const cost = calculateCost("openai", "gpt-6.1-sol", 1000, 500);
    // 1000 * (2/1M) + 500 * (10/1M) = 0.002 + 0.005 = 0.007
    expect(cost).toBeCloseTo(0.007, 10);
  });

  it("calculates cost for openai gpt-6-sol", () => {
    const cost = calculateCost("openai", "gpt-6-sol", 1000, 500);
    // 1000 * (2/1M) + 500 * (10/1M) = 0.002 + 0.005 = 0.007
    expect(cost).toBeCloseTo(0.007, 10);
  });

  it("calculates cost for openai gpt-6-luna", () => {
    const cost = calculateCost("openai", "gpt-6-luna", 1000, 500);
    // 1000 * (0.1/1M) + 500 * (0.5/1M) = 0.0001 + 0.00025 = 0.00035
    expect(cost).toBeCloseTo(0.00035, 10);
  });

  it("calculates cost for openai gpt-5.6-luna", () => {
    const cost = calculateCost("openai", "gpt-5.6-luna", 1000, 500);
    // 1000 * (0.2/1M) + 500 * (1.2/1M) = 0.0002 + 0.0006 = 0.0008
    expect(cost).toBeCloseTo(0.0008, 10);
  });

  it("calculates cost for openai gpt-5.5", () => {
    const cost = calculateCost("openai", "gpt-5.5", 1000, 500);
    // 1000 * (5/1M) + 500 * (30/1M) = 0.005 + 0.015 = 0.02
    expect(cost).toBeCloseTo(0.02, 10);
  });

  it("calculates cost for openai gpt-5.4-mini", () => {
    const cost = calculateCost("openai", "gpt-5.4-mini", 1000, 500);
    // 1000 * (0.75/1M) + 500 * (4.5/1M) = 0.00075 + 0.00225 = 0.003
    expect(cost).toBeCloseTo(0.003, 10);
  });

  it("calculates cost for openai gpt-5.4-nano", () => {
    const cost = calculateCost("openai", "gpt-5.4-nano", 1000, 500);
    // 1000 * (0.2/1M) + 500 * (1.25/1M) = 0.0002 + 0.000625 = 0.000825
    expect(cost).toBeCloseTo(0.000825, 10);
  });

  it("calculates cost for google gemini-4-helium", () => {
    const cost = calculateCost("google", "gemini-4-helium", 1000, 500);
    // 1000 * (1.5/1M) + 500 * (7.5/1M) = 0.0015 + 0.00375 = 0.00525
    expect(cost).toBeCloseTo(0.00525, 10);
  });

  it("calculates cost for google gemini-4-neon", () => {
    const cost = calculateCost("google", "gemini-4-neon", 1000, 500);
    // 1000 * (3/1M) + 500 * (15/1M) = 0.003 + 0.0075 = 0.0105
    expect(cost).toBeCloseTo(0.0105, 10);
  });

  it("calculates cost for google gemini-4-carbon", () => {
    const cost = calculateCost("google", "gemini-4-carbon", 1000, 500);
    // 1000 * (2/1M) + 500 * (10/1M) = 0.002 + 0.005 = 0.007
    expect(cost).toBeCloseTo(0.007, 10);
  });

  it("calculates cost for google gemini-4-hydrogen", () => {
    const cost = calculateCost("google", "gemini-4-hydrogen", 1000, 500);
    // 1000 * (1.5/1M) + 500 * (7.5/1M) = 0.0015 + 0.00375 = 0.00525
    expect(cost).toBeCloseTo(0.00525, 10);
  });

  it("calculates cost for openrouter qwen/qwen4-max", () => {
    const cost = calculateCost("openrouter", "qwen/qwen4-max", 1000, 500);
    // 1000 * (1.425/1M) + 500 * (4.275/1M) = 0.001425 + 0.0021375 = 0.0035625
    expect(cost).toBeCloseTo(0.0035625, 10);
  });

  it("calculates cost for google gemini-4-argon", () => {
    const cost = calculateCost("google", "gemini-4-argon", 1000, 500);
    // 1000 * (2/1M) + 500 * (10/1M) = 0.002 + 0.005 = 0.007
    expect(cost).toBeCloseTo(0.007, 10);
  });

  it("calculates cost for google gemini-3.8-flash", () => {
    const cost = calculateCost("google", "gemini-3.8-flash", 1000, 500);
    // 1000 * (0.75/1M) + 500 * (3.75/1M) = 0.00075 + 0.001875 = 0.002625
    expect(cost).toBeCloseTo(0.002625, 10);
  });

  it("calculates cost for google gemini-3.7-flash", () => {
    const cost = calculateCost("google", "gemini-3.7-flash", 1000, 500);
    // 1000 * (0.75/1M) + 500 * (3.75/1M) = 0.00075 + 0.001875 = 0.002625
    expect(cost).toBeCloseTo(0.002625, 10);
  });

  it("calculates cost for google gemini-3.6-flash", () => {
    const cost = calculateCost("google", "gemini-3.6-flash", 1000, 500);
    // 1000 * (1.5/1M) + 500 * (7.5/1M) = 0.0015 + 0.00375 = 0.00525
    expect(cost).toBeCloseTo(0.00525, 10);
  });

  it("calculates cost for google gemini-3.5-flash", () => {
    const cost = calculateCost("google", "gemini-3.5-flash", 1000, 500);
    // 1000 * (1.5/1M) + 500 * (9/1M) = 0.0015 + 0.0045 = 0.006
    expect(cost).toBeCloseTo(0.006, 10);
  });

  it("calculates cost for google gemini-3.5-flash-lite", () => {
    const cost = calculateCost("google", "gemini-3.5-flash-lite", 1000, 500);
    // 1000 * (0.3/1M) + 500 * (2.5/1M) = 0.0003 + 0.00125 = 0.00155
    expect(cost).toBeCloseTo(0.00155, 10);
  });

  it("calculates cost for google gemini-3.1-flash-lite", () => {
    const cost = calculateCost("google", "gemini-3.1-flash-lite", 1000, 500);
    // 1000 * (0.25/1M) + 500 * (1.5/1M) = 0.00025 + 0.00075 = 0.001
    expect(cost).toBeCloseTo(0.001, 10);
  });

  it("calculates cost for google gemini-3-flash-preview", () => {
    const cost = calculateCost("google", "gemini-3-flash-preview", 1000, 500);
    // 1000 * (0.5/1M) + 500 * (3/1M) = 0.0005 + 0.0015 = 0.002
    expect(cost).toBeCloseTo(0.002, 10);
  });

  it("calculates cost for openrouter meta/muse-spark-1.3", () => {
    const cost = calculateCost("openrouter", "meta/muse-spark-1.3", 1000, 500);
    // 1000 * (1.25/1M) + 500 * (4.25/1M) = 0.00125 + 0.002125 = 0.003375
    expect(cost).toBeCloseTo(0.003375, 10);
  });

  it("calculates cost for openrouter meta/muse-spark-1.3-contributor", () => {
    const cost = calculateCost("openrouter", "meta/muse-spark-1.3-contributor", 1000, 500);
    // 1000 * (0.1/1M) + 500 * (0.2/1M) = 0.0001 + 0.0001 = 0.0002
    expect(cost).toBeCloseTo(0.0002, 10);
  });

  it("calculates cost for openrouter meta/muse-wonder", () => {
    const cost = calculateCost("openrouter", "meta/muse-wonder", 1000, 500);
    // 1000 * (4/1M) + 500 * (20/1M) = 0.004 + 0.01 = 0.014
    expect(cost).toBeCloseTo(0.014, 10);
  });

  it("calculates cost for openrouter nvidia/nemotron-3.5-super-vl", () => {
    const cost = calculateCost("openrouter", "nvidia/nemotron-3.5-super-vl", 1000, 500);
    // 1000 * (0.15/1M) + 500 * (0.5/1M) = 0.00015 + 0.00025 = 0.0004
    expect(cost).toBeCloseTo(0.0004, 10);
  });

  it("calculates cost for openrouter deepseek/deepseek-v4.1-flash-1017", () => {
    const cost = calculateCost("openrouter", "deepseek/deepseek-v4.1-flash-1017", 1000, 500);
    // 1000 * (0.15/1M) + 500 * (0.6/1M) = 0.00015 + 0.0003 = 0.00045
    expect(cost).toBeCloseTo(0.00045, 10);
  });

  it("calculates cost for openrouter deepseek/deepseek-v4.1-flash-1214", () => {
    const cost = calculateCost("openrouter", "deepseek/deepseek-v4.1-flash-1214", 1000, 500);
    // 1000 * (0.15/1M) + 500 * (0.6/1M) = 0.00015 + 0.0003 = 0.00045
    expect(cost).toBeCloseTo(0.00045, 10);
  });

  it("calculates cost for openrouter meta/muse-glimmer-1.5", () => {
    const cost = calculateCost("openrouter", "meta/muse-glimmer-1.5", 1000, 500);
    // 1000 * (0.3/1M) + 500 * (1.2/1M) = 0.0003 + 0.0006 = 0.0009
    expect(cost).toBeCloseTo(0.0009, 10);
  });

  it("calculates cost for openrouter minimax/minimax-m3.1-flash", () => {
    const cost = calculateCost("openrouter", "minimax/minimax-m3.1-flash", 1000, 500);
    // 1000 * (0.15/1M) + 500 * (0.6/1M) = 0.00015 + 0.0003 = 0.00045
    expect(cost).toBeCloseTo(0.00045, 10);
  });

  it("calculates cost for openrouter xiaomi/mimo-v2.6-pro", () => {
    const cost = calculateCost("openrouter", "xiaomi/mimo-v2.6-pro", 1000, 500);
    // 1000 * (0.435/1M) + 500 * (0.87/1M) = 0.000435 + 0.000435 = 0.00087
    expect(cost).toBeCloseTo(0.00087, 10);
  });

  it("calculates cost for openrouter x-ai/grok-4.7", () => {
    const cost = calculateCost("openrouter", "x-ai/grok-4.7", 1000, 500);
    // 1000 * (1.6/1M) + 500 * (4.8/1M) = 0.0016 + 0.0024 = 0.004
    expect(cost).toBeCloseTo(0.004, 10);
  });

  it("calculates cost for openrouter x-ai/grok-4.6", () => {
    const cost = calculateCost("openrouter", "x-ai/grok-4.6", 1000, 500);
    // 1000 * (2/1M) + 500 * (6/1M) = 0.002 + 0.003 = 0.005
    expect(cost).toBeCloseTo(0.005, 10);
  });

  it("calculates cost for openrouter x-ai/grok-4.5", () => {
    const cost = calculateCost("openrouter", "x-ai/grok-4.5", 1000, 500);
    // 1000 * (2/1M) + 500 * (6/1M) = 0.002 + 0.003 = 0.005
    expect(cost).toBeCloseTo(0.005, 10);
  });

  it("calculates cost for openrouter moonshotai/kimi-k3.1-pro", () => {
    const cost = calculateCost("openrouter", "moonshotai/kimi-k3.1-pro", 1000, 500);
    // 1000 * (2/1M) + 500 * (10/1M) = 0.0070000000
    expect(cost).toBeCloseTo(0.007, 10);
  });

  it("calculates cost for openrouter z-ai/glm-5.4", () => {
    const cost = calculateCost("openrouter", "z-ai/glm-5.4", 1000, 500);
    // 1000 * (1.4/1M) + 500 * (4.4/1M) = 0.0036000000
    expect(cost).toBeCloseTo(0.0036, 10);
  });

  it("calculates cost for openrouter minimax/minimax-m4", () => {
    const cost = calculateCost("openrouter", "minimax/minimax-m4", 1000, 500);
    // 1000 * (0.8/1M) + 500 * (3.1/1M) = 0.0023500000
    expect(cost).toBeCloseTo(0.00235, 10);
  });

  it("calculates cost for openrouter mistralai/mistral-5-flash", () => {
    const cost = calculateCost("openrouter", "mistralai/mistral-5-flash", 1000, 500);
    // 1000 * (0.084/1M) + 500 * (0.24/1M) = 0.0002040000
    expect(cost).toBeCloseTo(0.000204, 10);
  });

  it("calculates cost for openrouter tencent/hy4.1-flash", () => {
    const cost = calculateCost("openrouter", "tencent/hy4.1-flash", 1000, 500);
    // 1000 * (0.035/1M) + 500 * (0.1405/1M) = 0.0001052500
    expect(cost).toBeCloseTo(0.00010525, 10);
  });

  it("calculates cost for openrouter meta/muse-ember-1.1", () => {
    const cost = calculateCost("openrouter", "meta/muse-ember-1.1", 1000, 500);
    // 1000 * (0.07/1M) + 500 * (0.35/1M) = 0.0002450000
    expect(cost).toBeCloseTo(0.000245, 10);
  });

  it("calculates cost for openrouter moonshotai/kimi-k3.2-flash", () => {
    const cost = calculateCost("openrouter", "moonshotai/kimi-k3.2-flash", 1000, 500);
    // 1000 * (0.3/1M) + 500 * (1.2/1M) = 0.0003 + 0.0006 = 0.0009
    expect(cost).toBeCloseTo(0.0009, 10);
  });

  it("calculates cost for openrouter moonshotai/kimi-k3", () => {
    const cost = calculateCost("openrouter", "moonshotai/kimi-k3", 1000, 500);
    // 1000 * (3/1M) + 500 * (15/1M) = 0.003 + 0.0075 = 0.0105
    expect(cost).toBeCloseTo(0.0105, 10);
  });

  it("calculates cost for openrouter moonshotai/kimi-k2.7-code", () => {
    const cost = calculateCost("openrouter", "moonshotai/kimi-k2.7-code", 1000, 500);
    // 1000 * (0.82/1M) + 500 * (3.75/1M) = 0.00082 + 0.001875 = 0.002695
    expect(cost).toBeCloseTo(0.002695, 10);
  });

  it("calculates cost for openrouter qwen/qwen3.7-plus", () => {
    const cost = calculateCost("openrouter", "qwen/qwen3.7-plus", 1000, 500);
    // 1000 * (0.32/1M) + 500 * (1.28/1M) = 0.00032 + 0.00064 = 0.00096
    expect(cost).toBeCloseTo(0.00096, 10);
  });

  it("calculates cost for openrouter qwen/qwen3.6-flash", () => {
    const cost = calculateCost("openrouter", "qwen/qwen3.6-flash", 1000, 500);
    // 1000 * (0.1875/1M) + 500 * (1.125/1M) = 0.0001875 + 0.0005625 = 0.00075
    expect(cost).toBeCloseTo(0.00075, 10);
  });

  it("calculates cost for openrouter z-ai/glm-5.3-flash", () => {
    const cost = calculateCost("openrouter", "z-ai/glm-5.3-flash", 1000, 500);
    // 1000 * (0.15/1M) + 500 * (0.5/1M) = 0.00015 + 0.00025 = 0.0004
    expect(cost).toBeCloseTo(0.0004, 10);
  });

  it("returns undefined for unknown model", () => {
    expect(calculateCost("anthropic", "unknown-model", 100, 50)).toBeUndefined();
  });

  it("returns undefined for unknown provider", () => {
    expect(calculateCost("unknown", "gpt-5-mini", 100, 50)).toBeUndefined();
  });

  it("returns 0 for zero tokens", () => {
    expect(calculateCost("anthropic", "claude-sonnet-4-6", 0, 0)).toBe(0);
  });
});
