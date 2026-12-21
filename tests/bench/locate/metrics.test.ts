import { describe, expect, it } from "vitest";
import { computeSeriesMetrics, isComplete, rankSeries } from "../../../bench/locate/src/metrics.js";
import type { SeriesMetrics } from "../../../bench/locate/src/types.js";
import { box, callSummary, gradedCall, makeBank } from "./fixtures.js";

const bank = makeBank(); // 4 planned cells: logo, links, cart on the control; logo on bug_a.png
const A = box(0, 0, 100, 100);
const B = box(0, 200, 100, 100);
const HIT: readonly [number, number] = [50, 50];
const HIT_B: readonly [number, number] = [50, 250];
const MISS: readonly [number, number] = [500, 500];

describe("computeSeriesMetrics", () => {
  it("reads the series identity from its calls", () => {
    const m = computeSeriesMetrics(bank, [], [callSummary({ coordinates: "pixels" })]);
    expect(m).toMatchObject({
      series: "model-a · pixels",
      model: "model-a",
      provider: "anthropic",
      coordinates: "pixels",
      isDefault: false,
    });
    expect(computeSeriesMetrics(bank, [], [callSummary()]).isDefault).toBe(true);
  });

  it("averages the hit rate per (target, image), not per call", () => {
    const graded = [
      // logo on the control: 1 of 4 reps correct
      gradedCall({ targetId: "logo", rep: 1, points: [HIT], boxes: [A] }),
      gradedCall({ targetId: "logo", rep: 2, points: [MISS], boxes: [A] }),
      gradedCall({ targetId: "logo", rep: 3, points: [MISS], boxes: [A] }),
      gradedCall({ targetId: "logo", rep: 4, points: [MISS], boxes: [A] }),
      // logo on a defect image: its one rep correct
      gradedCall({ targetId: "logo", filename: "bug_a.png", points: [HIT], boxes: [A] }),
    ];
    const m = computeSeriesMetrics(bank, graded, [callSummary()]);
    expect(m.hitRate).toBeCloseTo((0.25 + 1) / 2);
    expect(m.hitRateControl).toBeCloseTo(0.25);
    expect(m.hitRateDefect).toBe(1);
    expect(m.hitRateLow).not.toBeNull();
    expect(m.hitRateLow!).toBeLessThanOrEqual(m.hitRate!);
    expect(m.hitRateHigh!).toBeGreaterThanOrEqual(m.hitRate!);
  });

  it("breaks the hit rate down by kind, counting present cells only", () => {
    const graded = [
      gradedCall({ targetId: "logo", kind: "text", points: [HIT], boxes: [A] }),
      gradedCall({ targetId: "bell", kind: "icon", points: [MISS], boxes: [A] }),
      gradedCall({ targetId: "cart", kind: "icon", points: [], boxes: [] }),
    ];
    const m = computeSeriesMetrics(bank, graded, [callSummary()]);
    expect(m.kinds.text).toEqual({ hitRate: 1, cells: 1 });
    expect(m.kinds.icon).toEqual({ hitRate: 0, cells: 1 });
    expect(m.kinds.purpose).toEqual({ hitRate: null, cells: 0 });
  });

  it("keeps absent targets out of the hit rate and reports false clicks apart", () => {
    const graded = [
      gradedCall({ targetId: "logo", points: [HIT], boxes: [A] }),
      gradedCall({ targetId: "cart", rep: 1, points: [], boxes: [] }),
      gradedCall({ targetId: "cart", rep: 2, points: [MISS], boxes: [] }),
      gradedCall({ targetId: "cart", rep: 3, points: [], boxes: [] }),
      gradedCall({ targetId: "cart", rep: 4, points: [], boxes: [] }),
    ];
    const m = computeSeriesMetrics(bank, graded, [callSummary()]);
    expect(m.hitRate).toBe(1);
    expect(m.falseClickRate).toBeCloseTo(0.25);
  });

  it("reports a present target answered with nothing as a false not-found", () => {
    const graded = [
      gradedCall({ targetId: "logo", rep: 1, points: [], boxes: [A] }),
      gradedCall({ targetId: "logo", rep: 2, points: [HIT], boxes: [A] }),
    ];
    const m = computeSeriesMetrics(bank, graded, [callSummary()]);
    expect(m.falseNotFoundRate).toBe(0.5);
    expect(m.hitRate).toBe(0.5);
  });

  it("measures completeness, exact lists and order on targets with several regions", () => {
    const graded = [
      gradedCall({ targetId: "links", rep: 1, points: [HIT, HIT_B], boxes: [A, B] }), // exact
      gradedCall({ targetId: "links", rep: 2, points: [HIT_B, HIT], boxes: [A, B] }), // out of order
      gradedCall({ targetId: "links", rep: 3, points: [HIT], boxes: [A, B] }), // half found
      gradedCall({ targetId: "links", rep: 4, points: [HIT, MISS, HIT_B], boxes: [A, B] }), // spurious
      gradedCall({ targetId: "logo", points: [HIT], boxes: [A] }),
    ];
    const m = computeSeriesMetrics(bank, graded, [callSummary()]);
    expect(m.completeness).toBeCloseTo((1 + 1 + 0.5 + 1) / 4);
    expect(m.exactListRate).toBeCloseTo(1 / 4);
    expect(m.tieOrderRate).toBeCloseTo(2 / 3);
    expect(m.spuriousRate).toBeCloseTo(1 / 5);
  });

  it("averages how central hits are and takes the median miss in pixels", () => {
    const graded = [
      gradedCall({ targetId: "logo", rep: 1, points: [[50, 50]], boxes: [A] }), // offset 0
      gradedCall({ targetId: "logo", rep: 2, points: [[75, 50]], boxes: [A] }), // offset 0.5
      gradedCall({ targetId: "links", rep: 1, points: [[109, 50]], boxes: [A] }), // 10 px out
      gradedCall({ targetId: "links", rep: 2, points: [[129, 50]], boxes: [A] }), // 30 px out
      gradedCall({ targetId: "links", rep: 3, points: [[199, 50]], boxes: [A] }), // 100 px out
    ];
    const m = computeSeriesMetrics(bank, graded, [callSummary()]);
    expect(m.meanCentreOffset).toBeCloseTo(0.25);
    expect(m.medianMissDistance).toBe(30);
  });

  it("counts a cell as flaky when its repeats disagree", () => {
    const graded = [
      gradedCall({ targetId: "logo", rep: 1, points: [HIT], boxes: [A] }),
      gradedCall({ targetId: "logo", rep: 2, points: [MISS], boxes: [A] }),
      gradedCall({ targetId: "links", rep: 1, points: [HIT], boxes: [A] }),
      gradedCall({ targetId: "links", rep: 2, points: [HIT], boxes: [A] }),
      // One rep only: cannot disagree with itself, so it is not counted.
      gradedCall({ targetId: "cart", points: [], boxes: [] }),
    ];
    expect(computeSeriesMetrics(bank, graded, [callSummary()]).flakiness).toBe(0.5);
  });

  it("reports coverage of the planned cells", () => {
    const graded = [
      gradedCall({ targetId: "logo", points: [HIT], boxes: [A] }),
      gradedCall({ targetId: "cart", points: [], boxes: [] }),
    ];
    const m = computeSeriesMetrics(bank, graded, [callSummary()]);
    expect(m.coverage).toBe(0.5);
    expect(isComplete(m)).toBe(false);
  });

  it("summarises calls, cost, latency and reasoning", () => {
    const usage = (seconds: number, cost: number, reasoningTokens?: number) => ({
      inputTokens: 1,
      outputTokens: 1,
      estimatedCost: cost,
      durationSeconds: seconds,
      ...(reasoningTokens === undefined ? {} : { reasoningTokens }),
    });
    const calls = [
      callSummary({ usage: usage(1, 0.01, 100) }),
      callSummary({ usage: usage(3, 0.03, 300), outdated: true }),
      callSummary({ usage: { ...usage(2, 0.5), reportedCost: 0.02 } }),
      callSummary({ outcome: "error", usage: undefined }),
    ];
    const m = computeSeriesMetrics(bank, [], calls);
    expect(m).toMatchObject({ okCalls: 3, failedCalls: 1, outdatedCalls: 1 });
    expect(m.latencyMedianSeconds).toBe(2);
    expect(m.latencyP95Seconds).toBe(3);
    expect(m.totalCost).toBeCloseTo(0.06);
    expect(m.meanCostPerCall).toBeCloseTo(0.02);
    expect(m.meanReasoningTokens).toBe(200);
  });

  it("returns nulls, not zeros, when there is nothing to measure", () => {
    const m = computeSeriesMetrics(bank, [], [callSummary({ outcome: "error", usage: undefined })]);
    expect(m).toMatchObject({
      hitRate: null,
      hitRateLow: null,
      falseClickRate: null,
      completeness: null,
      medianMissDistance: null,
      flakiness: null,
      totalCost: null,
      coverage: 0,
    });
  });

  it("refuses an empty series", () => {
    expect(() => computeSeriesMetrics(bank, [], [])).toThrow(/at least one call/);
  });
});

describe("rankSeries", () => {
  const m = (series: string, hitRate: number | null, falseClickRate: number | null) =>
    ({ series, hitRate, falseClickRate }) as SeriesMetrics;

  it("orders by hit rate, then fewer false clicks, then name, with unmeasured last", () => {
    const ranked = rankSeries([
      m("none", null, null),
      m("b", 0.9, 0.2),
      m("a", 0.9, 0.2),
      m("careful", 0.9, 0),
      m("best", 0.95, 0.5),
    ]);
    expect(ranked.map((x) => x.series)).toEqual(["best", "careful", "a", "b", "none"]);
  });
});
