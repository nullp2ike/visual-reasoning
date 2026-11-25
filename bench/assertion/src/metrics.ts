import { mean, median, percentile } from "../../shared/util.js";
import { defectImages, truthFor } from "./ground-truth.js";
import type {
  BankStatement,
  CallSummary,
  GradedAnswer,
  ReferenceRow,
  SeriesMetrics,
  StatementBank,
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

function share(answers: readonly GradedAnswer[], hit: (a: GradedAnswer) => boolean): number | null {
  return rate(answers.filter(hit).length, answers.length);
}

function meanOf(values: readonly (number | null)[]): number | null {
  return mean(values.filter((v): v is number => v !== null));
}

/** Group answers into (image, statement) cells: the unit a repeat re-measures. */
function cellsOf(answers: readonly GradedAnswer[]): Map<string, GradedAnswer[]> {
  const cells = new Map<string, GradedAnswer[]>();
  for (const answer of answers) {
    const key = `${answer.filename}\u0000${answer.statementId}`;
    const list = cells.get(key) ?? [];
    list.push(answer);
    cells.set(key, list);
  }
  return cells;
}

function cellAccuracy(cell: readonly GradedAnswer[]): number {
  return cell.filter((a) => a.correct).length / cell.length;
}

interface ImageStats {
  /** Mean correctness over the statements this image's defect flips; null on the control. */
  detection: number | null;
  /** Accuracy on the statements the defect leaves alone. */
  baseline: number | null;
}

/** The score a set of images gives: mean detection and mean baseline accuracy, averaged. */
function scoreOf(stats: readonly ImageStats[]): number | null {
  const detection = meanOf(stats.map((s) => s.detection));
  const baseline = meanOf(stats.map((s) => s.baseline));
  return detection === null || baseline === null ? null : (detection + baseline) / 2;
}

function imageStats(bank: StatementBank, answers: readonly GradedAnswer[]): ImageStats[] {
  return bank.images.map((filename) => {
    const here = answers.filter((a) => a.filename === filename);
    const flipCells = [...cellsOf(here.filter((a) => a.role === "primary")).values()];
    return {
      detection: mean(flipCells.map(cellAccuracy)),
      baseline: share(
        here.filter((a) => a.role === null),
        (a) => a.correct,
      ),
    };
  });
}

interface Interval {
  value: number | null;
  low: number | null;
  high: number | null;
}

/**
 * Percentile bootstrap that resamples images. The image is the independent
 * unit: repeats of one call mostly agree and a defect's statements share one
 * cause, so resampling answers would claim far more evidence than there is.
 */
function bootstrap(stats: readonly ImageStats[]): { detection: Interval; score: Interval } {
  const detection = meanOf(stats.map((s) => s.detection));
  const score = scoreOf(stats);
  const empty = { low: null, high: null };
  if (score === null || stats.length < 2) {
    return { detection: { value: detection, ...empty }, score: { value: score, ...empty } };
  }

  const random = mulberry32(BOOTSTRAP_SEED);
  const detections: number[] = [];
  const scores: number[] = [];
  for (let i = 0; i < BOOTSTRAP_SAMPLES; i++) {
    const sample: ImageStats[] = [];
    for (let j = 0; j < stats.length; j++) {
      const pick = stats[Math.floor(random() * stats.length)];
      if (pick) sample.push(pick);
    }
    const d = meanOf(sample.map((s) => s.detection));
    const sampleScore = scoreOf(sample);
    if (d === null || sampleScore === null) continue;
    detections.push(d);
    scores.push(sampleScore);
  }
  return {
    detection: {
      value: detection,
      low: percentile(detections, 2.5),
      high: percentile(detections, 97.5),
    },
    score: { value: score, low: percentile(scores, 2.5), high: percentile(scores, 97.5) },
  };
}

interface CoreRates {
  imageStats: { d: number | null; b: number | null }[];
  score: number | null;
  scoreLow: number | null;
  scoreHigh: number | null;
  defectDetection: number | null;
  defectDetectionLow: number | null;
  defectDetectionHigh: number | null;
  baselineAccuracy: number | null;
  falsePassRateDefects: number | null;
  falsePassRate: number | null;
  falseFailRate: number | null;
}

/**
 * The headline rates, over graded answers of the batched track.
 *
 * Defect detection is averaged per defect image and looks only at statements
 * that image's defect flips. An accuracy over every statement would be
 * dominated by the ones no defect touches: answering each image as if it were
 * the clean control scores about 90% that way while detecting nothing.
 */
function coreRates(bank: StatementBank, answers: readonly GradedAnswer[]): CoreRates {
  const stats = imageStats(bank, answers);
  const { detection, score } = bootstrap(stats);
  const expectedFalse = answers.filter((a) => !a.expected);
  return {
    imageStats: stats.map((s) => ({ d: s.detection, b: s.baseline })),
    score: score.value,
    scoreLow: score.low,
    scoreHigh: score.high,
    defectDetection: detection.value,
    defectDetectionLow: detection.low,
    defectDetectionHigh: detection.high,
    baselineAccuracy: meanOf(stats.map((s) => s.baseline)),
    falsePassRateDefects: share(
      expectedFalse.filter((a) => a.role === "primary"),
      (a) => a.answer,
    ),
    falsePassRate: share(expectedFalse, (a) => a.answer),
    falseFailRate: share(
      answers.filter((a) => a.expected),
      (a) => !a.answer,
    ),
  };
}

function cost(call: CallSummary): number | undefined {
  return call.usage?.reportedCost ?? call.usage?.estimatedCost;
}

function defined(values: readonly (number | undefined)[]): number[] {
  return values.filter((v): v is number => v !== undefined);
}

/** Graded (image, statement) pairs the batched and verdict tracks are meant to answer. */
function plannedPairs(bank: StatementBank): Set<string> {
  const pairs = new Set<string>();
  for (const filename of bank.images) {
    for (const s of bank.statements) {
      if (truthFor(s, filename).graded) pairs.add(`${filename}\u0000${s.id}`);
    }
  }
  return pairs;
}

/** Accuracy over cells present in both tracks, so the two sides answer the same questions. */
function matched(
  single: Map<string, GradedAnswer[]>,
  batched: Map<string, GradedAnswer[]>,
  keep: (a: GradedAnswer) => boolean,
): { single: number | null; batched: number | null } {
  const singleRates: number[] = [];
  const batchedRates: number[] = [];
  for (const [key, cell] of single) {
    const other = batched.get(key);
    const first = cell[0];
    if (!other || !first || !keep(first)) continue;
    singleRates.push(cellAccuracy(cell));
    batchedRates.push(cellAccuracy(other));
  }
  return { single: mean(singleRates), batched: mean(batchedRates) };
}

export interface SeriesIdentity {
  series: string;
  model: string;
  provider: string;
  reasoningEffort: string;
  imageFidelity: string;
}

/** Every metric for one series. `tier` is left null; `rankSeries` assigns it. */
export function computeSeriesMetrics(
  identity: SeriesIdentity,
  bank: StatementBank,
  allAnswers: readonly GradedAnswer[],
  allCalls: readonly CallSummary[],
): SeriesMetrics {
  const mine = allAnswers.filter((a) => a.series === identity.series && a.graded);
  const batched = mine.filter((a) => a.track === "batched");
  const verdict = mine.filter((a) => a.track === "verdict");
  const single = mine.filter((a) => a.track === "single");
  const byId = new Map<string, BankStatement>(bank.statements.map((s) => [s.id, s]));

  const batchedCells = cellsOf(batched);
  const flipCells = [...batchedCells.values()].filter((cell) => cell[0]?.role === "primary");
  const repeated = flipCells.filter((cell) => cell.length >= 2);
  const flaky = repeated.filter((cell) => {
    const accuracy = cellAccuracy(cell);
    return accuracy > 0 && accuracy < 1;
  });

  const categories: Record<string, { caught: number; total: number }> = {};
  for (const cell of flipCells) {
    const category = byId.get(cell[0]?.statementId ?? "")?.category;
    if (!category) continue;
    const entry = (categories[category] ??= { caught: 0, total: 0 });
    entry.total++;
    if (cellAccuracy(cell) > 0.5) entry.caught++;
  }

  const defects = new Set(defectImages(bank));
  const verdictOnDefects = verdict.filter((a) => defects.has(a.filename));
  const verdictOnControl = verdict.filter((a) => a.filename === bank.control);

  const withConfidence = batched.filter((a) => a.confidence !== undefined);
  const high = withConfidence.filter((a) => a.confidence === "high");
  const wrong = withConfidence.filter((a) => !a.correct);

  const singleCells = cellsOf(single);
  const onFlips = matched(singleCells, batchedCells, (a) => a.role === "primary");
  const onBaseline = matched(singleCells, batchedCells, (a) => a.role === null);

  const planned = plannedPairs(bank);
  const answered = new Set([...batchedCells.keys(), ...cellsOf(verdict).keys()]);
  const covered = [...planned].filter((pair) => answered.has(pair)).length;

  const calls = allCalls.filter((c) => c.series === identity.series && c.outcome !== "stale");
  const ok = calls.filter((c) => c.outcome === "ok");
  const batchedOk = ok.filter((c) => c.track === "batched");
  const durations = defined(batchedOk.map((c) => c.usage?.durationSeconds));
  const costs = defined(calls.map(cost));

  return {
    ...identity,
    ...coreRates(bank, batched),
    tier: null,
    flipFlakiness: rate(flaky.length, repeated.length),
    nearMissAccuracy: share(
      batched.filter((a) => byId.get(a.statementId)?.category === "near-miss"),
      (a) => a.correct,
    ),
    verdictDetection: meanOf(
      [...defects].map((filename) =>
        share(
          verdictOnDefects.filter((a) => a.filename === filename),
          (a) => a.correct,
        ),
      ),
    ),
    verdictControlPasses: verdictOnControl.filter((a) => a.correct).length,
    verdictControlReps: verdictOnControl.length,
    accuracyHighConfidence: share(high, (a) => a.correct),
    accuracyOtherConfidence: share(
      withConfidence.filter((a) => a.confidence !== "high"),
      (a) => a.correct,
    ),
    highConfidenceShare: rate(high.length, withConfidence.length),
    wrongAnswersHighConfidenceShare: share(wrong, (a) => a.confidence === "high"),
    singleDefectDetection: onFlips.single,
    batchedDefectDetectionMatched: onFlips.batched,
    singleBaselineAccuracy: onBaseline.single,
    batchedBaselineAccuracyMatched: onBaseline.batched,
    categories,
    coverage: rate(covered, planned.size),
    okCalls: ok.length,
    failedCalls: calls.filter((c) => c.outcome === "error").length,
    invalidCalls: calls.filter((c) => c.outcome === "invalid").length,
    outdatedCalls: calls.filter((c) => c.outdated).length,
    latencyMedianSeconds: median(durations),
    latencyP95Seconds: percentile(durations, 95),
    meanCostPerCall: mean(defined(ok.map(cost))),
    totalCost: costs.length === 0 ? null : costs.reduce((sum, v) => sum + v, 0),
    meanReasoningTokens: mean(defined(batchedOk.map((c) => c.usage?.reasoningTokens))),
  };
}

function descending(a: number | null, b: number | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

/** A series missing any planned cell is shown but not ranked. */
export function isComplete(metrics: SeriesMetrics): boolean {
  return metrics.coverage === 1;
}

/**
 * Whether two series can be told apart. Paired: both are scored on the same
 * resampled images, and they are distinguishable only if the leader stays ahead
 * in all but 2.5% of resamples.
 *
 * Comparing each series' own interval instead breaks down at the ceiling: a
 * perfect score has a zero-width interval, so a series one missed repeat behind
 * it would look separable when a single image accounts for the whole gap.
 */
function distinguishable(leader: SeriesMetrics, other: SeriesMetrics): boolean {
  const count = leader.imageStats.length;
  if (count < 2 || other.imageStats.length !== count) return true;
  const toStats = (m: SeriesMetrics): ImageStats[] =>
    m.imageStats.map((s) => ({ detection: s.d, baseline: s.b }));
  const ahead = toStats(leader);
  const behind = toStats(other);

  const random = mulberry32(BOOTSTRAP_SEED);
  const gaps: number[] = [];
  for (let i = 0; i < BOOTSTRAP_SAMPLES; i++) {
    const picks = Array.from({ length: count }, () => Math.floor(random() * count));
    const a = scoreOf(picks.flatMap((index) => ahead[index] ?? []));
    const b = scoreOf(picks.flatMap((index) => behind[index] ?? []));
    if (a !== null && b !== null) gaps.push(a - b);
  }
  const low = percentile(gaps, 2.5);
  return low !== null && low > 1e-9;
}

/**
 * Sort the leaderboard and group it into tiers. A tier is its best series plus
 * every series below it that cannot be told apart from that one. With one
 * defect per image, a handful of images cannot separate close models, and the
 * tiers say so.
 */
export function rankSeries(metrics: readonly SeriesMetrics[]): SeriesMetrics[] {
  const sorted = [...metrics].sort(
    (a, b) =>
      descending(a.score, b.score) ||
      descending(a.defectDetection, b.defectDetection) ||
      a.series.localeCompare(b.series),
  );
  let tier = 0;
  let leader: SeriesMetrics | undefined;
  return sorted.map((m) => {
    if (!isComplete(m) || m.score === null) return { ...m, tier: null };
    if (!leader || distinguishable(leader, m)) {
      tier++;
      leader = m;
    }
    return { ...m, tier };
  });
}

interface ReferencePolicy {
  label: string;
  description: string;
  answer: (statement: BankStatement) => boolean;
}

const REFERENCE_POLICIES: readonly ReferencePolicy[] = [
  {
    label: "ignores the defect",
    description: "Answers every image as if it were the clean control.",
    answer: (statement) => statement.default,
  },
  {
    label: "passes everything",
    description: "Answers pass to every statement.",
    answer: () => true,
  },
  {
    label: "fails everything",
    description: "Answers fail to every statement.",
    answer: () => false,
  },
];

/**
 * What three models that never look at the image would score on this bank.
 * Shown beside the leaderboard so a real model's numbers have a floor to be
 * read against.
 */
export function referenceRows(bank: StatementBank): ReferenceRow[] {
  return REFERENCE_POLICIES.map((policy) => {
    const answers: GradedAnswer[] = [];
    for (const filename of bank.images) {
      for (const statement of bank.statements) {
        if (statement.batch === null) continue;
        const truth = truthFor(statement, filename);
        if (!truth.graded) continue;
        const answer = policy.answer(statement);
        answers.push({
          series: policy.label,
          filename,
          track: "batched",
          rep: 1,
          statementId: statement.id,
          answer,
          expected: truth.expected,
          graded: true,
          role: truth.role,
          correct: answer === truth.expected,
          reasoning: "",
        });
      }
    }
    const rates = coreRates(bank, answers);
    return {
      label: policy.label,
      description: policy.description,
      score: rates.score,
      defectDetection: rates.defectDetection,
      baselineAccuracy: rates.baselineAccuracy,
      falsePassRateDefects: rates.falsePassRateDefects,
      falsePassRate: rates.falsePassRate,
      falseFailRate: rates.falseFailRate,
    };
  });
}
