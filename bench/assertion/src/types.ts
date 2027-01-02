import { z } from "zod/v3";
import { ConfidenceSchema, UsageInfoSchema } from "../../../src/types.js";

// --- Ground truth: the statement bank ---

export const CATEGORIES = [
  "element-displayed",
  "image-loaded",
  "text-correct",
  "state",
  "no-errors",
  "rendering",
  "near-miss",
  "page-verdict",
] as const;
export const CategorySchema = z.enum(CATEGORIES);
export type Category = z.infer<typeof CategorySchema>;

/**
 * Why a statement's truth differs on an image. `primary` is what a test author
 * would assert about that image's seeded defect; `collateral` is a side effect
 * of it. Only primary flips enter the headline.
 */
export const FlipRoleSchema = z.enum(["primary", "collateral"]);
export type FlipRole = z.infer<typeof FlipRoleSchema>;

export const BankStatementSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "ids are lowercase kebab-case"),
    category: CategorySchema,
    /** Which batched call carries the statement; `null` sends it alone (the page verdict). */
    batch: z.number().int().positive().nullable(),
    statement: z.string().min(1),
    /** Truth on the clean control, and on every image not listed under `flips`. */
    default: z.boolean(),
    flips: z.array(z.object({ file: z.string().min(1), role: FlipRoleSchema }).strict()),
    /** Images where the claim is ambiguous: still sent, never graded. */
    skip: z.array(z.object({ file: z.string().min(1), reason: z.string().min(1) }).strict()),
  })
  .strict();
export type BankStatement = z.infer<typeof BankStatementSchema>;

export const StatementBankSchema = z
  .object({
    schemaVersion: z.literal(1),
    /** Bumped on any edit to truth, roles or skips, so two reports are comparable at a glance. */
    revision: z.number().int().positive(),
    /** The defect-free image. A statement's `default` is its truth here. */
    control: z.string().min(1),
    images: z.array(z.string().min(1)).min(1),
    /** `check()` instructions passed with statements that are sent alone. */
    soloInstructions: z.array(z.string().min(1)),
    statements: z.array(BankStatementSchema).min(1),
  })
  .strict();
export type StatementBank = z.infer<typeof StatementBankSchema>;

// --- Run records ---

export const TRACKS = ["batched", "verdict", "single"] as const;
export const TrackSchema = z.enum(TRACKS);
export type Track = z.infer<typeof TrackSchema>;

export const CallAnswerSchema = z.object({
  statement: z.string(),
  pass: z.boolean(),
  reasoning: z.string(),
  confidence: ConfidenceSchema.optional(),
});
export type CallAnswer = z.infer<typeof CallAnswerSchema>;

export const CallRecordSchema = z.object({
  /** `b<N>` for a batch, otherwise the id of the one statement sent. */
  unit: z.string().min(1),
  /** Ids and texts in the order they were sent. */
  statementIds: z.array(z.string()).min(1),
  statements: z.array(z.string()).min(1),
  instructions: z.array(z.string()),
  /** Order-independent hash of the ids, texts and instructions: what makes a call stale. */
  statementsHash: z.string(),
  /** Labels only. A different prompt hash marks the call outdated; it stays graded. */
  libraryVersion: z.string(),
  libraryPromptHash: z.string(),
  timestamp: z.string(),
  status: z.enum(["ok", "error"]),
  answers: z.array(CallAnswerSchema).optional(),
  usage: UsageInfoSchema.optional(),
  error: z
    .object({ name: z.string(), message: z.string(), attempts: z.number().int().positive() })
    .optional(),
});
export type CallRecord = z.infer<typeof CallRecordSchema>;

export const RunRecordSchema = z.object({
  schemaVersion: z.literal(1),
  model: z.string(),
  provider: z.enum(["anthropic", "openai", "google", "openrouter"]),
  filename: z.string(),
  imageSha256: z.string(),
  track: TrackSchema,
  rep: z.number().int().positive(),
  reasoningEffort: z.string(),
  imageFidelity: z.string(),
  maxTokens: z.number().int().positive(),
  calls: z.array(CallRecordSchema),
});
export type RunRecord = z.infer<typeof RunRecordSchema>;

// --- Grading ---

export interface GradedAnswer {
  series: string;
  filename: string;
  track: Track;
  rep: number;
  statementId: string;
  /** The model's verdict on the statement. */
  answer: boolean;
  expected: boolean;
  /** False where the bank skips this statement on this image. */
  graded: boolean;
  role: FlipRole | null;
  correct: boolean;
  confidence?: z.infer<typeof ConfidenceSchema>;
  reasoning: string;
}

export type CallOutcome = "ok" | "error" | "invalid" | "stale";

export interface CallSummary {
  series: string;
  model: string;
  provider: string;
  reasoningEffort: string;
  imageFidelity: string;
  filename: string;
  track: Track;
  rep: number;
  unit: string;
  outcome: CallOutcome;
  /** Produced under a different `check()` prompt than the current one. */
  outdated: boolean;
  usage?: z.infer<typeof UsageInfoSchema>;
}

// --- Scores (committed; the published report is built from this alone) ---

const RateSchema = z.number().nullable();

export const SeriesMetricsSchema = z.object({
  series: z.string(),
  model: z.string(),
  provider: z.string(),
  reasoningEffort: z.string(),
  imageFidelity: z.string(),
  /** Mean of defect detection and baseline accuracy: the leaderboard sort key. */
  score: RateSchema,
  scoreLow: RateSchema,
  scoreHigh: RateSchema,
  /** Series in a tier cannot be told apart from its best one; null when the series is partial. */
  tier: z.number().int().positive().nullable(),
  /** Per image, in bank order: `d` detection on its flipped statements, `b` baseline accuracy. */
  imageStats: z.array(z.object({ d: RateSchema, b: RateSchema })),
  defectDetection: RateSchema,
  defectDetectionLow: RateSchema,
  defectDetectionHigh: RateSchema,
  baselineAccuracy: RateSchema,
  falsePassRateDefects: RateSchema,
  falsePassRate: RateSchema,
  falseFailRate: RateSchema,
  flipFlakiness: RateSchema,
  nearMissAccuracy: RateSchema,
  verdictDetection: RateSchema,
  verdictControlPasses: z.number().int().nonnegative(),
  verdictControlReps: z.number().int().nonnegative(),
  accuracyHighConfidence: RateSchema,
  accuracyOtherConfidence: RateSchema,
  highConfidenceShare: RateSchema,
  wrongAnswersHighConfidenceShare: RateSchema,
  singleDefectDetection: RateSchema,
  batchedDefectDetectionMatched: RateSchema,
  singleBaselineAccuracy: RateSchema,
  batchedBaselineAccuracyMatched: RateSchema,
  /** Per category: defect statements caught in most reps, of those the category holds. */
  categories: z.record(z.object({ caught: z.number().int(), total: z.number().int() })),
  /** Graded (image, statement) pairs with at least one answer, of those planned. */
  coverage: RateSchema,
  okCalls: z.number().int().nonnegative(),
  failedCalls: z.number().int().nonnegative(),
  invalidCalls: z.number().int().nonnegative(),
  outdatedCalls: z.number().int().nonnegative(),
  latencyMedianSeconds: RateSchema,
  latencyP95Seconds: RateSchema,
  meanCostPerCall: RateSchema,
  totalCost: RateSchema,
  meanReasoningTokens: RateSchema,
});
export type SeriesMetrics = z.infer<typeof SeriesMetricsSchema>;

export const ReferenceRowSchema = z.object({
  label: z.string(),
  description: z.string(),
  score: RateSchema,
  defectDetection: RateSchema,
  baselineAccuracy: RateSchema,
  falsePassRateDefects: RateSchema,
  falsePassRate: RateSchema,
  falseFailRate: RateSchema,
});
export type ReferenceRow = z.infer<typeof ReferenceRowSchema>;

/**
 * One (series, image, statement, track) cell with its repeats packed into
 * strings, so the committed file stays small: `a` holds one character per rep
 * (`P` pass, `F` fail, `-` no answer) and `c` the confidence (`h`, `m`, `l`, `?`).
 */
export const PackedCellSchema = z.object({
  s: z.number().int().nonnegative(),
  f: z.number().int().nonnegative(),
  q: z.number().int().nonnegative(),
  t: z.enum(["b", "v", "s"]),
  a: z.string(),
  c: z.string(),
  /** Reasoning for wrong answers only, capped in count and length. */
  w: z.array(z.object({ r: z.number().int().positive(), why: z.string() })).optional(),
});
export type PackedCell = z.infer<typeof PackedCellSchema>;

export const ScoresSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string(),
  dataset: z.string(),
  libraryVersion: z.string(),
  libraryPromptHash: z.string(),
  bank: StatementBankSchema,
  series: z.array(SeriesMetricsSchema),
  references: z.array(ReferenceRowSchema),
  cells: z.array(PackedCellSchema),
  staleCalls: z.number().int().nonnegative(),
});
export type Scores = z.infer<typeof ScoresSchema>;
