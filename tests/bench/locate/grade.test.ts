import { describe, expect, it } from "vitest";
import { gradeCall, gradeRecords } from "../../../bench/locate/src/grade.js";
import { libraryLabel, targetHash } from "../../../bench/locate/src/plan.js";
import type { LoadedTargets } from "../../../bench/locate/src/ground-truth.js";
import type { Box, CallRecord, RunRecord } from "../../../bench/locate/src/types.js";
import { box, makeBank, target } from "./fixtures.js";

const A = box(100, 100, 100, 40); // x 100-199, y 100-139, centre (150, 120)
const B = box(100, 300, 100, 40);
const C = box(100, 500, 100, 40);
const at = (x: number, y: number) => ({ x, y });
const centre = (b: Box) => at(b.x + b.width / 2, b.y + b.height / 2);

describe("gradeCall on a present target", () => {
  it("is correct when the first candidate lands inside the region", () => {
    const grade = gradeCall([centre(A)], [A]);
    expect(grade).toMatchObject({
      expected: 1,
      returned: 1,
      hits: [0],
      correct: true,
      found: 1,
      spurious: 0,
      exact: true,
      missDistance: null,
      ordered: null,
    });
    expect(grade.centreOffset).toBe(0);
  });

  it("counts the left and top edges as inside and the right and bottom edges as outside", () => {
    expect(gradeCall([at(100, 100)], [A]).correct).toBe(true);
    expect(gradeCall([at(199, 139)], [A]).correct).toBe(true);
    expect(gradeCall([at(200, 120)], [A]).correct).toBe(false);
    expect(gradeCall([at(150, 140)], [A]).correct).toBe(false);
  });

  it("measures how far a hit is from the centre, as a share of the half-size", () => {
    expect(gradeCall([at(175, 120)], [A]).centreOffset).toBeCloseTo(0.5);
    expect(gradeCall([at(150, 110)], [A]).centreOffset).toBeCloseTo(0.5);
    expect(gradeCall([at(100, 120)], [A]).centreOffset).toBeCloseTo(1);
  });

  it("measures a miss in pixels to the nearest edge of the region", () => {
    const beside = gradeCall([at(229, 120)], [A]);
    expect(beside.correct).toBe(false);
    expect(beside.missDistance).toBe(30);
    expect(beside.centreOffset).toBeNull();
    const diagonal = gradeCall([at(202, 143)], [A]);
    expect(diagonal.missDistance).toBeCloseTo(5);
  });

  it("is wrong, with no distance, when nothing is returned", () => {
    const grade = gradeCall([], [A]);
    expect(grade).toMatchObject({ correct: false, returned: 0, found: 0, exact: false });
    expect(grade.missDistance).toBeNull();
  });

  it("judges the headline on the first candidate alone", () => {
    const grade = gradeCall([at(900, 900), centre(A)], [A]);
    expect(grade.correct).toBe(false);
    expect(grade.hits).toEqual([-1, 0]);
    expect(grade.found).toBe(1);
    expect(grade.spurious).toBe(1);
  });

  it("counts a second candidate on the same region as spurious", () => {
    const grade = gradeCall([centre(A), at(110, 110)], [A]);
    expect(grade.correct).toBe(true);
    expect(grade.spurious).toBe(1);
    expect(grade.exact).toBe(false);
  });
});

describe("gradeCall on a target with several regions", () => {
  it("accepts any region first when none is primary", () => {
    expect(gradeCall([centre(B)], [A, B]).correct).toBe(true);
  });

  it("requires the first candidate to hit a primary region when there is one", () => {
    const boxes = [{ ...A, primary: true as const }, B];
    expect(gradeCall([centre(A), centre(B)], boxes).correct).toBe(true);
    const wrongFirst = gradeCall([centre(B), centre(A)], boxes);
    expect(wrongFirst.correct).toBe(false);
    // Measured to the primary region, the only one the first candidate may hit.
    expect(wrongFirst.missDistance).toBe(181);
  });

  it("reports the exact list when every region is hit once, in order", () => {
    const grade = gradeCall([centre(A), centre(B), centre(C)], [A, B, C]);
    expect(grade).toMatchObject({ found: 3, spurious: 0, ordered: true, exact: true });
  });

  it("flags regions hit out of list order", () => {
    const grade = gradeCall([centre(B), centre(A)], [A, B]);
    expect(grade).toMatchObject({ correct: true, found: 2, ordered: false, exact: false });
  });

  it("reports partial completeness when a region is missed", () => {
    const grade = gradeCall([centre(A), centre(C)], [A, B, C]);
    expect(grade).toMatchObject({ found: 2, ordered: true, exact: false, spurious: 0 });
  });

  it("ignores a spurious candidate when judging order", () => {
    const grade = gradeCall([centre(A), at(900, 900), centre(B)], [A, B]);
    expect(grade).toMatchObject({ found: 2, ordered: true, spurious: 1, exact: false });
  });
});

describe("gradeCall on an absent target", () => {
  it("is correct only when nothing is returned", () => {
    expect(gradeCall([], [])).toMatchObject({
      expected: 0,
      correct: true,
      exact: true,
      spurious: 0,
      centreOffset: null,
      missDistance: null,
    });
    const clicked = gradeCall([at(5, 5), at(9, 9)], []);
    expect(clicked).toMatchObject({ correct: false, exact: false, spurious: 2, hits: [-1, -1] });
  });
});

describe("gradeRecords", () => {
  const bank = makeBank();
  const loaded: LoadedTargets = {
    bank,
    imageSizes: new Map(bank.images.map((f) => [f, { width: 1000, height: 1000 }])),
    imageSha256: new Map(bank.images.map((f) => [f, `sha-${f}`])),
  };
  const label = libraryLabel("normalized");

  function call(id: string, overrides: Partial<CallRecord> = {}): CallRecord {
    const t = bank.targets.find((x) => x.id === id);
    if (!t) throw new Error(`no target ${id}`);
    return {
      unit: id,
      description: t.description,
      targetHash: targetHash(t),
      ...label,
      timestamp: "2026-12-21T00:00:00.000Z",
      status: "ok",
      matches: [],
      reasoning: "because",
      ...overrides,
    };
  }

  function record(filename: string, calls: CallRecord[], overrides: Partial<RunRecord> = {}) {
    return {
      schemaVersion: 1 as const,
      model: "claude-haiku-5-5",
      provider: "anthropic" as const,
      filename,
      imageSha256: `sha-${filename}`,
      coordinates: "normalized" as const,
      rep: 1,
      reasoningEffort: "medium",
      imageFidelity: "auto",
      maxTokens: 8192,
      calls,
      ...overrides,
    };
  }

  it("grades each call against the boxes of its own image", () => {
    const { graded, calls } = gradeRecords(
      [
        record("clean.png", [call("logo", { matches: [{ label: "logo", x: 5, y: 5 }] })]),
        record("bug_a.png", [call("logo", { matches: [{ label: "logo", x: 5, y: 5 }] })]),
      ],
      loaded,
    );
    expect(graded.map((g) => [g.filename, g.control, g.grade.correct])).toEqual([
      ["clean.png", true, true],
      ["bug_a.png", false, false],
    ]);
    expect(graded[0]).toMatchObject({
      series: "claude-haiku-5-5 · normalized",
      targetId: "logo",
      kind: "text",
      rep: 1,
      reasoning: "because",
    });
    expect(calls.every((c) => c.outcome === "ok" && !c.outdated)).toBe(true);
  });

  it("keeps the two conventions of one model in separate series", () => {
    const { graded } = gradeRecords(
      [
        record("clean.png", [call("cart")]),
        record("clean.png", [call("cart", libraryLabel("pixels"))], { coordinates: "pixels" }),
      ],
      loaded,
    );
    expect(graded.map((g) => g.series)).toEqual([
      "claude-haiku-5-5 · normalized",
      "claude-haiku-5-5 · pixels",
    ]);
  });

  it("reports failed calls without grading them", () => {
    const failed = call("logo", {
      status: "error",
      matches: undefined,
      error: { name: "VisualAIProviderError", message: "boom", attempts: 3 },
    });
    const { graded, calls } = gradeRecords([record("clean.png", [failed])], loaded);
    expect(graded).toEqual([]);
    expect(calls[0]?.outcome).toBe("error");
  });

  it("treats a reworded target, a changed image and an unplanned image as stale", () => {
    const reworded = call("logo", { targetHash: "old" });
    const { graded, calls } = gradeRecords(
      [
        record("clean.png", [reworded]),
        record("clean.png", [call("logo")], { imageSha256: "other", rep: 2 }),
        // `links` has no override for bug_b.png, so the plan never asks for it there.
        record("bug_b.png", [call("links")]),
        record("gone.png", [call("logo")]),
      ],
      loaded,
    );
    expect(graded).toEqual([]);
    expect(calls.map((c) => c.outcome)).toEqual(["stale", "stale", "stale", "stale"]);
  });

  it("grades a call made under another prompt and marks it outdated", () => {
    const old = call("cart", { libraryPromptHash: "previous" });
    const { graded, calls } = gradeRecords([record("clean.png", [old])], loaded);
    expect(graded).toHaveLength(1);
    expect(calls[0]).toMatchObject({ outcome: "ok", outdated: true });
  });

  it("regrades for free when a box is edited", () => {
    const hit = record("clean.png", [call("logo", { matches: [{ label: "l", x: 5, y: 5 }] })]);
    const moved: LoadedTargets = {
      ...loaded,
      bank: makeBank({
        targets: [target({ id: "logo", boxes: [box(500, 500)] }), ...bank.targets.slice(1)],
      }),
    };
    expect(gradeRecords([hit], loaded).graded[0]?.grade.correct).toBe(true);
    expect(gradeRecords([hit], moved).graded[0]?.grade.correct).toBe(false);
  });
});
