import { describe, expect, it } from "vitest";
import { leaderboardSeries, ranks } from "../../../bench/locate/src/metrics.js";
import {
  buildResultsMarkdown,
  imageBaseForReport,
  reportHtmlPath,
  resultsMdPath,
  scoresPath,
} from "../../../bench/locate/src/report.js";
import { scoresFixture } from "./fixtures.js";

describe("leaderboardSeries and ranks", () => {
  it("keeps the default convention only, and ranks complete series", () => {
    const board = leaderboardSeries(scoresFixture());
    expect(board.map((m) => m.series)).toEqual(["sharp · normalized", "dull · normalized"]);
    expect(ranks(board)).toEqual(["1", "2"]);
    expect(ranks(scoresFixture().series.filter((m) => m.coordinates === "pixels"))).toEqual([
      "partial",
    ]);
  });
});

describe("buildResultsMarkdown", () => {
  const md = buildResultsMarkdown(scoresFixture());

  it("describes the dataset and how a call is graded", () => {
    expect(md).toContain("# Element location benchmark results");
    expect(md).toContain(
      "3 target description(s) over 3 image(s): 4 (target, image) pair(s), 1 of them with the element absent (bank revision 1)",
    );
    expect(md).toContain("there is\nno judge");
  });

  it("ranks the default-convention series with hit rate and false clicks", () => {
    expect(md).toMatch(
      /\| 1 \| sharp · normalized \| anthropic \| medium \| 100% \(100–100\) \| 0% \|/,
    );
    expect(md).toMatch(
      /\| 2 \| dull · normalized \| anthropic \| medium \| 50% \(\d+–\d+\) \| 100% \|/,
    );
    expect(md).not.toMatch(/\| sharp · pixels \| anthropic/);
  });

  it("breaks hit rate down by kind with the pairs behind it", () => {
    expect(md).toContain(
      "| Model · convention | text | icon | disambiguation | purpose | multi-match |",
    );
    expect(md).toContain("| sharp · normalized | 100% (2) | – | – | – | 100% (1) |");
  });

  it("reports list quality", () => {
    expect(md).toContain("| sharp · normalized | 100% | 100% | 100% | 0% |");
    expect(md).toContain("| dull · normalized | 100% | 0% | 0% | 0% |");
  });

  it("compares the coordinate conventions where both ran", () => {
    expect(md).toContain("| sharp | 2 | 100% | 0% | -100 pts | 0% | 0% |");
  });

  it("lists every (target, image) pair with each model's reps", () => {
    expect(md).toContain("| clean.png | The logo element | text | 1 element | 2/2 | 1/2 |");
    expect(md).toContain(
      "| clean.png | The links element | multi-match | 2 elements | 2/2 | 1/1 |",
    );
    expect(md).toContain("| clean.png | The cart element | icon | absent | 2/2 | 0/1 |");
  });

  it("warns about stale and outdated calls only when there are some", () => {
    expect(md).not.toContain("stale call(s) ignored");
    const scores = scoresFixture();
    scores.staleCalls = 4;
    const first = scores.series[0];
    if (first) first.outdatedCalls = 2;
    const warned = buildResultsMarkdown(scores);
    expect(warned).toContain("**4 stale call(s) ignored.**");
    expect(warned).toContain("`sharp · normalized` (2)");
  });

  it("says so when nothing has run", () => {
    const empty = buildResultsMarkdown({ ...scoresFixture(), series: [], cells: [] });
    expect(empty).toContain("_No graded runs in a provider's default coordinate convention._");
    expect(empty).toContain("_No model has run under both conventions.");
  });

  it("escapes a pipe in a description", () => {
    const scores = scoresFixture();
    const logo = scores.bank.targets[0];
    if (logo) logo.description = "The A | B toggle";
    expect(buildResultsMarkdown(scores)).toContain("The A \\| B toggle");
  });
});

describe("paths", () => {
  it("places the three outputs in the results directory", () => {
    expect(scoresPath("/r")).toBe("/r/scores.json");
    expect(resultsMdPath("/r")).toBe("/r/RESULTS.md");
    expect(reportHtmlPath("/r")).toBe("/r/report.html");
  });

  it("links screenshots relative to the report", () => {
    expect(imageBaseForReport("/b/results/golden/locate", "/b/datasets/golden")).toBe(
      "../../../datasets/golden",
    );
    expect(imageBaseForReport("/same", "/same")).toBe(".");
  });
});
