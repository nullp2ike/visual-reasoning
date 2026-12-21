import { PROVIDER_LOCATE_COORDINATES } from "../../../src/constants.js";
import { mean, median, percentile } from "../../shared/util.js";
import { plannedCells } from "./ground-truth.js";
import {
  KINDS,
  type CallSummary,
  type GradedCall,
  type SeriesMetrics,
  type TargetBank,
} from "./types.js";

/** Resamples behind each confidence interval. */
const BOOTSTRAP_SAMPLES = 2000;
/** Fixed, so a report regenerated from the same records is byte-identical. */
const BOOTSTRAP_SEED = 0x5eed1e55;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rate(hits: number, total: number): number | null {
  return total === 0 ? null : hits / total;
}

function share(calls: readonly GradedCall[], hit: (c: GradedCall) => boolean): number | null {
  return rate(calls.filter(hit).length, calls.length);
}

function defined(values: readonly (number | null | undefined)[]): number[] {
  return values.filter((v): v is number => v !== null && v !== undefined);
}

/** The unit a repeat re-measures: one target on one image. */
export function cellKey(filename: string, targetId: string): string {
  return `${filename}\u0000${targetId}`;
}

function cellsOf(calls: readonly GradedCall[]): GradedCall[][] {
  const cells = new Map<string, GradedCall[]>();
  for (const call of calls) {
    const key = cellKey(call.filename, call.targetId);
    const list = cells.get(key) ?? [];
    list.push(call);
    cells.set(key, list);
  }
  return [...cells.values()];
}

/** Share of a cell's repeats that were correct. */
function cellAccuracy(cell: readonly GradedCall[]): number {
  return cell.filter((c) => c.grade.correct).length / cell.length;
}

/**
 * Mean of per-cell accuracy, so a cell with more repeats on disk does not
 * outweigh the others.
 */
function meanCellAccuracy(calls: readonly GradedCall[]): number | null {
  return mean(cellsOf(calls).map(cellAccuracy));
}

/** 95% interval for a mean of per-cell accuracies, resampling the cells. */
function bootstrapInterval(values: readonly number[]): { low: number | null; high: number | null } {
  if (values.length < 2) return { low: null, high: null };
  const random = mulberry32(BOOTSTRAP_SEED);
  const means: number[] = [];
  for (let i = 0; i < BOOTSTRAP_SAMPLES; i++) {
    let sum = 0;
    for (let j = 0; j < values.length; j++) {
      sum += values[Math.floor(random() * values.length)] ?? 0;
    }
    means.push(sum / values.length);
  }
  return { low: percentile(means, 2.5), high: percentile(means, 97.5) };
}

function cost(call: CallSummary): number | undefined {
  return call.usage?.reportedCost ?? call.usage?.estimatedCost;
}

function isDefaultConvention(provider: string, coordinates: string): boolean {
  const defaults: Readonly<Record<string, string>> = PROVIDER_LOCATE_COORDINATES;
  return defaults[provider] === coordinates;
}

/**
 * Metrics for one series. `graded` and `calls` must already be restricted to
 * it; `calls` must be non-empty, since the series' identity is read from it.
 */
export function computeSeriesMetrics(
  bank: TargetBank,
  graded: readonly GradedCall[],
  calls: readonly CallSummary[],
): SeriesMetrics {
  const head = calls[0];
  if (!head) throw new Error("computeSeriesMetrics needs at least one call");

  const present = graded.filter((c) => c.grade.expected > 0);
  const absent = graded.filter((c) => c.grade.expected === 0);
  const several = graded.filter((c) => c.grade.expected > 1);
  const presentAccuracies = cellsOf(present).map(cellAccuracy);
  const repeated = cellsOf(graded).filter((cell) => cell.length > 1);

  const kinds: SeriesMetrics["kinds"] = {};
  for (const kind of KINDS) {
    const ofKind = present.filter((c) => c.kind === kind);
    kinds[kind] = { hitRate: meanCellAccuracy(ofKind), cells: cellsOf(ofKind).length };
  }

  const ok = calls.filter((c) => c.outcome === "ok");
  const costs = defined(ok.map(cost));
  const durations = defined(ok.map((c) => c.usage?.durationSeconds));
  const planned = plannedCells(bank).length;

  return {
    series: head.series,
    model: head.model,
    provider: head.provider,
    reasoningEffort: head.reasoningEffort,
    imageFidelity: head.imageFidelity,
    coordinates: head.coordinates,
    isDefault: isDefaultConvention(head.provider, head.coordinates),
    hitRate: mean(presentAccuracies),
    hitRateLow: bootstrapInterval(presentAccuracies).low,
    hitRateHigh: bootstrapInterval(presentAccuracies).high,
    hitRateControl: meanCellAccuracy(present.filter((c) => c.control)),
    hitRateDefect: meanCellAccuracy(present.filter((c) => !c.control)),
    kinds,
    falseClickRate: share(absent, (c) => c.grade.returned > 0),
    falseNotFoundRate: share(present, (c) => c.grade.returned === 0),
    completeness: mean(several.map((c) => c.grade.found / c.grade.expected)),
    exactListRate: share(several, (c) => c.grade.exact),
    tieOrderRate: share(
      graded.filter((c) => c.grade.ordered !== null),
      (c) => c.grade.ordered === true,
    ),
    // Among hits only: a plain miss is already in the hit rate, and counting
    // its one stray point here too would make this column a second copy of it.
    spuriousRate: share(
      present.filter((c) => c.grade.correct),
      (c) => c.grade.spurious > 0,
    ),
    meanCentreOffset: mean(defined(present.map((c) => c.grade.centreOffset))),
    medianMissDistance: median(defined(present.map((c) => c.grade.missDistance))),
    flakiness: rate(
      repeated.filter((cell) => new Set(cell.map((c) => c.grade.correct)).size > 1).length,
      repeated.length,
    ),
    coverage: rate(cellsOf(graded).length, planned),
    okCalls: ok.length,
    failedCalls: calls.filter((c) => c.outcome === "error").length,
    outdatedCalls: ok.filter((c) => c.outdated).length,
    latencyMedianSeconds: median(durations),
    latencyP95Seconds: percentile(durations, 95),
    meanCostPerCall: mean(costs),
    totalCost: costs.length === 0 ? null : costs.reduce((sum, v) => sum + v, 0),
    meanReasoningTokens: mean(defined(ok.map((c) => c.usage?.reasoningTokens))),
  };
}

function descending(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

/** Best hit rate first; among equals, fewer false clicks, then the name. */
export function rankSeries(metrics: readonly SeriesMetrics[]): SeriesMetrics[] {
  return [...metrics].sort(
    (a, b) =>
      descending(a.hitRate, b.hitRate) ||
      -descending(a.falseClickRate, b.falseClickRate) ||
      a.series.localeCompare(b.series),
  );
}

/** A series has answers for every (target, image) the bank plans. */
export function isComplete(metrics: SeriesMetrics): boolean {
  return metrics.coverage !== null && metrics.coverage >= 1;
}

/** The series `locate()` users get: each provider's default convention. */
export function leaderboardSeries(scores: { series: readonly SeriesMetrics[] }): SeriesMetrics[] {
  return scores.series.filter((m) => m.isDefault);
}

/** Rank complete series 1, 2, 3…; a partial series is shown but not ranked. */
export function ranks(series: readonly SeriesMetrics[]): string[] {
  let next = 0;
  return series.map((m) => (isComplete(m) ? String(++next) : "partial"));
}
