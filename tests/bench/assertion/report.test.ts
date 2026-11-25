import { describe, expect, it } from "vitest";
import { pct, pctInterval, points, verdictText } from "../../../bench/assertion/src/format.js";
import { gradeRecords } from "../../../bench/assertion/src/grade.js";
import {
  buildResultsMarkdown,
  imageBaseForReport,
  reportHtmlPath,
  resultsMdPath,
  scoresPath,
} from "../../../bench/assertion/src/report.js";
import { buildScores } from "../../../bench/assertion/src/scores.js";
import {
  LIBRARY,
  ignoresDefect,
  loaded,
  makeBank,
  oracle,
  scoresFor,
  synthRecords,
} from "./fixtures.js";

describe("formatters", () => {
  it("renders rates, and a dash for no data", () => {
    expect(pct(0.826)).toBe("83%");
    expect(pct(null)).toBe("–");
  });

  it("renders a rate with its interval", () => {
    expect(pctInterval(0.82, 0.706, 0.93)).toBe("82% (71–93)");
    expect(pctInterval(0.82, null, null)).toBe("82%");
    expect(pctInterval(null, 0.1, 0.2)).toBe("–");
  });

  it("renders a signed difference in points", () => {
    expect(points(0.9, 0.75)).toBe("+15 pts");
    expect(points(0.5, 0.75)).toBe("-25 pts");
    expect(points(0.5, 0.5)).toBe("0 pts");
    expect(points(null, 0.5)).toBe("–");
  });

  it("renders the page verdict as a rate plus a raw control count", () => {
    const [sharp] = scoresFor([{ model: "sharp", policy: oracle }]).series;
    expect(verdictText(sharp!)).toBe("100% · control 2/2");
    expect(verdictText({ ...sharp!, verdictDetection: null, verdictControlReps: 0 })).toBe(
      "– · control –",
    );
  });
});

describe("buildResultsMarkdown", () => {
  const scores = scoresFor([
    { model: "sharp", policy: oracle },
    { model: "blind", policy: ignoresDefect },
  ]);
  const md = buildResultsMarkdown(scores);

  it("opens with what the benchmark measures and the dataset", () => {
    expect(md).toContain("# Assertion accuracy benchmark results");
    expect(md).toContain("**Dataset:** `tmp` — 3 image(s), 2 with one seeded defect each;");
    expect(md).toContain("bank revision 1");
    expect(md).toContain("there is no judge");
  });

  it("orders the sections from headline to audit", () => {
    const order = [
      "## Leaderboard",
      "## Defect grid",
      "## Defects caught by category",
      "## Batched vs one statement per call",
      "## Confidence",
      "## Per-statement audit",
      "## Skipped cells",
    ].map((heading) => md.indexOf(heading));
    expect(order.every((index) => index >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("ranks series with their tier, score and interval", () => {
    const sharp = md.split("\n").find((line) => line.startsWith("| 1 | sharp |"))!;
    expect(sharp).toContain("| openai | medium | 100% (100–100) | 100% (100–100) | 100% |");
    expect(sharp).toContain("| 100% · control 2/2 |");
    const blind = md.split("\n").find((line) => line.includes("| blind |"))!;
    expect(blind.startsWith("| 2 |")).toBe(true);
    expect(blind).toContain("| 0% (0–0) | 100% | 100% |");
  });

  it("lists the reference rows under the real models", () => {
    const lines = md.split("\n");
    const blindAt = lines.findIndex((line) => line.includes("| blind |"));
    expect(lines[blindAt + 1]).toContain("_ignores the defect_");
    expect(lines[blindAt + 1]).toContain("| 50% | 0% | 100% |");
    expect(md).toContain("_passes everything_");
    expect(md).toContain("_fails everything_");
  });

  it("warns that the ranking rests on few observations", () => {
    expect(md).toContain("**Read the tiers, not the order.**");
    expect(md).toContain("rests on 2 independent observations");
  });

  it("shows each defect-flipped statement with its correct answer and reps", () => {
    expect(md).toContain("| Image | Statement | Correct answer | sharp | blind |");
    expect(md).toContain("| bug_a.png | Statement logo | fail | 2/2 | 0/2 |");
    expect(md).toContain("| bug_a.png | Statement spinner | pass | 2/2 | 0/2 |");
    expect(md).toContain("| bug_b.png | Statement verdict | fail | 2/2 | 0/2 |");
  });

  it("reports categories as counts", () => {
    expect(md).toContain("| element-displayed | 2 of 2 | 0 of 2 |");
    expect(md).toContain("| no-errors | 1 of 1 | 0 of 1 |");
  });

  it("compares batched and single answers", () => {
    expect(md).toContain("| sharp | 100% | 100% | 0 pts | 100% | 100% | 0 pts |");
  });

  it("says so when nothing is skipped", () => {
    expect(md).toContain("_The bank grades every statement on every image._");
  });

  it("names the library build the answers came from", () => {
    expect(md).toContain("visual-ai-assertions 1.0.0 (prompt `prompt-v1`)");
  });
});

describe("buildResultsMarkdown notices and edge cases", () => {
  function build(options: {
    bank?: ReturnType<typeof makeBank>;
    library?: typeof LIBRARY;
    tracks?: Parameters<typeof synthRecords>[2];
    gradeBank?: ReturnType<typeof makeBank>;
  }): string {
    const bank = options.bank ?? makeBank();
    const gradeBank = options.gradeBank ?? bank;
    const library = options.library ?? LIBRARY;
    const { answers, calls } = gradeRecords(
      synthRecords(bank, oracle, options.tracks),
      loaded(gradeBank),
      library,
    );
    return buildResultsMarkdown(
      buildScores({
        dataset: "tmp",
        bank: gradeBank,
        library,
        answers,
        calls,
        generatedAt: "2026-11-18T00:00:00.000Z",
      }),
    );
  }

  it("flags stale calls", () => {
    const reworded = makeBank();
    reworded.statements.find((s) => s.id === "logo")!.statement = "The logo, reworded";
    // Batch 1 (2 reps x 3 images) and the single call for logo on each image are stale.
    expect(build({ gradeBank: reworded })).toContain("**9 stale call(s) ignored.**");
  });

  it("flags answers produced under an older check() prompt", () => {
    const md = build({ library: { libraryVersion: "2.0.0", libraryPromptHash: "prompt-v2" } });
    expect(md).toContain(
      "**Calls made under an older `check()` prompt are included** for `model-x` (27).",
    );
  });

  it("shows a partial series without ranking it", () => {
    const md = build({ tracks: { tracks: ["batched"] } });
    expect(md).toContain("**Partial series, shown but not ranked:** `model-x`");
    expect(md).toContain("| partial | model-x |");
    expect(md).toContain("_The single-statement track has not run._");
  });

  it("lists skipped cells with the reason and how models answered", () => {
    const bank = makeBank();
    bank.statements.find((s) => s.id === "title")!.skip = [
      { file: "bug_a.png", reason: "half covered | by an overlay" },
    ];
    const md = build({ bank });
    expect(md).toContain(
      "| Statement title | bug_a.png | half covered \\| by an overlay | 2/2 pass |",
    );
  });

  it("renders placeholders when there are no graded runs", () => {
    const md = buildResultsMarkdown(
      buildScores({
        dataset: "tmp",
        bank: makeBank(),
        library: LIBRARY,
        answers: [],
        calls: [],
        generatedAt: "now",
      }),
    );
    expect(md.match(/_No graded runs\._/g)?.length).toBeGreaterThanOrEqual(4);
  });
});

describe("report paths", () => {
  it("keeps the three artifacts side by side", () => {
    expect(scoresPath("/r")).toBe("/r/scores.json");
    expect(resultsMdPath("/r")).toBe("/r/RESULTS.md");
    expect(reportHtmlPath("/r")).toBe("/r/report.html");
  });

  it("links screenshots relative to the report", () => {
    expect(imageBaseForReport("/b/results/golden/assertion", "/b/datasets/golden")).toBe(
      "../../../datasets/golden",
    );
    expect(imageBaseForReport("/x", "/x")).toBe(".");
  });
});
