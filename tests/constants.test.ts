import { describe, it, expect } from "vitest";
import {
  Provider,
  Model,
  Content,
  Layout,
  Accessibility,
  DEFAULT_MODELS,
  VALID_PROVIDERS,
  MODEL_TO_PROVIDER,
  PROVIDER_LOCATE_COORDINATES,
} from "../src/constants.js";

describe("Provider", () => {
  it("has correct provider values", () => {
    expect(Provider.ANTHROPIC).toBe("anthropic");
    expect(Provider.OPENAI).toBe("openai");
    expect(Provider.GOOGLE).toBe("google");
    expect(Provider.OPENROUTER).toBe("openrouter");
  });

  it("has exactly 4 providers", () => {
    expect(Object.keys(Provider)).toHaveLength(4);
  });
});

describe("Model", () => {
  it("has correct Anthropic model values", () => {
    expect(Model.Anthropic.FABLE_5_2).toBe("claude-fable-5-2");
    expect(Model.Anthropic.FABLE_5_1).toBe("claude-fable-5-1");
    expect(Model.Anthropic.FABLE_5).toBe("claude-fable-5");
    expect(Model.Anthropic.OPUS_5_6).toBe("claude-opus-5-6");
    expect(Model.Anthropic.OPUS_5_5).toBe("claude-opus-5-5");
    expect(Model.Anthropic.OPUS_5).toBe("claude-opus-5");
    expect(Model.Anthropic.OPUS_4_8).toBe("claude-opus-4-8");
    expect(Model.Anthropic.OPUS_4_7).toBe("claude-opus-4-7");
    expect(Model.Anthropic.OPUS_4_6).toBe("claude-opus-4-6");
    expect(Model.Anthropic.SONNET_5_6).toBe("claude-sonnet-5-6");
    expect(Model.Anthropic.SONNET_5_5).toBe("claude-sonnet-5-5");
    expect(Model.Anthropic.SONNET_5).toBe("claude-sonnet-5");
    expect(Model.Anthropic.SONNET_4_6).toBe("claude-sonnet-4-6");
    expect(Model.Anthropic.HAIKU_5_5).toBe("claude-haiku-5-5");
    expect(Model.Anthropic.HAIKU_4_5).toBe("claude-haiku-4-5");
  });

  it("has correct OpenAI model values", () => {
    expect(Model.OpenAI.GPT_6_3_ASTRA).toBe("gpt-6.3-astra");
    expect(Model.OpenAI.GPT_6_2_SOL).toBe("gpt-6.2-sol");
    expect(Model.OpenAI.GPT_6_ASTRA).toBe("gpt-6-astra");
    expect(Model.OpenAI.GPT_6_1_SOL).toBe("gpt-6.1-sol");
    expect(Model.OpenAI.GPT_6_1_TERRA).toBe("gpt-6.1-terra");
    expect(Model.OpenAI.GPT_6_SOL).toBe("gpt-6-sol");
    expect(Model.OpenAI.GPT_6_LUNA).toBe("gpt-6-luna");
    expect(Model.OpenAI.GPT_5_6_SOL).toBe("gpt-5.6-sol");
    expect(Model.OpenAI.GPT_5_6_TERRA).toBe("gpt-5.6-terra");
    expect(Model.OpenAI.GPT_5_6_LUNA).toBe("gpt-5.6-luna");
    expect(Model.OpenAI.GPT_5_5).toBe("gpt-5.5");
    expect(Model.OpenAI.GPT_5_4).toBe("gpt-5.4");
    expect(Model.OpenAI.GPT_5_4_PRO).toBe("gpt-5.4-pro");
    expect(Model.OpenAI.GPT_5_4_MINI).toBe("gpt-5.4-mini");
    expect(Model.OpenAI.GPT_5_4_NANO).toBe("gpt-5.4-nano");
    expect(Model.OpenAI.GPT_5_2).toBe("gpt-5.2");
    expect(Model.OpenAI.GPT_5_MINI).toBe("gpt-5-mini");
  });

  it("has correct Google model values", () => {
    expect(Model.Google.GEMINI_4_HELIUM).toBe("gemini-4-helium");
    expect(Model.Google.GEMINI_4_NEON).toBe("gemini-4-neon");
    expect(Model.Google.GEMINI_4_CARBON).toBe("gemini-4-carbon");
    expect(Model.Google.GEMINI_4_HYDROGEN).toBe("gemini-4-hydrogen");
    expect(Model.Google.GEMINI_4_ARGON).toBe("gemini-4-argon");
    expect(Model.Google.GEMINI_3_8_FLASH).toBe("gemini-3.8-flash");
    expect(Model.Google.GEMINI_3_7_FLASH).toBe("gemini-3.7-flash");
    expect(Model.Google.GEMINI_3_6_FLASH).toBe("gemini-3.6-flash");
    expect(Model.Google.GEMINI_3_5_FLASH).toBe("gemini-3.5-flash");
    expect(Model.Google.GEMINI_3_5_FLASH_LITE).toBe("gemini-3.5-flash-lite");
    expect(Model.Google.GEMINI_3_1_PRO_PREVIEW).toBe("gemini-3.1-pro-preview");
    expect(Model.Google.GEMINI_3_1_FLASH_LITE).toBe("gemini-3.1-flash-lite");
    expect(Model.Google.GEMINI_3_FLASH_PREVIEW).toBe("gemini-3-flash-preview");
  });

  it("has correct OpenRouter model values", () => {
    expect(Model.OpenRouter.MUSE_SPARK_1_3).toBe("meta/muse-spark-1.3");
    expect(Model.OpenRouter.GROK_4_7).toBe("x-ai/grok-4.7");
    expect(Model.OpenRouter.MIMO_V2_6_PRO).toBe("xiaomi/mimo-v2.6-pro");
    expect(Model.OpenRouter.MUSE_WONDER).toBe("meta/muse-wonder");
    expect(Model.OpenRouter.NEMOTRON_3_5_SUPER_VL).toBe("nvidia/nemotron-3.5-super-vl");
    expect(Model.OpenRouter.DEEPSEEK_V4_1_FLASH_1017).toBe("deepseek/deepseek-v4.1-flash-1017");
    expect(Model.OpenRouter.DEEPSEEK_V4_1_FLASH_1214).toBe("deepseek/deepseek-v4.1-flash-1214");
    expect(Model.OpenRouter.MUSE_GLIMMER_1_5).toBe("meta/muse-glimmer-1.5");
    expect(Model.OpenRouter.MINIMAX_M3_1_FLASH).toBe("minimax/minimax-m3.1-flash");
    expect(Model.OpenRouter.GROK_4_6).toBe("x-ai/grok-4.6");
    expect(Model.OpenRouter.GROK_4_5).toBe("x-ai/grok-4.5");
    expect(Model.OpenRouter.KIMI_K3_1_PRO).toBe("moonshotai/kimi-k3.1-pro");
    expect(Model.OpenRouter.GLM_5_4).toBe("z-ai/glm-5.4");
    expect(Model.OpenRouter.MINIMAX_M4).toBe("minimax/minimax-m4");
    expect(Model.OpenRouter.MISTRAL_5_FLASH).toBe("mistralai/mistral-5-flash");
    expect(Model.OpenRouter.HY_4_1_FLASH).toBe("tencent/hy4.1-flash");
    expect(Model.OpenRouter.MUSE_EMBER_1_1).toBe("meta/muse-ember-1.1");
    expect(Model.OpenRouter.KIMI_K3_2_FLASH).toBe("moonshotai/kimi-k3.2-flash");
    expect(Model.OpenRouter.KIMI_K3).toBe("moonshotai/kimi-k3");
    expect(Model.OpenRouter.KIMI_K2_7_CODE).toBe("moonshotai/kimi-k2.7-code");
    expect(Model.OpenRouter.QWEN_4_MAX).toBe("qwen/qwen4-max");
    expect(Model.OpenRouter.QWEN_3_8_MAX).toBe("qwen/qwen3.8-max");
    expect(Model.OpenRouter.QWEN_3_7_PLUS).toBe("qwen/qwen3.7-plus");
    expect(Model.OpenRouter.QWEN_3_6_FLASH).toBe("qwen/qwen3.6-flash");
    expect(Model.OpenRouter.GLM_5_3_FLASH).toBe("z-ai/glm-5.3-flash");
  });

  it("uses vendor-prefixed slugs for all OpenRouter models", () => {
    for (const model of Object.values(Model.OpenRouter)) {
      expect(model).toMatch(/^[^/]+\/[^/]+$/);
    }
  });

  it("does not export Meta's data-sharing tier as a named constant", () => {
    // meta/muse-spark-1.3-contributor stays fully usable — pass the literal
    // slug and it still resolves to the openrouter provider and prices
    // correctly (see pricing.test.ts) — but it must never be reachable via
    // `Model.OpenRouter.*` autocomplete or any default selection, since using
    // it hands the caller's images to Meta for training.
    expect(Object.values(Model.OpenRouter)).not.toContain("meta/muse-spark-1.3-contributor");
  });

  it("has no duplicate model values across providers", () => {
    const allModels = [
      ...Object.values(Model.Anthropic),
      ...Object.values(Model.OpenAI),
      ...Object.values(Model.Google),
      ...Object.values(Model.OpenRouter),
    ];
    expect(new Set(allModels).size).toBe(allModels.length);
  });
});

describe("DEFAULT_MODELS", () => {
  it("maps each provider to a known model", () => {
    expect(DEFAULT_MODELS[Provider.ANTHROPIC]).toBe(Model.Anthropic.SONNET_5_5);
    expect(DEFAULT_MODELS[Provider.OPENAI]).toBe(Model.OpenAI.GPT_6_1_TERRA);
    expect(DEFAULT_MODELS[Provider.GOOGLE]).toBe(Model.Google.GEMINI_3_8_FLASH);
    expect(DEFAULT_MODELS[Provider.OPENROUTER]).toBe(Model.OpenRouter.MUSE_SPARK_1_3);
  });

  it("has an entry for every provider", () => {
    for (const provider of Object.values(Provider)) {
      expect(DEFAULT_MODELS[provider]).toBeDefined();
    }
  });
});

describe("MODEL_TO_PROVIDER", () => {
  it("maps all known models to their correct provider", () => {
    for (const model of Object.values(Model.Anthropic)) {
      expect(MODEL_TO_PROVIDER.get(model)).toBe(Provider.ANTHROPIC);
    }
    for (const model of Object.values(Model.OpenAI)) {
      expect(MODEL_TO_PROVIDER.get(model)).toBe(Provider.OPENAI);
    }
    for (const model of Object.values(Model.Google)) {
      expect(MODEL_TO_PROVIDER.get(model)).toBe(Provider.GOOGLE);
    }
    for (const model of Object.values(Model.OpenRouter)) {
      expect(MODEL_TO_PROVIDER.get(model)).toBe(Provider.OPENROUTER);
    }
  });

  it("has an entry for every known model", () => {
    const allModels = [
      ...Object.values(Model.Anthropic),
      ...Object.values(Model.OpenAI),
      ...Object.values(Model.Google),
      ...Object.values(Model.OpenRouter),
    ];
    expect(MODEL_TO_PROVIDER.size).toBe(allModels.length);
  });
});

describe("Content", () => {
  it("has correct check values", () => {
    expect(Content.PLACEHOLDER_TEXT).toBe("placeholder-text");
    expect(Content.ERROR_MESSAGES).toBe("error-messages");
    expect(Content.BROKEN_IMAGES).toBe("broken-images");
    expect(Content.OVERLAPPING_ELEMENTS).toBe("overlapping-elements");
  });

  it("has exactly 4 checks", () => {
    expect(Object.keys(Content)).toHaveLength(4);
  });
});

describe("Layout", () => {
  it("has correct check values", () => {
    expect(Layout.OVERLAP).toBe("overlap");
    expect(Layout.OVERFLOW).toBe("overflow");
    expect(Layout.ALIGNMENT).toBe("alignment");
  });

  it("has exactly 3 checks", () => {
    expect(Object.keys(Layout)).toHaveLength(3);
  });
});

describe("Accessibility", () => {
  it("has correct check values", () => {
    expect(Accessibility.CONTRAST).toBe("contrast");
    expect(Accessibility.READABILITY).toBe("readability");
    expect(Accessibility.INTERACTIVE_VISIBILITY).toBe("interactive-visibility");
    expect(Accessibility.COLOR_BLINDNESS).toBe("color-blindness");
    expect(Accessibility.COLOR_ALONE).toBe("color-alone");
  });

  it("has exactly 5 checks", () => {
    expect(Object.keys(Accessibility)).toHaveLength(5);
  });
});

describe("check name uniqueness", () => {
  it("has no duplicate check values across categories", () => {
    const allChecks = [
      ...Object.values(Content),
      ...Object.values(Layout),
      ...Object.values(Accessibility),
    ];
    expect(new Set(allChecks).size).toBe(allChecks.length);
  });
});

describe("VALID_PROVIDERS", () => {
  it("contains all provider values", () => {
    for (const provider of Object.values(Provider)) {
      expect(VALID_PROVIDERS).toContain(provider);
    }
  });

  it("has the same length as Provider keys", () => {
    expect(VALID_PROVIDERS).toHaveLength(Object.keys(Provider).length);
  });
});

describe("PROVIDER_LOCATE_COORDINATES", () => {
  it("names a concrete convention for every provider", () => {
    expect(Object.keys(PROVIDER_LOCATE_COORDINATES).sort()).toEqual([...VALID_PROVIDERS].sort());
    for (const convention of Object.values(PROVIDER_LOCATE_COORDINATES)) {
      expect(["normalized", "pixels"]).toContain(convention);
    }
  });
});
