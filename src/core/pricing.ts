import { Model, Provider } from "../constants.js";
import type { ProviderName } from "../types.js";

interface ModelPricing {
  inputPricePerToken: number;
  outputPricePerToken: number;
}

const PER_MILLION = 1_000_000;

const PRICING_TABLE: Record<string, ModelPricing> = {
  // Fable 5.2 succeeds Fable 5.1 at a lower price point.
  [`${Provider.ANTHROPIC}:${Model.Anthropic.FABLE_5_2}`]: {
    inputPricePerToken: 8 / PER_MILLION,
    outputPricePerToken: 40 / PER_MILLION,
  },
  // Fable 5.1 is priced identically to Fable 5, the tier it succeeds.
  [`${Provider.ANTHROPIC}:${Model.Anthropic.FABLE_5_1}`]: {
    inputPricePerToken: 10 / PER_MILLION,
    outputPricePerToken: 50 / PER_MILLION,
  },
  [`${Provider.ANTHROPIC}:${Model.Anthropic.FABLE_5}`]: {
    inputPricePerToken: 10 / PER_MILLION,
    outputPricePerToken: 50 / PER_MILLION,
  },
  // Opus 5.6 and Sonnet 5.6 keep their 5.5 predecessors' rates. Verified
  // 2026-12-22 against https://platform.claude.com/docs/en/models/opus-5-6/overview.
  [`${Provider.ANTHROPIC}:${Model.Anthropic.OPUS_5_6}`]: {
    inputPricePerToken: 4 / PER_MILLION,
    outputPricePerToken: 20 / PER_MILLION,
  },
  [`${Provider.ANTHROPIC}:${Model.Anthropic.SONNET_5_6}`]: {
    inputPricePerToken: 2 / PER_MILLION,
    outputPricePerToken: 10 / PER_MILLION,
  },
  [`${Provider.ANTHROPIC}:${Model.Anthropic.OPUS_5_5}`]: {
    inputPricePerToken: 4 / PER_MILLION,
    outputPricePerToken: 20 / PER_MILLION,
  },
  [`${Provider.ANTHROPIC}:${Model.Anthropic.OPUS_5}`]: {
    inputPricePerToken: 5 / PER_MILLION,
    outputPricePerToken: 25 / PER_MILLION,
  },
  [`${Provider.ANTHROPIC}:${Model.Anthropic.OPUS_4_8}`]: {
    inputPricePerToken: 5 / PER_MILLION,
    outputPricePerToken: 25 / PER_MILLION,
  },
  [`${Provider.ANTHROPIC}:${Model.Anthropic.SONNET_5_5}`]: {
    inputPricePerToken: 2 / PER_MILLION,
    outputPricePerToken: 10 / PER_MILLION,
  },
  [`${Provider.ANTHROPIC}:${Model.Anthropic.SONNET_5}`]: {
    inputPricePerToken: 3 / PER_MILLION,
    outputPricePerToken: 15 / PER_MILLION,
  },
  [`${Provider.ANTHROPIC}:${Model.Anthropic.OPUS_4_7}`]: {
    inputPricePerToken: 5 / PER_MILLION,
    outputPricePerToken: 25 / PER_MILLION,
  },
  [`${Provider.ANTHROPIC}:${Model.Anthropic.OPUS_4_6}`]: {
    inputPricePerToken: 5 / PER_MILLION,
    outputPricePerToken: 25 / PER_MILLION,
  },
  [`${Provider.ANTHROPIC}:${Model.Anthropic.SONNET_4_6}`]: {
    inputPricePerToken: 3 / PER_MILLION,
    outputPricePerToken: 15 / PER_MILLION,
  },
  // Prompts above 100K tokens bill at $0.50/$2.50, far beyond screenshot-sized
  // calls. Cached input is $0.01/MTok and cache writes $0.125/MTok (not modelled).
  [`${Provider.ANTHROPIC}:${Model.Anthropic.HAIKU_5_5}`]: {
    inputPricePerToken: 0.1 / PER_MILLION,
    outputPricePerToken: 0.5 / PER_MILLION,
  },
  [`${Provider.ANTHROPIC}:${Model.Anthropic.HAIKU_4_5}`]: {
    inputPricePerToken: 1 / PER_MILLION,
    outputPricePerToken: 5 / PER_MILLION,
  },
  // Verified 2026-12-30 for the two entries below. Prompts above 272K input
  // tokens bill at 2x input / 1.5x output, far beyond screenshot-sized calls.
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_6_3_ASTRA}`]: {
    inputPricePerToken: 8 / PER_MILLION,
    outputPricePerToken: 40 / PER_MILLION,
  },
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_6_2_SOL}`]: {
    inputPricePerToken: 2 / PER_MILLION,
    outputPricePerToken: 10 / PER_MILLION,
  },
  // Cached input is $1/MTok and cache writes $12.50/MTok; neither is modelled
  // here, since `calculateCost` applies no cache discount on any provider.
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_6_ASTRA}`]: {
    inputPricePerToken: 10 / PER_MILLION,
    outputPricePerToken: 50 / PER_MILLION,
  },
  // Cached input is $0.10/MTok (not modelled), half GPT-6 Sol's cached rate.
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_6_1_SOL}`]: {
    inputPricePerToken: 2 / PER_MILLION,
    outputPricePerToken: 10 / PER_MILLION,
  },
  // Cached input is $0.05/MTok and cache writes $1.25/MTok; neither is
  // modelled. Prompts above 272K input tokens bill at 2x input / 1.5x output.
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_6_1_TERRA}`]: {
    inputPricePerToken: 1 / PER_MILLION,
    outputPricePerToken: 5 / PER_MILLION,
  },
  // Cached input is $0.20/MTok (not modelled). Prompts above 272K input tokens
  // bill at 2x input / 1.5x output, which is far beyond screenshot-sized calls.
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_6_SOL}`]: {
    inputPricePerToken: 2 / PER_MILLION,
    outputPricePerToken: 10 / PER_MILLION,
  },
  // Cached input is $0.01/MTok and cache writes $0.125/MTok; neither is modelled.
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_6_LUNA}`]: {
    inputPricePerToken: 0.1 / PER_MILLION,
    outputPricePerToken: 0.5 / PER_MILLION,
  },
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_5_6_SOL}`]: {
    inputPricePerToken: 5 / PER_MILLION,
    outputPricePerToken: 30 / PER_MILLION,
  },
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_5_6_TERRA}`]: {
    inputPricePerToken: 2 / PER_MILLION,
    outputPricePerToken: 12 / PER_MILLION,
  },
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_5_6_LUNA}`]: {
    inputPricePerToken: 0.2 / PER_MILLION,
    outputPricePerToken: 1.2 / PER_MILLION,
  },
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_5_5}`]: {
    inputPricePerToken: 5 / PER_MILLION,
    outputPricePerToken: 30 / PER_MILLION,
  },
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_5_4}`]: {
    inputPricePerToken: 2.5 / PER_MILLION,
    outputPricePerToken: 15 / PER_MILLION,
  },
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_5_4_PRO}`]: {
    inputPricePerToken: 30 / PER_MILLION,
    outputPricePerToken: 180 / PER_MILLION,
  },
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_5_2}`]: {
    inputPricePerToken: 1.75 / PER_MILLION,
    outputPricePerToken: 14 / PER_MILLION,
  },
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_5_4_MINI}`]: {
    inputPricePerToken: 0.75 / PER_MILLION,
    outputPricePerToken: 4.5 / PER_MILLION,
  },
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_5_4_NANO}`]: {
    inputPricePerToken: 0.2 / PER_MILLION,
    outputPricePerToken: 1.25 / PER_MILLION,
  },
  [`${Provider.OPENAI}:${Model.OpenAI.GPT_5_MINI}`]: {
    inputPricePerToken: 0.25 / PER_MILLION,
    outputPricePerToken: 2 / PER_MILLION,
  },
  // Flat across the 1M context, with no introductory window. Thinking tokens
  // bill as output; cached input ($0.15/MTok) is not modelled.
  [`${Provider.GOOGLE}:${Model.Google.GEMINI_4_NEON}`]: {
    inputPricePerToken: 3 / PER_MILLION,
    outputPricePerToken: 15 / PER_MILLION,
  },
  // Introductory pricing through 2026-11-30; reverts to $4/$20 per MTok
  // on 2026-12-01, like Argon.
  [`${Provider.GOOGLE}:${Model.Google.GEMINI_4_CARBON}`]: {
    inputPricePerToken: 2 / PER_MILLION,
    outputPricePerToken: 10 / PER_MILLION,
  },
  // Hydrogen's successor, at Hydrogen's rate. Verified 2026-12-21 against
  // https://openrouter.ai/api/v1/models (google-ai-studio endpoint); flat
  // across the 1M context.
  [`${Provider.GOOGLE}:${Model.Google.GEMINI_4_HELIUM}`]: {
    inputPricePerToken: 1.5 / PER_MILLION,
    outputPricePerToken: 7.5 / PER_MILLION,
  },
  // Flat across the full 1M context; not introductory.
  [`${Provider.GOOGLE}:${Model.Google.GEMINI_4_HYDROGEN}`]: {
    inputPricePerToken: 1.5 / PER_MILLION,
    outputPricePerToken: 7.5 / PER_MILLION,
  },
  // Introductory pricing through 2026-11-30; reverts to $4/$20 per MTok
  // on 2026-12-01 (https://blog.google/.../gemini-4-argon/).
  [`${Provider.GOOGLE}:${Model.Google.GEMINI_4_ARGON}`]: {
    inputPricePerToken: 2 / PER_MILLION,
    outputPricePerToken: 10 / PER_MILLION,
  },
  // Introductory pricing through 2026-12-31; reverts to $1.50/$7.50 per MTok
  // on 2027-01-01 (https://blog.google/.../3-8-flash-and-3-8-flash-cyber/).
  [`${Provider.GOOGLE}:${Model.Google.GEMINI_3_8_FLASH}`]: {
    inputPricePerToken: 0.75 / PER_MILLION,
    outputPricePerToken: 3.75 / PER_MILLION,
  },
  // Introductory pricing through 2026-12-31; reverts to $1.50/$7.50 per MTok
  // on 2027-01-01 (https://blog.google/.../introducing-gemini-3-7-flash/).
  [`${Provider.GOOGLE}:${Model.Google.GEMINI_3_7_FLASH}`]: {
    inputPricePerToken: 0.75 / PER_MILLION,
    outputPricePerToken: 3.75 / PER_MILLION,
  },
  [`${Provider.GOOGLE}:${Model.Google.GEMINI_3_6_FLASH}`]: {
    inputPricePerToken: 1.5 / PER_MILLION,
    outputPricePerToken: 7.5 / PER_MILLION,
  },
  [`${Provider.GOOGLE}:${Model.Google.GEMINI_3_5_FLASH}`]: {
    inputPricePerToken: 1.5 / PER_MILLION,
    outputPricePerToken: 9 / PER_MILLION,
  },
  [`${Provider.GOOGLE}:${Model.Google.GEMINI_3_5_FLASH_LITE}`]: {
    inputPricePerToken: 0.3 / PER_MILLION,
    outputPricePerToken: 2.5 / PER_MILLION,
  },
  [`${Provider.GOOGLE}:${Model.Google.GEMINI_3_1_PRO_PREVIEW}`]: {
    inputPricePerToken: 2 / PER_MILLION,
    outputPricePerToken: 12 / PER_MILLION,
  },
  [`${Provider.GOOGLE}:${Model.Google.GEMINI_3_1_FLASH_LITE}`]: {
    inputPricePerToken: 0.25 / PER_MILLION,
    outputPricePerToken: 1.5 / PER_MILLION,
  },
  [`${Provider.GOOGLE}:${Model.Google.GEMINI_3_FLASH_PREVIEW}`]: {
    inputPricePerToken: 0.5 / PER_MILLION,
    outputPricePerToken: 3 / PER_MILLION,
  },
  // OpenRouter passes through upstream per-model pricing (verified 2026-09-03
  // against https://openrouter.ai/api/v1/models).
  // Meta's own listed rates ($1.25 / $4.25, cached input $0.15) match
  // OpenRouter's pass-through exactly. Cached input is not modelled here:
  // `calculateCost` applies no cache discount on any provider.
  [`${Provider.OPENROUTER}:${Model.OpenRouter.MUSE_SPARK_1_3}`]: {
    inputPricePerToken: 1.25 / PER_MILLION,
    outputPricePerToken: 4.25 / PER_MILLION,
  },
  // Muse Spark 1.3's data-sharing tier: same model, ~12x cheaper, because
  // Meta trains on everything submitted through it. Deliberately keyed by the
  // literal slug rather than a `Model.OpenRouter` entry — it must never be
  // reachable via autocomplete or default selection. Pass the string yourself
  // (`model: "meta/muse-spark-1.3-contributor"`) to opt in; cost is still
  // tracked correctly once you do. Cached input is $0.002/MTok, not modelled
  // (no provider gets a cache discount here).
  [`${Provider.OPENROUTER}:meta/muse-spark-1.3-contributor`]: {
    inputPricePerToken: 0.1 / PER_MILLION,
    outputPricePerToken: 0.2 / PER_MILLION,
  },
  [`${Provider.OPENROUTER}:${Model.OpenRouter.GROK_4_7}`]: {
    inputPricePerToken: 1.6 / PER_MILLION,
    outputPricePerToken: 4.8 / PER_MILLION,
  },
  [`${Provider.OPENROUTER}:${Model.OpenRouter.GROK_4_6}`]: {
    inputPricePerToken: 2 / PER_MILLION,
    outputPricePerToken: 6 / PER_MILLION,
  },
  [`${Provider.OPENROUTER}:${Model.OpenRouter.GROK_4_5}`]: {
    inputPricePerToken: 2 / PER_MILLION,
    outputPricePerToken: 6 / PER_MILLION,
  },
  [`${Provider.OPENROUTER}:${Model.OpenRouter.KIMI_K3}`]: {
    inputPricePerToken: 3 / PER_MILLION,
    outputPricePerToken: 15 / PER_MILLION,
  },
  [`${Provider.OPENROUTER}:${Model.OpenRouter.KIMI_K2_7_CODE}`]: {
    inputPricePerToken: 0.82 / PER_MILLION,
    outputPricePerToken: 3.75 / PER_MILLION,
  },
  [`${Provider.OPENROUTER}:${Model.OpenRouter.QWEN_4_MAX}`]: {
    inputPricePerToken: 1.425 / PER_MILLION,
    outputPricePerToken: 4.275 / PER_MILLION,
  },
  [`${Provider.OPENROUTER}:${Model.OpenRouter.QWEN_3_8_MAX}`]: {
    inputPricePerToken: 2 / PER_MILLION,
    outputPricePerToken: 6 / PER_MILLION,
  },
  [`${Provider.OPENROUTER}:${Model.OpenRouter.QWEN_3_7_PLUS}`]: {
    inputPricePerToken: 0.32 / PER_MILLION,
    outputPricePerToken: 1.28 / PER_MILLION,
  },
  [`${Provider.OPENROUTER}:${Model.OpenRouter.QWEN_3_6_FLASH}`]: {
    inputPricePerToken: 0.1875 / PER_MILLION,
    outputPricePerToken: 1.125 / PER_MILLION,
  },
  // Verified 2026-09-10 against https://openrouter.ai/api/v1/models. Cached
  // input is $0.03/MTok, not modelled (no provider gets a cache discount here).
  [`${Provider.OPENROUTER}:${Model.OpenRouter.GLM_5_3_FLASH}`]: {
    inputPricePerToken: 0.15 / PER_MILLION,
    outputPricePerToken: 0.5 / PER_MILLION,
  },
  // Verified 2026-09-23 against https://openrouter.ai/api/v1/models; both
  // upstream endpoints (Xiaomi, DeepInfra) charge the same rate. Cached input
  // is $0.0036/MTok, not modelled (no provider gets a cache discount here).
  [`${Provider.OPENROUTER}:${Model.OpenRouter.MIMO_V2_6_PRO}`]: {
    inputPricePerToken: 0.435 / PER_MILLION,
    outputPricePerToken: 0.87 / PER_MILLION,
  },
  // Verified 2026-10-29 against https://openrouter.ai/api/v1/models for the
  // four entries below. Cached input (not modelled, as everywhere here) is
  // $0.20, $0.02, $0.003 and $0.015/MTok respectively.
  [`${Provider.OPENROUTER}:${Model.OpenRouter.MUSE_WONDER}`]: {
    inputPricePerToken: 4 / PER_MILLION,
    outputPricePerToken: 20 / PER_MILLION,
  },
  [`${Provider.OPENROUTER}:${Model.OpenRouter.NEMOTRON_3_5_SUPER_VL}`]: {
    inputPricePerToken: 0.15 / PER_MILLION,
    outputPricePerToken: 0.5 / PER_MILLION,
  },
  // Off-peak rate. DeepSeek doubles it ($0.30 / $1.20) on weekdays during
  // 01:00-04:00 and 06:00-10:00 UTC; the estimate does not follow the clock.
  [`${Provider.OPENROUTER}:${Model.OpenRouter.DEEPSEEK_V4_1_FLASH_1017}`]: {
    inputPricePerToken: 0.15 / PER_MILLION,
    outputPricePerToken: 0.6 / PER_MILLION,
  },
  // DeepSeek's own endpoint rate, verified 2026-12-21 against
  // https://openrouter.ai/api/v1/models/deepseek/deepseek-v4.1-flash-1214/endpoints.
  // Off-peak, with the same weekday doubling as 1017. Third-party hosts are
  // cheaper, so OpenRouter's routing can bill less than this.
  [`${Provider.OPENROUTER}:${Model.OpenRouter.DEEPSEEK_V4_1_FLASH_1214}`]: {
    inputPricePerToken: 0.15 / PER_MILLION,
    outputPricePerToken: 0.6 / PER_MILLION,
  },
  // Verified 2026-12-21: all three hosts (Io Net, DeepInfra, Inworld) charge
  // the same rate.
  [`${Provider.OPENROUTER}:${Model.OpenRouter.MUSE_GLIMMER_1_5}`]: {
    inputPricePerToken: 0.3 / PER_MILLION,
    outputPricePerToken: 1.2 / PER_MILLION,
  },
  // Moonshot's own standard endpoint rate, verified 2026-12-30. Dozens of hosts
  // serve it, from $0.30 to $5 input, so OpenRouter's routing can bill
  // less or more than this.
  [`${Provider.OPENROUTER}:${Model.OpenRouter.KIMI_K3_1_PRO}`]: {
    inputPricePerToken: 2 / PER_MILLION,
    outputPricePerToken: 10 / PER_MILLION,
  },
  // Z.AI's own endpoint rate, verified 2026-12-30; many hosts are cheaper.
  [`${Provider.OPENROUTER}:${Model.OpenRouter.GLM_5_4}`]: {
    inputPricePerToken: 1.4 / PER_MILLION,
    outputPricePerToken: 4.4 / PER_MILLION,
  },
  // Verified 2026-12-30: all three hosts charge the same rate.
  [`${Provider.OPENROUTER}:${Model.OpenRouter.MINIMAX_M4}`]: {
    inputPricePerToken: 0.8 / PER_MILLION,
    outputPricePerToken: 3.1 / PER_MILLION,
  },
  // Mistral's lower-priced endpoint, verified 2026-12-30; its other one is
  // $0.105 / $0.30.
  [`${Provider.OPENROUTER}:${Model.OpenRouter.MISTRAL_5_FLASH}`]: {
    inputPricePerToken: 0.084 / PER_MILLION,
    outputPricePerToken: 0.24 / PER_MILLION,
  },
  // Tencent's own endpoint rate, verified 2026-12-30, and the cheapest host;
  // OpenRouter may route to a dearer one.
  [`${Provider.OPENROUTER}:${Model.OpenRouter.HY_4_1_FLASH}`]: {
    inputPricePerToken: 0.035 / PER_MILLION,
    outputPricePerToken: 0.1405 / PER_MILLION,
  },
  // Verified 2026-12-30: all three hosts charge the same rate.
  [`${Provider.OPENROUTER}:${Model.OpenRouter.MUSE_EMBER_1_1}`]: {
    inputPricePerToken: 0.07 / PER_MILLION,
    outputPricePerToken: 0.35 / PER_MILLION,
  },
  // Verified 2026-12-30: both hosts (Moonshot AI, Modal) charge the same rate.
  // Cached input is $0.006/MTok, not modelled (no provider gets a cache
  // discount here).
  [`${Provider.OPENROUTER}:${Model.OpenRouter.KIMI_K3_2_FLASH}`]: {
    inputPricePerToken: 0.3 / PER_MILLION,
    outputPricePerToken: 1.2 / PER_MILLION,
  },
  [`${Provider.OPENROUTER}:${Model.OpenRouter.MINIMAX_M3_1_FLASH}`]: {
    inputPricePerToken: 0.15 / PER_MILLION,
    outputPricePerToken: 0.6 / PER_MILLION,
  },
};

export function calculateCost(
  provider: ProviderName,
  model: string,
  inputTokens: number,
  outputTokens: number,
): number | undefined {
  const key = `${provider}:${model}`;
  const pricing = PRICING_TABLE[key];
  if (!pricing) return undefined;

  return inputTokens * pricing.inputPricePerToken + outputTokens * pricing.outputPricePerToken;
}
