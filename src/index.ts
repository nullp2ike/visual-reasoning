// Client
export { visualAI } from "./core/client.js";
export { drawIssueBoxes } from "./core/annotate.js";

// Constants
export {
  Provider,
  Model,
  Content,
  Layout,
  Accessibility,
  ReasoningEffort,
  ImageDetail,
  DEFAULT_MODELS,
} from "./constants.js";
export type {
  KnownModelName,
  ContentCheckName,
  LayoutCheckName,
  AccessibilityCheckName,
  ReasoningEffortLevel,
  ImageDetailLevel,
} from "./constants.js";
export type { VisualAIClient } from "./core/client.js";

// Types
export type {
  CheckResult,
  CheckOptions,
  CompareResult,
  CompareOptions,
  ChangeEntry,
  Confidence,
  AskResult,
  AskIssue,
  AskOptions,
  Issue,
  IssueBox,
  IssueBoxOptions,
  IssuePriority,
  IssueCategory,
  StatementResult,
  UsageInfo,
  VisualAIConfig,
  ImageInput,
  ImageSize,
  LocateCoordinates,
  LocateMatch,
  LocateOptions,
  LocatePoint,
  LocateResult,
  MediaInput,
  FramesInput,
  TimestampedFrameInput,
  ProviderName,
  ElementsVisibilityOptions,
  AccessibilityOptions,
  LayoutOptions,
  PageLoadOptions,
  ContentOptions,
  DiffImageResult,
  SupportedMimeType,
  SupportedVideoMimeType,
  Frame,
  FrameDedupeOptions,
  NativeVideoMetadata,
  VideoDeliveryMode,
  VideoFramesMetadata,
  VideoSamplingOptions,
} from "./types.js";
export type { VisualAIErrorCode, VisualAIKnownError } from "./errors.js";

// Zod schemas (for advanced users)
export {
  CheckResultSchema,
  CompareResultSchema,
  ChangeEntrySchema,
  ConfidenceSchema,
  AskResultSchema,
  AskIssueSchema,
  IssueSchema,
  IssueBoxSchema,
  IssuePrioritySchema,
  IssueCategorySchema,
  StatementResultSchema,
  UsageInfoSchema,
  LocateResultSchema,
  LocateMatchSchema,
  LocatePointSchema,
} from "./types.js";

// Errors
export {
  VisualAIError,
  VisualAIAuthError,
  VisualAIRateLimitError,
  VisualAIProviderError,
  VisualAIImageError,
  VisualAIVideoError,
  VisualAIResponseParseError,
  VisualAITruncationError,
  VisualAIConfigError,
  VisualAIAssertionError,
  isVisualAIKnownError,
} from "./errors.js";

// Formatting & assertions
export {
  formatCheckResult,
  formatCompareResult,
  assertVisualResult,
  assertVisualCompareResult,
} from "./format.js";
