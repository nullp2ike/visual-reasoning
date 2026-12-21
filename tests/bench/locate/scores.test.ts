import { describe, expect, it } from "vitest";
import type { LoadedTargets } from "../../../bench/locate/src/ground-truth.js";
import { buildScores, cellViews } from "../../../bench/locate/src/scores.js";
import { ScoresSchema } from "../../../bench/locate/src/types.js";
import { box, callSummary, gradedCall, makeBank } from "./fixtures.js";

const bank = makeBank();
const loaded: LoadedTargets = {
  bank,
  imageSizes: new Map(bank.images.map((f) => [f, { width: 100, height: 200 }])),
  imageSha256: new Map(),
};
const A = box(0, 0, 100, 100);

function scores() {
  const better = "model-b · normalized";
  return buildScores({
    dataset: "tmp",
    loaded,
    generatedAt: "2026-12-21T00:00:00.000Z",
    graded: [
      gradedCall({
        targetId: "logo",
        rep: 2,
        points: [[500, 500]],
        boxes: [A],
        reasoning: "x".repeat(400),
      }),
      gradedCall({
        targetId: "logo",
        rep: 1,
        points: [
          [50, 50],
          [60, 60],
        ],
        boxes: [A],
        reasoning: "fine",
      }),
      gradedCall({ targetId: "cart", points: [], boxes: [] }),
      gradedCall({ targetId: "logo", points: [[50, 50]], boxes: [A], series: better }),
      gradedCall({ targetId: "logo", rep: 2, points: [[50, 50]], boxes: [A], series: better }),
    ],
    calls: [
      callSummary(),
      callSummary({ model: "model-b" }),
      callSummary({ model: "model-c", outcome: "stale" }),
    ],
  });
}

describe("buildScores", () => {
  it("ranks series, leaves out ones with only stale calls, and counts the stale", () => {
    const s = scores();
    expect(s.series.map((m) => m.series)).toEqual(["model-b · normalized", "model-a · normalized"]);
    expect(s.staleCalls).toBe(1);
    expect(s.dataset).toBe("tmp");
    expect(s.imageSizes["clean.png"]).toEqual({ width: 100, height: 200 });
  });

  it("produces a file the schema accepts after a JSON round trip", () => {
    const parsed = ScoresSchema.safeParse(JSON.parse(JSON.stringify(scores())));
    expect(parsed.success).toBe(true);
  });

  it("packs one cell per series, target and image with its reps in order", () => {
    const s = scores();
    const logoA = s.cells.find((c) => c.s === 1 && c.t === 0);
    expect(logoA?.reps.map((r) => [r.n, r.c, r.p])).toEqual([
      [1, 1, [50, 50, 60, 60]],
      [2, 0, [500, 500]],
    ]);
  });

  it("keeps reasoning for wrong calls only, shortened", () => {
    const [right, wrong] = scores().cells.find((c) => c.s === 1 && c.t === 0)?.reps ?? [];
    expect(right?.why).toBeUndefined();
    expect(wrong?.why).toHaveLength(280);
    expect(wrong?.why?.endsWith("…")).toBe(true);
  });
});

describe("cellViews", () => {
  it("resolves indices back to the series, target and image", () => {
    const views = cellViews(scores());
    const view = views.find((v) => v.series === "model-a · normalized" && v.target.id === "logo");
    expect(view?.filename).toBe("clean.png");
    expect(view?.reps[0]).toEqual({
      rep: 1,
      points: [
        { x: 50, y: 50 },
        { x: 60, y: 60 },
      ],
      correct: true,
    });
    expect(views.find((v) => v.target.id === "cart")?.reps[0]?.points).toEqual([]);
  });
});
