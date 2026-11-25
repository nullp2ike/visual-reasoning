import { describe, expect, it } from "vitest";
import { gradeRecords } from "../../../bench/assertion/src/grade.js";
import { truthFor } from "../../../bench/assertion/src/ground-truth.js";
import {
  computeSeriesMetrics,
  isComplete,
  rankSeries,
  referenceRows,
} from "../../../bench/assertion/src/metrics.js";
import {
  SeriesMetricsSchema,
  type SeriesMetrics,
  type StatementBank,
} from "../../../bench/assertion/src/types.js";
import {
  LIBRARY,
  alwaysFail,
  alwaysPass,
  ignoresDefect,
  loaded,
  makeBank,
  oracle,
  synthRecords,
  type Policy,
  type SynthOptions,
} from "./fixtures.js";

const IDENTITY = {
  series: "model-x",
  model: "model-x",
  provider: "openai",
  reasoningEffort: "medium",
  imageFidelity: "auto",
};

function metricsFor(
  policy: Policy,
  options: SynthOptions = {},
  bank: StatementBank = makeBank(),
): SeriesMetrics {
  const { answers, calls } = gradeRecords(
    synthRecords(bank, policy, options),
    loaded(bank),
    LIBRARY,
  );
  return computeSeriesMetrics(IDENTITY, bank, answers, calls);
}

describe("computeSeriesMetrics: headline rates", () => {
  it("gives an oracle a perfect score", () => {
    const m = metricsFor(oracle);
    expect(m).toMatchObject({
      score: 1,
      defectDetection: 1,
      baselineAccuracy: 1,
      falsePassRateDefects: 0,
      falsePassRate: 0,
      falseFailRate: 0,
      coverage: 1,
    });
    expect(SeriesMetricsSchema.safeParse(m).success).toBe(true);
  });

  it("scores a model that ignores the defect at 0% detection despite perfect baseline", () => {
    const m = metricsFor(ignoresDefect);
    expect(m.defectDetection).toBe(0);
    expect(m.baselineAccuracy).toBe(1);
    expect(m.score).toBe(0.5);
    // Both defects whose statement turns false were waved through.
    expect(m.falsePassRateDefects).toBe(1);
  });

  it("averages detection per defect image over the statements that image flips", () => {
    // bug_a flips logo (to false) and spinner (to true); bug_b flips button (to false).
    const m = metricsFor(alwaysPass);
    expect(m.defectDetection).toBeCloseTo((0.5 + 0) / 2, 10);
    expect(m.baselineAccuracy).toBeCloseTo((4 / 7 + 3 / 5 + 3 / 6) / 3, 10);
    expect(m.score).toBeCloseTo((0.25 + (4 / 7 + 3 / 5 + 3 / 6) / 3) / 2, 10);
    expect(m.falsePassRate).toBe(1);
    expect(m.falseFailRate).toBe(0);
  });

  it("does not reward failing everything", () => {
    const m = metricsFor(alwaysFail);
    expect(m.defectDetection).toBeCloseTo((0.5 + 1) / 2, 10);
    expect(m.baselineAccuracy).toBeCloseTo((3 / 7 + 2 / 5 + 3 / 6) / 3, 10);
    expect(m.falsePassRate).toBe(0);
    expect(m.falseFailRate).toBe(1);
    expect(m.score).toBeLessThan(0.65);
  });

  it("excludes collateral flips from both detection and baseline", () => {
    const bank = makeBank();
    bank.statements.find((s) => s.id === "title")!.flips = [
      { file: "bug_a.png", role: "collateral" },
    ];
    // Wrong only on the collateral cell: neither headline rate should move.
    const wrongOnCollateral: Policy = (statement, filename) =>
      statement.id === "title" && filename === "bug_a.png"
        ? true
        : truthFor(statement, filename).expected;
    const m = metricsFor(wrongOnCollateral, {}, bank);
    expect(m.defectDetection).toBe(1);
    expect(m.baselineAccuracy).toBe(1);
    expect(m.falsePassRate).toBeGreaterThan(0);
  });

  it("ignores skipped cells entirely", () => {
    const bank = makeBank();
    bank.statements.find((s) => s.id === "title")!.skip = [
      { file: "bug_a.png", reason: "ambiguous there" },
    ];
    const wrongOnSkipped: Policy = (statement, filename) =>
      statement.id === "title" && filename === "bug_a.png"
        ? false
        : truthFor(statement, filename).expected;
    expect(metricsFor(wrongOnSkipped, {}, bank)).toMatchObject({ score: 1, falseFailRate: 0 });
  });

  it("brackets the score with a confidence interval that is stable across runs", () => {
    const partlyRight: Policy = (statement, filename) =>
      filename === "bug_b.png" ? statement.default : truthFor(statement, filename).expected;
    const first = metricsFor(partlyRight);
    expect(first.defectDetection).toBe(0.5);
    expect(first.defectDetectionLow).toBeLessThanOrEqual(0.5);
    expect(first.defectDetectionHigh).toBeGreaterThanOrEqual(0.5);
    expect(first.scoreLow).toBeLessThan(first.scoreHigh!);
    expect(metricsFor(partlyRight)).toEqual(first);
  });
});

describe("computeSeriesMetrics: secondary rates", () => {
  it("counts a flip cell as flaky when its reps disagree", () => {
    const flaky: Policy = (statement, filename, rep) =>
      statement.id === "logo" && filename === "bug_a.png" && rep === 2
        ? true
        : truthFor(statement, filename).expected;
    // Three flip cells (logo and spinner on bug_a, button on bug_b); one disagrees with itself.
    expect(metricsFor(flaky).flipFlakiness).toBeCloseTo(1 / 3, 10);
    expect(metricsFor(oracle).flipFlakiness).toBe(0);
  });

  it("scores near-miss statements separately", () => {
    expect(metricsFor(oracle).nearMissAccuracy).toBe(1);
    expect(metricsFor(alwaysPass).nearMissAccuracy).toBe(0);
  });

  it("reports the page verdict on defect images as a rate and on the control as a count", () => {
    expect(metricsFor(oracle)).toMatchObject({
      verdictDetection: 1,
      verdictControlPasses: 2,
      verdictControlReps: 2,
    });
    expect(metricsFor(alwaysPass)).toMatchObject({ verdictDetection: 0, verdictControlPasses: 2 });
    expect(metricsFor(alwaysFail)).toMatchObject({ verdictDetection: 1, verdictControlPasses: 0 });
  });

  it("splits accuracy by confidence and finds confidently wrong answers", () => {
    const sureWhenBaseline = (statement: Parameters<Policy>[0], filename: string) =>
      truthFor(statement, filename).role === null ? ("high" as const) : ("low" as const);
    const hedged = metricsFor(ignoresDefect, { confidence: sureWhenBaseline });
    expect(hedged.accuracyHighConfidence).toBe(1);
    expect(hedged.accuracyOtherConfidence).toBe(0);
    expect(hedged.wrongAnswersHighConfidenceShare).toBe(0);

    const overconfident = metricsFor(ignoresDefect, { confidence: () => "high" });
    expect(overconfident.wrongAnswersHighConfidenceShare).toBe(1);
    expect(overconfident.highConfidenceShare).toBe(1);
    expect(overconfident.accuracyOtherConfidence).toBeNull();
  });

  it("compares batched and single answers on the same cells", () => {
    const betterAlone: Policy = (statement, filename, _rep, track) =>
      track === "single" ? truthFor(statement, filename).expected : statement.default;
    const m = metricsFor(betterAlone);
    expect(m.singleDefectDetection).toBe(1);
    expect(m.batchedDefectDetectionMatched).toBe(0);
    expect(m.singleBaselineAccuracy).toBe(1);
    expect(m.batchedBaselineAccuracyMatched).toBe(1);
  });

  it("leaves the batching comparison empty when the single track did not run", () => {
    const m = metricsFor(oracle, { tracks: ["batched", "verdict"] });
    expect(m.singleDefectDetection).toBeNull();
    expect(m.batchedDefectDetectionMatched).toBeNull();
  });

  it("counts defects caught per category, by majority of reps", () => {
    expect(metricsFor(oracle).categories).toEqual({
      "element-displayed": { caught: 2, total: 2 },
      "no-errors": { caught: 1, total: 1 },
    });
    // Ignoring the defect misses all three; spinner flips to true and is missed too.
    expect(metricsFor(ignoresDefect).categories).toEqual({
      "element-displayed": { caught: 0, total: 2 },
      "no-errors": { caught: 0, total: 1 },
    });
  });
});

describe("computeSeriesMetrics: coverage and usage", () => {
  it("is incomplete until both the batched and verdict tracks have run", () => {
    const m = metricsFor(oracle, { tracks: ["batched"] });
    expect(m.coverage).toBeLessThan(1);
    expect(isComplete(m)).toBe(false);
    expect(m.verdictDetection).toBeNull();
    expect(isComplete(metricsFor(oracle, { tracks: ["batched", "verdict"] }))).toBe(true);
  });

  it("summarises calls, latency and cost", () => {
    const m = metricsFor(oracle, { durationSeconds: 3, estimatedCost: 0.02 });
    // 12 batched + 6 verdict + 9 single calls.
    expect(m).toMatchObject({
      okCalls: 27,
      failedCalls: 0,
      invalidCalls: 0,
      outdatedCalls: 0,
      latencyMedianSeconds: 3,
      latencyP95Seconds: 3,
    });
    expect(m.meanCostPerCall).toBeCloseTo(0.02, 10);
    expect(m.totalCost).toBeCloseTo(27 * 0.02, 10);
  });

  it("keeps failed and invalid calls out of the rates but counts them", () => {
    const bank = makeBank();
    const records = synthRecords(bank, oracle);
    const failed = records[0]!.calls[0]!;
    failed.status = "error";
    failed.answers = undefined;
    records[1]!.calls[0]!.answers!.pop();
    const { answers, calls } = gradeRecords(records, loaded(bank), LIBRARY);
    const m = computeSeriesMetrics(IDENTITY, bank, answers, calls);
    expect(m).toMatchObject({ failedCalls: 1, invalidCalls: 1, okCalls: 25, score: 1 });
  });

  it("counts calls made under an older check() prompt as outdated", () => {
    const bank = makeBank();
    const { answers, calls } = gradeRecords(synthRecords(bank, oracle), loaded(bank), {
      libraryVersion: "2.0.0",
      libraryPromptHash: "prompt-v2",
    });
    expect(computeSeriesMetrics(IDENTITY, bank, answers, calls).outdatedCalls).toBe(27);
  });
});

describe("rankSeries", () => {
  const base = metricsFor(oracle);
  /**
   * A complete series over 18 images: a control and 17 defect images, each
   * with the given detection. Baseline accuracy is perfect unless given.
   */
  const series = (
    name: string,
    detections: readonly number[],
    options: { baseline?: number; coverage?: number } = {},
  ): SeriesMetrics => {
    const baseline = options.baseline ?? 1;
    const imageStats = [{ d: null, b: baseline }, ...detections.map((d) => ({ d, b: baseline }))];
    const detection = detections.reduce((sum, d) => sum + d, 0) / detections.length;
    return {
      ...base,
      series: name,
      imageStats,
      defectDetection: detection,
      baselineAccuracy: baseline,
      score: (detection + baseline) / 2,
      coverage: options.coverage ?? 1,
    };
  };
  /** 17 defect images: `missed` of them never detected, the rest always. */
  const detects = (missed: number): number[] =>
    Array.from({ length: 17 }, (_, index) => (index < missed ? 0 : 1));

  it("sorts by score", () => {
    const ranked = rankSeries([
      series("weak", detects(9)),
      series("best", detects(0)),
      series("good", detects(2)),
    ]);
    expect(ranked.map((m) => m.series)).toEqual(["best", "good", "weak"]);
  });

  it("keeps a series one missed defect behind a perfect leader in the leader's tier", () => {
    // A perfect score has a zero-width interval of its own. One image accounts
    // for the whole gap, and one image out of 17 separates nothing.
    const ranked = rankSeries([series("perfect", detects(0)), series("one-miss", detects(1))]);
    expect(ranked.map((m) => m.tier)).toEqual([1, 1]);
  });

  it("separates a series that is behind on many images", () => {
    const ranked = rankSeries([series("perfect", detects(0)), series("half", detects(8))]);
    expect(ranked.map((m) => m.tier)).toEqual([1, 2]);
  });

  it("separates a small deficit that shows on every image", () => {
    // Slightly worse baseline accuracy everywhere: no resample makes it go away.
    const ranked = rankSeries([
      series("perfect", detects(0)),
      series("always-a-bit-off", detects(0), { baseline: 0.97 }),
    ]);
    expect(ranked.map((m) => m.tier)).toEqual([1, 2]);
  });

  it("compares each series with its own tier's leader", () => {
    const ranked = rankSeries([
      series("a", detects(0)),
      series("b", detects(8)),
      series("c", detects(9)),
      series("d", detects(17)),
    ]);
    // c is one image behind b, so it joins b's tier; d is far behind both.
    expect(ranked.map((m) => [m.series, m.tier])).toEqual([
      ["a", 1],
      ["b", 2],
      ["c", 2],
      ["d", 3],
    ]);
  });

  it("leaves partial and unscored series unranked, without consuming a tier", () => {
    const ranked = rankSeries([
      series("partial", detects(0), { coverage: 0.8 }),
      series("complete", detects(3)),
      { ...series("empty", detects(0)), score: null, defectDetection: null },
    ]);
    expect(ranked.map((m) => [m.series, m.tier])).toEqual([
      ["partial", null],
      ["complete", 1],
      ["empty", null],
    ]);
  });

  it("breaks score ties by name, and is deterministic", () => {
    const input = [series("zeta", detects(2)), series("alpha", detects(2))];
    const ranked = rankSeries(input);
    expect(ranked.map((m) => m.series)).toEqual(["alpha", "zeta"]);
    expect(ranked.map((m) => m.tier)).toEqual([1, 1]);
    expect(rankSeries(input)).toEqual(ranked);
  });
});

describe("referenceRows", () => {
  const rows = referenceRows(makeBank());
  const row = (label: string) => rows.find((r) => r.label === label)!;

  it("shows that ignoring the defect scores 50% with perfect baseline accuracy", () => {
    expect(row("ignores the defect")).toMatchObject({
      defectDetection: 0,
      baselineAccuracy: 1,
      score: 0.5,
      falsePassRateDefects: 1,
    });
    expect(row("ignores the defect").falseFailRate).toBeCloseTo(1 / 11, 10);
  });

  it("matches a real always-pass and always-fail run", () => {
    for (const [label, policy] of [
      ["passes everything", alwaysPass],
      ["fails everything", alwaysFail],
    ] as const) {
      const real = metricsFor(policy);
      expect(row(label).score).toBeCloseTo(real.score!, 10);
      expect(row(label).defectDetection).toBeCloseTo(real.defectDetection!, 10);
      expect(row(label).baselineAccuracy).toBeCloseTo(real.baselineAccuracy!, 10);
    }
  });

  it("keeps every policy that never reads the image well below a perfect score", () => {
    for (const reference of rows) expect(reference.score).toBeLessThan(0.65);
  });
});
