import { z } from "zod/v3";
import { UsageInfoSchema } from "../../../src/types.js";

// --- Ground truth: the target bank ---

/**
 * How a description identifies its element. Results are broken down by kind,
 * because the skills differ: reading a label, recognising a glyph, telling
 * look-alikes apart, inferring what a control is for, or returning every match
 * of a description that is deliberately under-specified.
 */
export const KINDS = ["text", "icon", "disambiguation", "purpose", "multi-match"] as const;
export const KindSchema = z.enum(KINDS);
export type Kind = z.infer<typeof KindSchema>;

/**
 * A clickable region in pixels of the original screenshot, `x`/`y` being its
 * top-left corner. A click anywhere inside it reaches the element.
 */
export const BoxSchema = z
  .object({
    x: z.number().int().nonnegative(),
    y: z.number().int().nonnegative(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    /**
     * Set where one match is plainly the likeliest: the first candidate must
     * land in a primary box. With no primary, any box satisfies the headline.
     */
    primary: z.literal(true).optional(),
  })
  .strict();
export type Box = z.infer<typeof BoxSchema>;

export const TargetOverrideSchema = z
  .object({
    file: z.string().min(1),
    /**
     * The matching regions on this image. Omitted where they are the same as on
     * the control and only the screenshot around them differs; `[]` where the
     * element is not on this image.
     */
    boxes: z.array(BoxSchema).optional(),
    /** What is different about this image, so a reader can check the entry by eye. */
    note: z.string().min(1),
  })
  .strict();
export type TargetOverride = z.infer<typeof TargetOverrideSchema>;

export const TargetSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "ids are lowercase kebab-case"),
    kind: KindSchema,
    /** The text handed to `locate()`. */
    description: z.string().min(1),
    /**
     * Every region matching the description on the control, in the order the
     * candidates should come back: primaries first, ties in reading order.
     * `[]` means the element is not on the control.
     */
    boxes: z.array(BoxSchema),
    /**
     * The defect images this target is also run on. A target runs on the
     * control and on these, nowhere else: the other screenshots are near-copies
     * of the control and would only repeat its answer.
     */
    overrides: z.array(TargetOverrideSchema),
  })
  .strict();
export type Target = z.infer<typeof TargetSchema>;

export const TargetBankSchema = z
  .object({
    schemaVersion: z.literal(1),
    /** Bumped on any edit to boxes or overrides, so two reports are comparable at a glance. */
    revision: z.number().int().positive(),
    /** The defect-free image. A target's `boxes` are its truth here. */
    control: z.string().min(1),
    images: z.array(z.string().min(1)).min(1),
    targets: z.array(TargetSchema).min(1),
  })
  .strict();
export type TargetBank = z.infer<typeof TargetBankSchema>;

// --- Run records ---

/** The coordinate conventions a model can be asked to answer in. A sweep axis. */
export const CONVENTIONS = ["normalized", "pixels"] as const;
export const ConventionSchema = z.enum(CONVENTIONS);
export type Convention = z.infer<typeof ConventionSchema>;

/** A candidate as `locate()` returned it: a point in pixels of the original screenshot. */
export const CandidateSchema = z.object({
  label: z.string(),
  x: z.number().int(),
  y: z.number().int(),
});
export type Candidate = z.infer<typeof CandidateSchema>;

export const CallRecordSchema = z.object({
  /** The id of the target asked for. */
  unit: z.string().min(1),
  description: z.string().min(1),
  /** Hash of the id and description: what makes a call stale. Boxes are not part of it. */
  targetHash: z.string(),
  /** Labels only. A different prompt hash marks the call outdated; it stays graded. */
  libraryVersion: z.string(),
  libraryPromptHash: z.string(),
  timestamp: z.string(),
  status: z.enum(["ok", "error"]),
  /** Candidates in the order the model ranked them. */
  matches: z.array(CandidateSchema).optional(),
  reasoning: z.string().optional(),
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
  /** The convention the model was asked to answer in, never `auto`. */
  coordinates: ConventionSchema,
  rep: z.number().int().positive(),
  reasoningEffort: z.string(),
  imageFidelity: z.string(),
  maxTokens: z.number().int().positive(),
  calls: z.array(CallRecordSchema),
});
export type RunRecord = z.infer<typeof RunRecordSchema>;

// --- Grading ---

/** What one call's candidates amount to against the regions that match its target. */
export interface CallGrade {
  /** Regions matching the target on this image; 0 where the element is absent. */
  expected: number;
  /** Candidates the model returned. */
  returned: number;
  /** The region each candidate lands in, by position in the box list; -1 for none. */
  hits: number[];
  /**
   * The headline. Present target: the first candidate lands in a matching
   * region, a primary one where the target has primaries. Absent target: no
   * candidate was returned.
   */
  correct: boolean;
  /**
   * How far the first candidate sits from the centre of the region it hit:
   * 0 at the centre, 1 on the edge. `null` unless `correct` on a present target.
   */
  centreOffset: number | null;
  /**
   * Pixels from the first candidate to the nearest region it was allowed to
   * hit. `null` unless a present target got a first candidate that missed.
   */
  missDistance: number | null;
  /** Distinct regions hit by any candidate. */
  found: number;
  /** Candidates that hit nothing, or a region an earlier candidate already hit. */
  spurious: number;
  /** Regions were hit in list order. `null` when fewer than two were hit. */
  ordered: boolean | null;
  /** One candidate per region, in list order, and nothing else. */
  exact: boolean;
}

export interface GradedCall {
  series: string;
  filename: string;
  rep: number;
  targetId: string;
  kind: Kind;
  /** True on the clean control, false on a defect image. */
  control: boolean;
  grade: CallGrade;
  candidates: Candidate[];
  reasoning: string;
}

export type CallOutcome = "ok" | "error" | "stale";

export interface CallSummary {
  series: string;
  model: string;
  provider: string;
  reasoningEffort: string;
  imageFidelity: string;
  coordinates: Convention;
  filename: string;
  rep: number;
  unit: string;
  outcome: CallOutcome;
  /** Produced under a different `locate()` prompt than the current one. */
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
  coordinates: ConventionSchema,
  /** This is the convention `locate()` uses for the provider when left on `auto`. */
  isDefault: z.boolean(),
  /** Present targets whose first candidate hit, averaged per (target, image). The sort key. */
  hitRate: RateSchema,
  hitRateLow: RateSchema,
  hitRateHigh: RateSchema,
  hitRateControl: RateSchema,
  hitRateDefect: RateSchema,
  /** Hit rate per description kind, with the (target, image) pairs behind it. */
  kinds: z.record(z.object({ hitRate: RateSchema, cells: z.number().int().nonnegative() })),
  /** Absent targets answered with at least one candidate, of absent calls. */
  falseClickRate: RateSchema,
  /** Present targets answered with no candidate, of present calls. */
  falseNotFoundRate: RateSchema,
  /** Targets with several regions: mean share of the regions some candidate hit. */
  completeness: RateSchema,
  /** Targets with several regions: calls returning exactly those regions, in order. */
  exactListRate: RateSchema,
  /** Calls that hit two or more regions: share that hit them in list order. */
  tieOrderRate: RateSchema,
  /** Hits that also carried a candidate hitting nothing or repeating a region. */
  spuriousRate: RateSchema,
  /** Mean distance of a hitting first candidate from its region's centre, 0 to 1. */
  meanCentreOffset: RateSchema,
  /** Median pixels by which a missing first candidate missed. */
  medianMissDistance: RateSchema,
  /** (target, image) pairs with two or more repeats that did not all agree. */
  flakiness: RateSchema,
  /** (target, image) pairs with at least one graded call, of those planned. */
  coverage: RateSchema,
  okCalls: z.number().int().nonnegative(),
  failedCalls: z.number().int().nonnegative(),
  outdatedCalls: z.number().int().nonnegative(),
  latencyMedianSeconds: RateSchema,
  latencyP95Seconds: RateSchema,
  meanCostPerCall: RateSchema,
  totalCost: RateSchema,
  meanReasoningTokens: RateSchema,
});
export type SeriesMetrics = z.infer<typeof SeriesMetricsSchema>;

/**
 * One (series, target, image) cell with its repeats, packed so the committed
 * file stays small. `p` is the candidates flattened to `x, y, x, y, …` in rank
 * order; `c` is 1 where the call was correct.
 */
export const PackedCellSchema = z.object({
  s: z.number().int().nonnegative(),
  t: z.number().int().nonnegative(),
  f: z.number().int().nonnegative(),
  reps: z.array(
    z.object({
      n: z.number().int().positive(),
      p: z.array(z.number().int()),
      c: z.union([z.literal(0), z.literal(1)]),
      /** The model's reasoning, for wrong calls only and capped in length. */
      why: z.string().optional(),
    }),
  ),
});
export type PackedCell = z.infer<typeof PackedCellSchema>;

export const ScoresSchema = z.object({
  schemaVersion: z.literal(1),
  generatedAt: z.string(),
  dataset: z.string(),
  libraryVersion: z.string(),
  bank: TargetBankSchema,
  /** Pixel size of each image a target runs on, for drawing regions and points to scale. */
  imageSizes: z.record(z.object({ width: z.number().int(), height: z.number().int() })),
  series: z.array(SeriesMetricsSchema),
  cells: z.array(PackedCellSchema),
  staleCalls: z.number().int().nonnegative(),
});
export type Scores = z.infer<typeof ScoresSchema>;
