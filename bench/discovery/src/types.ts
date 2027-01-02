import { z } from "zod/v3";
import { IssueSchema, UsageInfoSchema } from "../../../src/types.js";

// --- Dataset manifest ---

export const ManifestEntrySchema = z.object({
  /** Anonymous stable ID (img_01…). The only identifier the run pipeline uses. */
  imageId: z.string().regex(/^img_\d{2,}$/),
  /** Real filename in the dataset directory. Never sent to a model. */
  filename: z.string(),
  sha256: z.string(),
  expectedIssues: z.array(z.string()),
});
export type ManifestEntry = z.infer<typeof ManifestEntrySchema>;

/** An image removed from the dataset. Its ID is never reassigned to another file. */
export const RetiredEntrySchema = z.object({
  imageId: z.string().regex(/^img_\d{2,}$/),
  filename: z.string(),
  sha256: z.string(),
});
export type RetiredEntry = z.infer<typeof RetiredEntrySchema>;

export const ManifestSchema = z.object({
  schemaVersion: z.literal(1),
  promptHash: z.string(),
  generatedAt: z.string(),
  entries: z.array(ManifestEntrySchema),
  /** Ledger of removed images so their IDs stay retired (default for pre-ledger manifests). */
  retired: z.array(RetiredEntrySchema).default([]),
});
export type Manifest = z.infer<typeof ManifestSchema>;

// --- Per-run record (one JSON file per model x image x rep) ---

export const RunRecordSchema = z.object({
  schemaVersion: z.literal(1),
  model: z.string(),
  provider: z.string(),
  imageId: z.string(),
  rep: z.number().int().positive(),
  promptHash: z.string(),
  reasoningEffort: z.string(),
  /** Image-fidelity hint used for this run (optional; absent → "auto" on pre-fidelity records). */
  imageFidelity: z.string().optional(),
  /** Output token budget used for this run (optional; absent on pre-budget records). */
  maxTokens: z.number().int().positive().optional(),
  timestamp: z.string(),
  status: z.enum(["ok", "error"]),
  result: z
    .object({
      summary: z.string(),
      issues: z.array(IssueSchema),
    })
    .optional(),
  usage: UsageInfoSchema.optional(),
  error: z
    .object({
      name: z.string(),
      message: z.string(),
      attempts: z.number().int(),
    })
    .optional(),
});
export type RunRecord = z.infer<typeof RunRecordSchema>;

// --- Judge verdict ---

/**
 * One reported issue as a decision judge (Jev) classified it: the expected
 * defect it picked, or `null` for none, with the probability it gave that
 * option and its own calibrated confidence. Chat-model judges don't produce these.
 */
export const JudgeDecisionSchema = z.object({
  reportedIndex: z.number().int().nonnegative(),
  expectedIndex: z.number().int().nonnegative().nullable(),
  probability: z.number().min(0).max(1),
  confidence: z.number().min(0).max(1),
});
export type JudgeDecision = z.infer<typeof JudgeDecisionSchema>;

export const JudgeVerdictSchema = z.object({
  expected: z.array(
    z.object({
      expectedIndex: z.number().int().nonnegative(),
      found: z.boolean(),
      matchedReportedIndexes: z.array(z.number().int().nonnegative()),
      reasoning: z.string(),
    }),
  ),
  /** Reported issue indexes that match none of the expected issues. */
  extraReportedIndexes: z.array(z.number().int().nonnegative()),
  /** Per-reported-issue decisions, from decision judges only. */
  decisions: z.array(JudgeDecisionSchema).optional(),
});
export type JudgeVerdict = z.infer<typeof JudgeVerdictSchema>;

/**
 * What a chat-model judge returns: a verdict without `decisions`. Probabilities
 * and confidence only come from a decision judge; a chat judge asked for them
 * would invent the numbers, so its schema (and anything it returns) has none.
 */
export const ChatJudgeVerdictSchema = JudgeVerdictSchema.omit({ decisions: true });

export const JudgeCacheEntrySchema = z.object({
  judgeModel: z.string(),
  judgePromptVersion: z.string(),
  expectedIssues: z.array(z.string()),
  reportedIssues: z.array(z.string()),
  verdict: JudgeVerdictSchema,
});
export type JudgeCacheEntry = z.infer<typeof JudgeCacheEntrySchema>;

// --- Manual overrides ---

/** Keyed by `${model}/${imageId}/rep_${n}`. */
export const OverridesSchema = z.record(
  z.object({
    /** Keyed by expectedIndex (as string). */
    expected: z.record(z.enum(["found", "missed"])).optional(),
    /** Keyed by reportedIndex (as string). */
    extras: z.record(z.enum(["extra", "not-extra"])).optional(),
    note: z.string().optional(),
  }),
);
export type Overrides = z.infer<typeof OverridesSchema>;

// --- Resolved (scored) cell ---

export const ResolvedExpectedSchema = z.object({
  expectedIndex: z.number().int().nonnegative(),
  found: z.boolean(),
  matchedReportedIndexes: z.array(z.number().int().nonnegative()),
  reasoning: z.string(),
  overridden: z.boolean(),
});

export const ResolvedCellSchema = z.object({
  model: z.string(),
  /** (model, reasoningEffort) identity — see seriesId(). Cells with the same model but different effort stay distinct. */
  series: z.string(),
  imageId: z.string(),
  rep: z.number().int().positive(),
  status: z.enum(["ok", "error"]),
  /** Model-reported issues, verbatim, for display and override targeting. */
  reportedIssues: z.array(IssueSchema),
  summary: z.string().optional(),
  expected: z.array(ResolvedExpectedSchema),
  /** Reported indexes judged as not matching any expected issue (after overrides). */
  extraReportedIndexes: z.array(z.number().int().nonnegative()),
  overridden: z.boolean(),
  /** The judge's per-reported-issue decisions, verbatim (decision judges only; overrides don't touch them). */
  decisions: z.array(JudgeDecisionSchema).optional(),
  usage: UsageInfoSchema.optional(),
  error: z.object({ name: z.string(), message: z.string() }).optional(),
});
export type ResolvedCell = z.infer<typeof ResolvedCellSchema>;

// --- Per-model metrics ---

export const ModelMetricsSchema = z.object({
  /** (model, reasoningEffort) identity — the leaderboard/matrix row key. See seriesId(). */
  series: z.string(),
  model: z.string(),
  provider: z.string(),
  /**
   * Reasoning/thinking effort these runs used (from the run records). Each series
   * pins exactly one effort — the (model, effort) pair is the row identity, so a
   * model benchmarked at several efforts appears as several rows.
   */
  reasoningEffort: z.string(),
  okRuns: z.number().int(),
  failedRuns: z.number().int(),
  /** Mean per-expected-issue detection rate across reps (primary ranking column). */
  meanRecall: z.number().nullable(),
  /** Share of expected issues found in at least one rep. */
  anyRecall: z.number().nullable(),
  /** Share of expected issues with detection rate strictly between 0 and 1. */
  flakiness: z.number().nullable(),
  /** Mean count of extra (unmatched) reported issues per ok run, all images. */
  extrasPerRun: z.number().nullable(),
  /** Share of negative-control reps with zero reported issues. */
  noBugsCleanRate: z.number().nullable(),
  latencyMedianSeconds: z.number().nullable(),
  latencyP95Seconds: z.number().nullable(),
  meanCostPerRun: z.number().nullable(),
  totalCost: z.number().nullable(),
  meanInputTokens: z.number().nullable(),
  meanOutputTokens: z.number().nullable(),
  meanReasoningTokens: z.number().nullable(),
  /**
   * Share of input tokens served from the provider's prompt cache, token-weighted
   * across runs. `null` when no run reported cached-token data at all, which is
   * distinct from a reported 0 (cache exists but never hit).
   *
   * Defaulted so scores files written before this metric existed still parse —
   * adding a metric must not force a re-score just to render a report.
   */
  cacheHitRate: z.number().nullable().default(null),
});
export type ModelMetrics = z.infer<typeof ModelMetricsSchema>;

// --- scores.json ---

export const ScoresSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string(),
  prompt: z.string(),
  promptHash: z.string(),
  reasoningEffort: z.string(),
  repeats: z.number().int(),
  judgeModel: z.string(),
  judgePromptVersion: z.string(),
  overrideCount: z.number().int(),
  models: z.array(ModelMetricsSchema),
  cells: z.array(ResolvedCellSchema),
});
export type Scores = z.infer<typeof ScoresSchema>;
