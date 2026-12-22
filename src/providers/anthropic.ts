import { DEFAULT_MAX_TOKENS, Model, type ReasoningEffortLevel } from "../constants.js";
import { VisualAIAuthError, VisualAIConfigError, VisualAITruncationError } from "../errors.js";
import { mapProviderError } from "./error-mapper.js";
import type { NormalizedImage } from "../types.js";
import type {
  ProviderConfig,
  ProviderDriver,
  RawProviderResponse,
  SendMessageOptions,
} from "./types.js";

// Opus 4.7 introduced a dedicated "xhigh" effort tier, carried forward by
// Fable 5.2, Fable 5.1, Fable 5, Opus 4.8, Opus 5, Opus 5.5, Opus 5.6, Sonnet 5,
// Sonnet 5.5, Sonnet 5.6 and Haiku 5.5. Older Anthropic models (Opus 4.6, Sonnet 4.6) reject "xhigh"
// but accept "max", which is why our xhigh maps to "max" on those models only.
const XHIGH_CAPABLE_MODELS: ReadonlySet<string> = new Set([
  Model.Anthropic.FABLE_5_2,
  Model.Anthropic.FABLE_5_1,
  Model.Anthropic.FABLE_5,
  Model.Anthropic.OPUS_5_6,
  Model.Anthropic.OPUS_5_5,
  Model.Anthropic.OPUS_5,
  Model.Anthropic.OPUS_4_8,
  Model.Anthropic.OPUS_4_7,
  Model.Anthropic.SONNET_5_6,
  Model.Anthropic.SONNET_5_5,
  Model.Anthropic.SONNET_5,
  Model.Anthropic.HAIKU_5_5,
]);

function mapEffort(level: ReasoningEffortLevel, model: string): string {
  // Anthropic's adaptive thinking has no "minimal" tier; clamp to its floor.
  if (level === "minimal") return "low";
  if (level !== "xhigh") return level;
  return XHIGH_CAPABLE_MODELS.has(model) ? "xhigh" : "max";
}

// Haiku 4.5 rejects `thinking: {type: "adaptive"}` — it only supports the older
// budget-based extended thinking API, so effort maps to a token budget instead.
const BUDGET_THINKING_MODELS: ReadonlySet<string> = new Set([Model.Anthropic.HAIKU_4_5]);

const EFFORT_TO_BUDGET_TOKENS: Readonly<Record<ReasoningEffortLevel, number>> = {
  // 1024 is Anthropic's minimum thinking budget, so minimal and low coincide.
  minimal: 1024,
  low: 1024,
  medium: 4096,
  high: 8192,
  xhigh: 16384,
};

/** Minimal interface for the Anthropic SDK client used by this driver. */
interface AnthropicMessage {
  content: Array<{ type: string; text?: string }>;
  usage: {
    input_tokens: number;
    output_tokens: number;
    /**
     * Prompt tokens served from Anthropic's cache. Reported in its own bucket
     * *alongside* `input_tokens` rather than inside it, unlike OpenAI/Google.
     */
    cache_read_input_tokens?: number;
  };
  stop_reason?: string;
}

interface AnthropicClient {
  messages: {
    create(params: Record<string, unknown>): Promise<AnthropicMessage>;
  };
}

export class AnthropicDriver implements ProviderDriver {
  private client: AnthropicClient | null;
  private model: string;
  private maxTokens: number;
  private apiKeyOrEnv: string | undefined;
  private reasoningEffort: ProviderConfig["reasoningEffort"];
  private timeout: ProviderConfig["timeout"];

  constructor(config: ProviderConfig) {
    this.model = config.model;
    this.maxTokens = config.maxTokens;
    this.client = null;
    this.apiKeyOrEnv = config.apiKey;
    this.reasoningEffort = config.reasoningEffort;
    this.timeout = config.timeout;
  }

  private async getClient(): Promise<AnthropicClient> {
    if (this.client) return this.client;

    let Anthropic: unknown;
    try {
      const mod: unknown = await import("@anthropic-ai/sdk");
      Anthropic = (mod as { default: unknown }).default;
    } catch {
      throw new VisualAIConfigError(
        "Anthropic SDK not installed. Run: npm install @anthropic-ai/sdk",
      );
    }

    const apiKey = this.apiKeyOrEnv ?? process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      throw new VisualAIAuthError(
        "Anthropic API key not found. Set ANTHROPIC_API_KEY or pass apiKey in config.",
      );
    }

    this.client = new (Anthropic as new (opts: {
      apiKey: string;
      timeout?: number;
    }) => AnthropicClient)({
      apiKey,
      ...(this.timeout !== undefined && { timeout: this.timeout }),
    });
    return this.client;
  }

  async sendMessage(
    images: NormalizedImage[],
    prompt: string,
    _options?: SendMessageOptions,
  ): Promise<RawProviderResponse> {
    const client = await this.getClient();

    // Note: `imageDetail` (ProviderConfig) is intentionally not used here. Claude
    // has no detail/resolution parameter and auto-downscales images to ~1568px /
    // 1.15MP, so a higher-fidelity request would give no additional performance.
    const imageBlocks = images.map((img) => ({
      type: "image" as const,
      source: {
        type: "base64" as const,
        media_type: img.mimeType,
        data: img.base64,
      },
    }));

    try {
      const requestParams: Record<string, unknown> = {
        model: this.model,
        max_tokens: this.maxTokens,
        messages: [
          {
            role: "user",
            content: [...imageBlocks, { type: "text" as const, text: prompt }],
          },
        ],
      };

      if (this.reasoningEffort) {
        if (BUDGET_THINKING_MODELS.has(this.model)) {
          const budgetTokens = EFFORT_TO_BUDGET_TOKENS[this.reasoningEffort];
          requestParams.thinking = { type: "enabled", budget_tokens: budgetTokens };
          // Thinking tokens share the max_tokens budget and the API requires
          // budget_tokens < max_tokens, so leave room for the actual response.
          requestParams.max_tokens = Math.max(this.maxTokens, budgetTokens + DEFAULT_MAX_TOKENS);
        } else {
          requestParams.thinking = { type: "adaptive" };
          requestParams.output_config = {
            effort: mapEffort(this.reasoningEffort, this.model),
          };
        }
      }

      const message = await client.messages.create(requestParams);

      const textBlock = message.content.find((block) => block.type === "text");
      const text = textBlock?.text ?? "";

      if (message.stop_reason === "max_tokens") {
        throw new VisualAITruncationError(
          `Response truncated: Anthropic stopped due to max_tokens limit (${this.maxTokens} tokens). Increase maxTokens in your config or lower reasoningEffort.`,
          text,
          this.maxTokens,
        );
      }

      return {
        text,
        usage: {
          inputTokens: message.usage.input_tokens,
          outputTokens: message.usage.output_tokens,
          ...(message.usage.cache_read_input_tokens !== undefined && {
            cachedInputTokens: message.usage.cache_read_input_tokens,
          }),
        },
      };
    } catch (err) {
      if (err instanceof VisualAITruncationError) throw err;
      throw mapProviderError(err);
    }
  }
}
