import { z } from "zod/v3";
import type {
  AccessibilityCheckName,
  ContentCheckName,
  ImageDetailLevel,
  LayoutCheckName,
  ReasoningEffortLevel,
} from "./constants.js";

// --- Issue types ---

/** Zod schema for issue severity levels returned by checks and questions. */
export const IssuePrioritySchema = z.enum(["critical", "major", "minor"]);
/** Severity level for a detected visual issue. */
export type IssuePriority = z.infer<typeof IssuePrioritySchema>;

/** Zod schema for the categories assigned to detected visual issues. */
export const IssueCategorySchema = z.enum([
  "accessibility",
  "missing-element",
  "layout",
  "content",
  "styling",
  "functionality",
  "performance",
  "other",
]);
/** Category assigned to a detected visual issue. */
export type IssueCategory = z.infer<typeof IssueCategorySchema>;

/** Zod schema for a structured issue reported by the model. */
export const IssueSchema = z.object({
  priority: IssuePrioritySchema,
  category: IssueCategorySchema,
  description: z.string(),
  suggestion: z.string(),
});
/** Structured issue reported by a visual check or question. */
export type Issue = z.infer<typeof IssueSchema>;

// --- Per-statement result (for check) ---

/** Zod schema for model confidence labels on statement-level results. */
export const ConfidenceSchema = z.enum(["high", "medium", "low"]);
/** Confidence level attached to a statement result. */
export type Confidence = z.infer<typeof ConfidenceSchema>;

/** Zod schema for an individual statement evaluation within `check()`. */
export const StatementResultSchema = z.object({
  statement: z.string(),
  pass: z.boolean(),
  reasoning: z.string(),
  confidence: ConfidenceSchema.optional(),
  /**
   * For video inputs, the approximate timestamp (in seconds, from the start of the clip)
   * of the frame that most clearly demonstrates the statement. `null` when the statement
   * fails or applies across the whole clip. Always omitted for image inputs.
   */
  timestampSeconds: z.number().nonnegative().nullable().optional(),
});
/** Outcome of a single statement evaluated by `check()`. */
export type StatementResult = z.infer<typeof StatementResultSchema>;

// --- Usage info ---

/** Zod schema for token and latency metadata attached to API calls. */
export const UsageInfoSchema = z.object({
  inputTokens: z.number(),
  outputTokens: z.number(),
  /** Reasoning/thinking tokens consumed by the model (informational, typically included within outputTokens). */
  reasoningTokens: z.number().optional(),
  /**
   * Prompt tokens served from the provider's cache, when reported. Informational
   * only — `estimatedCost` does not apply a cache discount, because providers
   * differ on whether these are counted inside `inputTokens` (OpenAI, OpenRouter,
   * Google) or billed as a separate bucket alongside it (Anthropic).
   */
  cachedInputTokens: z.number().optional(),
  /** Cost in USD from the library's local pricing table (inputTokens/outputTokens × per-model rates). */
  estimatedCost: z.number().optional(),
  /** Actual cost in USD reported by the provider itself, when available (OpenRouter). Authoritative over `estimatedCost`. */
  reportedCost: z.number().optional(),
  durationSeconds: z.number().nonnegative().optional(),
});
/** Token usage and optional cost/latency metadata for a provider call. */
export type UsageInfo = z.infer<typeof UsageInfoSchema>;

// --- Base result (shared fields) ---

const BaseResultSchema = z.object({
  pass: z.boolean(),
  reasoning: z.string(),
  usage: UsageInfoSchema.optional(),
});

// --- check() / template result ---

/**
 * Zod schema for results returned by `check()` and template helpers.
 *
 * Note: the runtime `CheckResult` TypeScript type extends this schema with
 * an optional `frames` field that is populated client-side for video inputs.
 * Parsing a stored `CheckResult` through this schema will silently drop
 * `frames` because the schema only describes what the model returns.
 */
export const CheckResultSchema = BaseResultSchema.extend({
  issues: z.array(IssueSchema),
  statements: z.array(StatementResultSchema),
});
/**
 * Metadata describing the sampled-frame timeline used when the input was a video.
 * Populated client-side; not part of the model's response.
 */
export interface VideoFramesMetadata {
  /** Number of frames actually sent to the model (after unchanged frames were dropped). */
  count: number;
  /** Timestamp (seconds, from the start of the clip) of each sent frame, in order. */
  timestampsSeconds: number[];
  /** Total duration of the source video in seconds. */
  durationSeconds: number;
  /**
   * Number of sampled frames dropped because they did not visibly change from
   * the preceding kept frame. `0` when dedupe is disabled or nothing was dropped.
   * See `FrameDedupeOptions`.
   */
  droppedUnchanged: number;
}
/**
 * Metadata describing a video that was delivered to the model natively (as the
 * video itself rather than sampled frames). Populated client-side.
 */
export interface NativeVideoMetadata {
  /** Total duration of the source video in seconds. */
  durationSeconds: number;
  /** Sampling rate requested from the provider, in frames per second. */
  fps: number;
  /** MIME type the video was sent as. */
  mimeType: SupportedVideoMimeType;
  /** Whether the bytes went inline in the request or through the provider's file upload API. */
  delivery: "inline" | "file";
}
/** Result returned by `check()` and the template convenience methods. */
export type CheckResult = z.infer<typeof CheckResultSchema> & {
  /** Present only when the input was a video sampled into frames. Describes which frames the model saw. */
  frames?: VideoFramesMetadata;
  /** Present only when the input was a video delivered natively to the provider. */
  video?: NativeVideoMetadata;
};

// --- compare() result ---

/** Zod schema for an individual visual change reported by `compare()`. */
export const ChangeEntrySchema = z.object({
  description: z.string(),
  severity: IssuePrioritySchema,
});
/** Single visual change reported by `compare()`. */
export type ChangeEntry = z.infer<typeof ChangeEntrySchema>;

/** Zod schema for the parsed model response returned by `compare()`. */
export const CompareResultSchema = BaseResultSchema.extend({
  changes: z.array(ChangeEntrySchema).max(50),
});
// diffImage is appended client-side after the AI response is parsed,
// so it intentionally does not appear in CompareResultSchema.
/** Result returned by `compare()`, optionally including an AI-generated diff image. */
export type CompareResult = z.infer<typeof CompareResultSchema> & {
  diffImage?: DiffImageResult;
};

// --- ask() result ---

const BoxEdgesSchema = z.object({
  /** Left edge. */
  x: z.number().nonnegative(),
  /** Top edge. */
  y: z.number().nonnegative(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
});

/** Zod schema for a region of an image where an issue is visible. */
export const IssueBoxSchema = BoxEdgesSchema.extend({
  /**
   * The same box as fractions of the image's width and height, 0 to 1. The
   * other fields are whole pixels of the image as it was passed in, before any
   * resizing the library did.
   */
  normalized: BoxEdgesSchema,
});
/** A region of an image where an issue is visible. */
export type IssueBox = z.infer<typeof IssueBoxSchema>;

/** Zod schema for an issue reported by `ask()`. */
export const AskIssueSchema = IssueSchema.extend({
  /**
   * Where the issue is visible, one box per affected element. Present only when
   * `ask()` was called with `boxes`; empty when the issue has no particular
   * place on the image.
   */
  boxes: z.array(IssueBoxSchema).optional(),
});
/** Issue reported by `ask()`, with its place on the image when `boxes` was set. */
export type AskIssue = z.infer<typeof AskIssueSchema>;

/**
 * Zod schema for results returned by `ask()`.
 *
 * Note: the runtime `AskResult` TypeScript type extends this schema with an
 * optional `frames` field that is populated client-side for video inputs.
 * Parsing a stored `AskResult` through this schema will silently drop
 * `frames` because the schema only describes what the model returns.
 */
export const AskResultSchema = z.object({
  summary: z.string(),
  issues: z.array(AskIssueSchema),
  /**
   * For video inputs, the indices of frames the model relied on to answer.
   * Indices are 0-based and refer to entries in `frames.timestampsSeconds`.
   *
   * Nullable because providers with strict structured-output schemas (e.g. OpenAI)
   * must mark every field required and represent "no value" as `null` rather than
   * omitting the key, even for image inputs that were never asked to populate it.
   */
  frameReferences: z.array(z.number().int().nonnegative()).nullable().optional(),
  /**
   * For natively delivered video, the timestamps (seconds from the start of
   * the clip) the model relied on to answer. The native counterpart of
   * `frameReferences`. Nullable for the same strict-schema reason.
   */
  timestampReferences: z.array(z.number().nonnegative()).nullable().optional(),
  usage: UsageInfoSchema.optional(),
});
/** Result returned by `ask()`. */
export type AskResult = Omit<
  z.infer<typeof AskResultSchema>,
  "frameReferences" | "timestampReferences"
> & {
  /** Present only when the input was a video sampled into frames. Indices into `frames.timestampsSeconds`. */
  frameReferences?: number[];
  /** Present only when the input was a video delivered natively. Seconds from the start of the clip. */
  timestampReferences?: number[];
  /** Present only when the input was a video sampled into frames. Describes which frames the model saw. */
  frames?: VideoFramesMetadata;
  /** Present only when the input was a video delivered natively to the provider. */
  video?: NativeVideoMetadata;
};

// --- locate() result ---

/** A position in an image, `x` from the left edge and `y` from the top edge. */
export const LocatePointSchema = z.object({ x: z.number(), y: z.number() });

/** A position in an image. */
export type LocatePoint = z.infer<typeof LocatePointSchema>;

/** Zod schema for one element `locate()` found. */
export const LocateMatchSchema = z.object({
  /** Short name of the matched element, enough to tell several matches apart. */
  label: z.string(),
  /**
   * Where a click or tap reaches the element, in whole pixels of the image as
   * it was passed in (before any resizing the library did).
   */
  point: LocatePointSchema,
  /**
   * The same point as fractions of the image's width and height, 0 to 1. Use
   * it when the surface you click on is not the screenshot's size, for example
   * a viewport measured in CSS pixels on a high-density display.
   */
  normalized: LocatePointSchema,
});

/** One element `locate()` found. */
export type LocateMatch = z.infer<typeof LocateMatchSchema>;

/** Zod schema for results returned by `locate()`. */
export const LocateResultSchema = z.object({
  /**
   * Every element that fits the description, most likely first; equally
   * likely matches run top to bottom, then left to right. Empty when no
   * element on screen fits.
   */
  matches: z.array(LocateMatchSchema),
  /** Which elements the model matched, or why it matched none. */
  reasoning: z.string(),
  /** Pixel size of the image that was passed in. `point` values are in this space. */
  imageSize: z.object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  }),
  usage: UsageInfoSchema.optional(),
});

/** Result returned by `locate()`. */
export type LocateResult = z.infer<typeof LocateResultSchema>;

/** Pixel dimensions of an image. */
export type ImageSize = LocateResult["imageSize"];

/**
 * The coordinate convention `locate()` asks the model to answer in.
 * `"normalized"` is 0 to 1000 across each axis; `"pixels"` is pixels of the
 * image as sent to the provider. `"auto"` picks the convention the configured
 * provider's models are most accurate with. The result is in original-image
 * pixels whichever is used.
 */
export type LocateCoordinates = "auto" | "normalized" | "pixels";

// --- Image / media input ---

/** Supported input shapes for image arguments accepted by the client. */
export type ImageInput = Buffer | Uint8Array | string;

/**
 * Supported input shapes for media arguments accepted by the client.
 * Identical to `ImageInput` today — the client auto-detects whether the bytes are
 * an image or a video.
 */
export type MediaInput = ImageInput;

/**
 * A single pre-sampled frame with an explicit timestamp. Use this shape when
 * you want to control the timestamp the model sees; otherwise pass a bare
 * `ImageInput` and the timestamp is derived from `fps` and the frame's position.
 */
export interface TimestampedFrameInput {
  /** Image source for the frame (buffer, data URL, base64, file path, or URL). */
  image: ImageInput;
  /** Timestamp in seconds, from the start of the sequence. Derived from `fps` when omitted. */
  timestampSeconds?: number;
}

/**
 * Pre-sampled frames supplied directly instead of a video file. Useful when you
 * already have an array of screenshots and cannot (or would rather not) pass a
 * video — this path never loads ffmpeg. Passed to `check()` / `ask()` in place
 * of a `MediaInput`; downstream handling is identical to a sampled video.
 */
export interface FramesInput {
  /**
   * Ordered frames, earliest first. Each entry is an image source or a
   * `{ image, timestampSeconds }` pair. Must be non-empty and is capped at the
   * same per-request frame limit as video sampling (60).
   */
  frames: ReadonlyArray<ImageInput | TimestampedFrameInput>;
  /**
   * Frame rate used to derive timestamps for frames that don't carry their own
   * `timestampSeconds` (frame `i` maps to `i / fps` seconds). Default `1`.
   */
  fps?: number;
  /**
   * Drop frames that did not visibly change from the preceding kept frame
   * before sending to the provider. Default `true`. See `FrameDedupeOptions`.
   */
  dedupe?: FrameDedupeOptions;
}

/** Supported image MIME types accepted by all providers. */
export type SupportedMimeType = "image/jpeg" | "image/png" | "image/webp" | "image/gif";

/** Supported video MIME types the client can accept and sample frames from. */
export type SupportedVideoMimeType =
  | "video/mp4"
  | "video/webm"
  | "video/quicktime"
  | "video/x-matroska";

// --- Provider names ---

/** Supported provider identifiers. */
export type ProviderName = "anthropic" | "openai" | "google" | "openrouter";

// --- VisualAI config ---

/**
 * Configuration for creating a visual AI client.
 *
 * @example
 * ```ts
 * const client = visualAI({
 *   model: "gpt-5-mini",
 *   apiKey: process.env.OPENAI_API_KEY,
 * });
 * ```
 */
export interface VisualAIConfig {
  apiKey?: string;
  model?: string;
  /** Enable error diagnostic logging to stderr. Does not enable prompt/response logging — use `debugPrompt` and `debugResponse` for that. */
  debug?: boolean;
  /** Log prompts to stderr. */
  debugPrompt?: boolean;
  /** Log responses to stderr. */
  debugResponse?: boolean;
  maxTokens?: number;
  reasoningEffort?: ReasoningEffortLevel;
  /**
   * Longest-edge pixel cap for image inputs before they are sent to the
   * provider. Defaults to 1568. Raising it only helps providers that accept
   * higher-resolution requests (OpenAI with `imageDetail: "high"` scales into a
   * 2048px box); Anthropic re-downscales to ~1568px regardless.
   */
  maxImageDimension?: number;
  /**
   * Image-detail hint mapped per provider: OpenAI/OpenRouter `detail`, Google
   * `mediaResolution`. `"auto"` (default) sends no detail field. No effect on
   * Anthropic (Claude auto-downscales images).
   */
  imageDetail?: ImageDetailLevel;
  /**
   * Per-request timeout in milliseconds, forwarded to the provider SDK.
   * Omitted by default, so each SDK's own default applies (OpenAI and
   * OpenRouter 10 minutes, Google 1 minute, Anthropic per its own rules).
   *
   * Worth setting for heavy reasoning models: they can spend many minutes on a
   * single call, and the SDK default lets a request hang far longer than most
   * test suites should tolerate. Note that provider SDKs retry timed-out
   * requests, so total wall time can exceed this value by a multiple.
   */
  timeout?: number;
  trackUsage?: boolean;
}

// --- Template option types ---

/** Optional instructions for `check()`. */
export interface CheckOptions {
  instructions?: readonly string[];
  /**
   * Frame-sampling configuration applied when the input is a video.
   * Ignored for image inputs. See `VideoSamplingOptions` for defaults.
   */
  video?: VideoSamplingOptions;
}

/** Settings for the bounding boxes `ask()` returns with each issue. */
export interface IssueBoxOptions {
  /**
   * Coordinate convention the model is asked to answer in. Defaults to
   * `"auto"`. Change it only to compare conventions: the result is in
   * original-image pixels either way.
   */
  coordinates?: LocateCoordinates;
}

/** Optional instructions for `ask()`. */
export interface AskOptions {
  instructions?: readonly string[];
  /**
   * Also return where each issue is on the image, as `issues[].boxes`. Default
   * `false`. Image input only: a video or `FramesInput` throws
   * `VisualAIConfigError`. Draw the result with `drawIssueBoxes()`.
   */
  boxes?: boolean | IssueBoxOptions;
  /**
   * Frame-sampling configuration applied when the input is a video.
   * Ignored for image inputs. See `VideoSamplingOptions` for defaults.
   */
  video?: VideoSamplingOptions;
}

/** Options for `locate()`. */
export interface LocateOptions {
  instructions?: readonly string[];
  /**
   * The most candidates to return. Defaults to 5. A description that fits
   * more elements than this returns the likeliest ones.
   */
  maxMatches?: number;
  /**
   * Coordinate convention the model is asked to answer in. Defaults to
   * `"auto"`. Change it only to compare conventions: the result is in
   * original-image pixels either way.
   */
  coordinates?: LocateCoordinates;
}

// --- Diff image types ---

/** Metadata and binary content for an AI-generated diff image. */
export interface DiffImageResult {
  data: Buffer;
  width: number;
  height: number;
  mimeType: "image/png";
}

/** Optional prompt, instructions, and diff configuration for `compare()`. */
export interface CompareOptions {
  prompt?: string;
  instructions?: readonly string[];
  diffImage?: boolean;
}

/** Optional instructions for `elementsVisible()` and `elementsHidden()`. */
export interface ElementsVisibilityOptions {
  instructions?: readonly string[];
  /**
   * Whether the screenshot shows the interface in its finished state. Defaults
   * to `true`, which is what a test asserting on a settled screen wants: an
   * element under a loading spinner, skeleton or error overlay is reported as
   * not properly visible, because the overlay says the content is not ready.
   *
   * Set to `false` when the screenshot was deliberately captured mid-load, so
   * loading chrome is expected rather than a defect. The finished-state rules
   * are then left out of the prompt entirely, and only presence and clipping
   * are judged. Note this omits the guidance rather than inverting it — to have
   * the model actively disregard loading indicators, say so in `instructions`.
   */
  finalState?: boolean;
  /**
   * Whether an element that is present but clearly badly rendered should fail.
   * Defaults to `false`: `elementsVisible()` is a presence check, and an element
   * counts as visible if it is there at all, whatever it looks like.
   *
   * Set to `true` to judge presentation as well. Text at contrast too low to
   * read, elements overlapping, an element out of alignment with its siblings,
   * or text cut off mid-word then fail, with the model told to say the element
   * is present before naming the defect. Opt in per assertion where a rendering
   * defect is the thing being checked: measured with the rule on and off, it
   * caught exactly the bullet naming a present-but-overlapping element and
   * nothing else, while making the better model noticeably flakier on plain
   * presence questions.
   *
   * Ignored by `elementsHidden()`, where the question is absence and a rendering
   * defect cannot change the answer.
   */
  requireCorrectRendering?: boolean;
}

/** Options for the built-in accessibility template. */
export interface AccessibilityOptions {
  checks?: AccessibilityCheckName[];
  instructions?: readonly string[];
}

/** Options for the built-in layout template. */
export interface LayoutOptions {
  checks?: LayoutCheckName[];
  instructions?: readonly string[];
}

/** Options for the built-in page-load template. */
export interface PageLoadOptions {
  expectLoaded?: boolean;
  instructions?: readonly string[];
}

/** Options for the built-in content template. */
export interface ContentOptions {
  checks?: ContentCheckName[];
  instructions?: readonly string[];
}

// --- Normalized image (internal) ---

/** Internal normalized image representation passed to provider drivers. */
export interface NormalizedImage {
  readonly data: Buffer;
  readonly mimeType: SupportedMimeType;
  readonly base64: string;
}

// --- Video sampling ---

/**
 * Options for sampling frames from a video input. Defaults match the v1
 * sampling strategy: 1 fps, capped at 10 frames, max duration 10 s.
 */
export interface VideoSamplingOptions {
  /**
   * Sampling rate in frames per second. Default `1`. When `fps × duration`
   * exceeds `maxFrames`, frame sampling lowers the rate to `maxFrames / duration`
   * so the frames span the whole clip.
   */
  fps?: number;
  /**
   * Maximum number of frames extracted regardless of duration. Default `10`.
   * Frames are spread across the whole clip rather than truncated at the start.
   * Hard-capped at `60` to keep memory bounded; values above the cap throw
   * `VisualAIVideoError`.
   */
  maxFrames?: number;
  /**
   * Maximum video duration accepted, in seconds. Videos longer than this
   * cause `VisualAIVideoError` to be thrown before any provider call.
   * Default `10`.
   */
  maxDurationSeconds?: number;
  /**
   * Drop sampled frames that did not visibly change from the preceding kept
   * frame before sending to the provider. Default `true`. See `FrameDedupeOptions`.
   * Only applies when frames are sampled; ignored for native delivery.
   */
  dedupe?: FrameDedupeOptions;
  /**
   * How the video reaches the model. Default `"auto"`. See `VideoDeliveryMode`.
   */
  mode?: VideoDeliveryMode;
  /**
   * Folder for the temporary copy of a video passed as a `Buffer`, base64 or
   * data URL, which ffmpeg has to read from a file. Created if missing and
   * removed after the call. Falls back to `VISUAL_AI_TEMP_DIR`, then the OS
   * temp folder. A video passed as a file path never needs one, and frames are
   * streamed from ffmpeg without touching disk.
   */
  tempDir?: string;
}

/**
 * How a video input is delivered to the model.
 *
 * - `"auto"` (default): send the video itself when the provider accepts video
 *   natively (Google models), otherwise sample frames with ffmpeg.
 * - `"native"`: always send the video itself. Throws `VisualAIConfigError`
 *   when the provider has no native video support.
 * - `"frames"`: always sample frames with ffmpeg, whatever the provider.
 *
 * Native delivery still probes the duration and enforces `maxDurationSeconds`
 * before any provider call, and passes `fps` on as the provider's sampling
 * rate. `maxFrames` and `dedupe` apply to frame sampling only. Pre-sampled
 * `FramesInput` is always sent as frames.
 */
export type VideoDeliveryMode = "auto" | "native" | "frames";

/**
 * Controls dropping of frames that did not visibly change from the previous
 * kept frame, so a static screen does not cost input tokens for every sample.
 *
 * - `true` (default): drop unchanged frames using the default threshold.
 * - `false`: send every sampled frame.
 * - `{ threshold }`: the fraction `(0, 1]` of a frame's pixels that must differ
 *   from the last kept frame for it to count as changed. Default `0.001` (0.1%,
 *   roughly a 37x37 px region on a 1568x880 frame). Lower it to keep smaller
 *   changes; raise it to ignore more.
 *
 * Each frame is compared against the most recently *kept* frame, so gradual
 * drift accumulates and is eventually kept. The first frame is always kept.
 * Pixel-level compression noise and tiny flickers such as a blinking text
 * caret fall below the default threshold.
 */
export type FrameDedupeOptions = boolean | { threshold?: number };

/** Internal normalized video passed to a provider driver's `sendVideoMessage`. */
export interface NormalizedVideo {
  readonly data: Buffer;
  readonly mimeType: SupportedVideoMimeType;
  /** Probed duration in seconds; already checked against `maxDurationSeconds`. */
  readonly durationSeconds: number;
  /** Sampling rate to request from the provider, in frames per second. */
  readonly fps: number;
}

/**
 * A single frame extracted from a video input. Identical in shape to
 * `NormalizedImage` so it can be passed transparently to provider drivers.
 */
export interface Frame extends NormalizedImage {
  /** 0-based timestamp (seconds, from the start of the clip) of this frame. */
  readonly timestampSeconds: number;
  /** 0-based index of this frame within the sampled sequence. */
  readonly index: number;
}
