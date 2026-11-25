import { describe, expect, it } from "vitest";
import { gradeRecords } from "../../../bench/assertion/src/grade.js";
import { truthFor } from "../../../bench/assertion/src/ground-truth.js";
import { buildScores, cellViews, packCells, tally } from "../../../bench/assertion/src/scores.js";
import { ScoresSchema } from "../../../bench/assertion/src/types.js";
import {
  LIBRARY,
  ignoresDefect,
  loaded,
  makeBank,
  oracle,
  scoresFor,
  synthRecords,
  type Policy,
} from "./fixtures.js";

describe("buildScores", () => {
  const scores = scoresFor([
    { model: "blind", policy: ignoresDefect },
    { model: "sharp", policy: oracle },
  ]);

  it("produces a file that validates against its schema", () => {
    expect(ScoresSchema.safeParse(scores).success).toBe(true);
    expect(scores).toMatchObject({ dataset: "tmp", ...LIBRARY, staleCalls: 0 });
  });

  it("orders series by rank and stores the bank it was graded against", () => {
    expect(scores.series.map((m) => m.series)).toEqual(["sharp", "blind"]);
    expect(scores.series.map((m) => m.tier)).toEqual([1, 2]);
    expect(scores.bank.revision).toBe(1);
  });

  it("includes the reference rows", () => {
    expect(scores.references.map((r) => r.label)).toEqual([
      "ignores the defect",
      "passes everything",
      "fails everything",
    ]);
  });

  it("counts stale calls without ranking a series that has nothing else", () => {
    const bank = makeBank();
    const records = synthRecords(bank, oracle, { model: "old" });
    const reworded = makeBank();
    for (const s of reworded.statements) s.statement = `${s.statement}, reworded`;
    const { answers, calls } = gradeRecords(records, loaded(reworded), LIBRARY);
    const stale = buildScores({
      dataset: "tmp",
      bank: reworded,
      library: LIBRARY,
      answers,
      calls,
      generatedAt: "now",
    });
    expect(stale.series).toEqual([]);
    expect(stale.staleCalls).toBe(27);
  });
});

describe("packCells and cellViews", () => {
  it("round-trips verdicts and confidence per rep", () => {
    const flaky: Policy = (statement, filename, rep) =>
      statement.id === "logo" && filename === "bug_a.png" && rep === 2
        ? true
        : truthFor(statement, filename).expected;
    const scores = scoresFor([
      {
        model: "m",
        policy: flaky,
        options: { confidence: (_s, _f, rep) => (rep === 1 ? "high" : "low") },
      },
    ]);
    const view = cellViews(scores).find(
      (v) => v.statementId === "logo" && v.filename === "bug_a.png" && v.track === "batched",
    )!;
    expect(view).toMatchObject({
      series: "m",
      expected: false,
      graded: true,
      role: "primary",
      answers: [false, true],
      confidence: ["high", "low"],
    });
    expect(tally(view)).toEqual({ correct: 1, total: 2, passes: 1 });
    expect(view.wrong).toEqual([{ rep: 2, why: "reasoning for logo on bug_a.png rep 2" }]);
  });

  it("keeps reasoning only for wrong answers", () => {
    const scores = scoresFor([{ model: "m", policy: oracle }]);
    expect(scores.cells.some((c) => c.w !== undefined)).toBe(false);
  });

  it("caps the reasoning kept per cell in count and length", () => {
    const bank = makeBank();
    const records = synthRecords(bank, ignoresDefect, { reps: { batched: 4 } });
    for (const record of records) {
      for (const call of record.calls) {
        for (const answer of call.answers ?? []) answer.reasoning = "x".repeat(1000);
      }
    }
    const { answers } = gradeRecords(records, loaded(bank), LIBRARY);
    const cell = packCells(bank, ["model-x"], answers).find((c) => (c.w?.length ?? 0) > 0)!;
    expect(cell.w).toHaveLength(2);
    expect(cell.w![0]!.why).toHaveLength(280);
    expect(cell.w![0]!.why.endsWith("…")).toBe(true);
  });

  it("marks a rep with no answer, so a missing rep is not read as a failure", () => {
    const bank = makeBank();
    const records = synthRecords(bank, oracle, {
      tracks: ["verdict"],
      reps: { verdict: 3 },
    }).filter((r) => r.rep !== 2);
    const { answers } = gradeRecords(records, loaded(bank), LIBRARY);
    const cell = packCells(bank, ["model-x"], answers)[0]!;
    expect(cell.a).toBe("P-P");
    expect(cell.c).toBe("???");
  });

  it("keeps ungraded answers so skipped statements can still be inspected", () => {
    const bank = makeBank();
    bank.statements.find((s) => s.id === "title")!.skip = [
      { file: "bug_a.png", reason: "ambiguous there" },
    ];
    const scores = scoresFor([{ model: "m", policy: oracle }], bank);
    const view = cellViews(scores).find(
      (v) => v.statementId === "title" && v.filename === "bug_a.png" && v.track === "batched",
    )!;
    expect(view.graded).toBe(false);
    expect(view.answers).toEqual([true, true]);
  });

  it("drops answers for a series, image or statement the file does not list", () => {
    const bank = makeBank();
    const { answers } = gradeRecords(synthRecords(bank, oracle), loaded(bank), LIBRARY);
    expect(packCells(bank, ["someone-else"], answers)).toEqual([]);
  });

  it("is deterministic", () => {
    const models = [{ model: "m", policy: ignoresDefect }];
    expect(scoresFor(models).cells).toEqual(scoresFor(models).cells);
  });
});
