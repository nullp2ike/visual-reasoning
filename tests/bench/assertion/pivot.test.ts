import { describe, expect, it } from "vitest";
import { truthFor } from "../../../bench/assertion/src/ground-truth.js";
import { buildDefectGrid, buildPivot, buildSkips } from "../../../bench/assertion/src/pivot.js";
import { ignoresDefect, makeBank, oracle, scoresFor, type Policy } from "./fixtures.js";

describe("buildDefectGrid", () => {
  const scores = scoresFor([
    { model: "sharp", policy: oracle },
    { model: "blind", policy: ignoresDefect },
  ]);
  const grid = buildDefectGrid(scores);

  it("lists each statement a defect flips, by image, including the page verdict", () => {
    expect(grid.map((r) => `${r.filename}:${r.statementId}`)).toEqual([
      "bug_a.png:logo",
      "bug_a.png:spinner",
      "bug_a.png:verdict",
      "bug_b.png:button",
      "bug_b.png:verdict",
    ]);
  });

  it("states the correct answer on that image, in either direction", () => {
    expect(grid.find((r) => r.statementId === "logo")!.expected).toBe(false);
    expect(grid.find((r) => r.statementId === "spinner")!.expected).toBe(true);
  });

  it("counts correct reps per series and keeps the reasoning for misses", () => {
    const logo = grid.find((r) => r.statementId === "logo")!;
    expect(logo.cells["sharp"]).toEqual({ correct: 2, total: 2, wrong: [] });
    expect(logo.cells["blind"]).toMatchObject({ correct: 0, total: 2 });
    expect(logo.cells["blind"]!.wrong).toHaveLength(2);
  });

  it("uses the batched and verdict tracks only, so a cell is not counted twice", () => {
    for (const row of grid) {
      for (const cell of Object.values(row.cells)) expect(cell.total).toBe(2);
    }
  });
});

describe("buildPivot", () => {
  it("reports nothing wrong for an oracle", () => {
    const pivot = buildPivot(scoresFor([{ model: "sharp", policy: oracle }]));
    expect(pivot.every((row) => row.worst === 0)).toBe(true);
    expect(pivot.find((r) => r.statementId === "title")!.cells["sharp"]).toEqual({
      wrongFiles: 0,
      files: 3,
      failing: [],
    });
  });

  it("only looks at images whose defect leaves the statement alone", () => {
    // Wrong on every flip, right everywhere else: the pivot must stay clean.
    const pivot = buildPivot(scoresFor([{ model: "blind", policy: ignoresDefect }]));
    expect(pivot.every((row) => row.worst === 0)).toBe(true);
    // logo is flipped on bug_a, so it is audited on the other two images.
    expect(pivot.find((r) => r.statementId === "logo")!.cells["blind"]!.files).toBe(2);
  });

  it("puts the statement models get wrong on the most unaffected images first", () => {
    const misreadsTitle: Policy = (statement, filename, rep) =>
      statement.id === "title" && (filename !== "clean.png" || rep === 1)
        ? false
        : truthFor(statement, filename).expected;
    const pivot = buildPivot(scoresFor([{ model: "m", policy: misreadsTitle }]));
    expect(pivot[0]).toMatchObject({ statementId: "title", worst: 3 });
    expect(pivot[0]!.cells["m"]).toEqual({
      wrongFiles: 3,
      files: 3,
      failing: [
        { filename: "clean.png", correct: 1, total: 2 },
        { filename: "bug_a.png", correct: 0, total: 2 },
        { filename: "bug_b.png", correct: 0, total: 2 },
      ],
    });
  });

  it("keeps a row for every statement, in bank order when none stands out", () => {
    const bank = makeBank();
    const pivot = buildPivot(scoresFor([{ model: "sharp", policy: oracle }], bank));
    expect(pivot.map((r) => r.statementId)).toEqual(bank.statements.map((s) => s.id));
  });
});

describe("buildSkips", () => {
  it("lists every skipped cell with its reason and how models answered anyway", () => {
    const bank = makeBank();
    bank.statements.find((s) => s.id === "title")!.skip = [
      { file: "bug_a.png", reason: "the title is half covered" },
    ];
    const skips = buildSkips(scoresFor([{ model: "sharp", policy: oracle }], bank));
    expect(skips).toEqual([
      {
        statementId: "title",
        statement: "Statement title",
        filename: "bug_a.png",
        reason: "the title is half covered",
        cells: { sharp: { passes: 2, total: 2 } },
      },
    ]);
  });

  it("is empty when the bank skips nothing", () => {
    expect(buildSkips(scoresFor([{ model: "sharp", policy: oracle }]))).toEqual([]);
  });
});
