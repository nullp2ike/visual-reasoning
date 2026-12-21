import { describe, expect, it } from "vitest";
import { buildConventionComparison, buildGrid } from "../../../bench/locate/src/pivot.js";
import { scoresFixture } from "./fixtures.js";

describe("buildGrid", () => {
  const grid = buildGrid(scoresFixture());

  it("has one row per planned (target, image) pair, control first", () => {
    expect(grid.map((r) => `${r.filename}:${r.targetId}`)).toEqual([
      "clean.png:logo",
      "clean.png:links",
      "clean.png:cart",
      "bug_a.png:logo",
    ]);
  });

  it("carries the regions and note of that image", () => {
    expect(grid[0]).toMatchObject({ kind: "text", note: null });
    expect(grid[0]?.boxes).toHaveLength(1);
    expect(grid[2]?.boxes).toEqual([]);
    expect(grid[3]?.note).toBe("logo moved down");
    expect(grid[3]?.boxes).toEqual([{ x: 50, y: 50, width: 10, height: 10 }]);
  });

  it("counts correct reps per series and keeps their points", () => {
    const logo = grid[0]?.cells;
    expect(logo?.["sharp · normalized"]).toMatchObject({ correct: 2, total: 2 });
    expect(logo?.["dull · normalized"]).toMatchObject({ correct: 1, total: 2 });
    expect(logo?.["dull · normalized"]?.reps[0]).toMatchObject({
      rep: 1,
      correct: false,
      points: [{ x: 90, y: 90 }],
      why: "The logo is at the bottom <right>.",
    });
  });

  it("leaves out series that never answered a pair", () => {
    expect(Object.keys(grid[1]?.cells ?? {}).sort()).toEqual([
      "dull · normalized",
      "sharp · normalized",
    ]);
  });
});

describe("buildConventionComparison", () => {
  it("compares only models run both ways, on the pairs both answered", () => {
    const rows = buildConventionComparison(scoresFixture());
    expect(rows).toEqual([
      {
        label: "sharp",
        // logo and cart on the control; links and bug_a.png ran in one convention only.
        cells: 2,
        normalizedHitRate: 1,
        pixelsHitRate: 0,
        normalizedFalseClickRate: 0,
        pixelsFalseClickRate: 0,
      },
    ]);
  });
});
