import { Script } from "node:vm";
import { describe, expect, it } from "vitest";
import { buildAssertionReportHtml, escapeHtml } from "../../../bench/assertion/src/html.js";
import { buildScores } from "../../../bench/assertion/src/scores.js";
import { LIBRARY, ignoresDefect, makeBank, oracle, scoresFor, type Policy } from "./fixtures.js";
import { truthFor } from "../../../bench/assertion/src/ground-truth.js";

interface InlineData {
  imageBase: string;
  series: string[];
  grid: { statement: string; cells: Record<string, { wrong: { why: string }[] }> }[];
  pivot: unknown[];
}

function inlineData(html: string): InlineData {
  const match = /<script id="data" type="application\/json">(.*?)<\/script>/s.exec(html);
  return JSON.parse(match![1]!) as InlineData;
}

describe("buildAssertionReportHtml", () => {
  const scores = scoresFor([
    { model: "sharp", policy: oracle },
    { model: "blind", policy: ignoresDefect },
  ]);
  const html = buildAssertionReportHtml(scores, { imageBase: "../screenshots/" });

  it("is self-contained: no external scripts, styles or fonts", () => {
    expect(html).not.toMatch(/<script[^>]+src=/);
    expect(html).not.toMatch(/<link[^>]+href=/);
    expect(html).not.toMatch(/https?:\/\//);
  });

  it("inlines data the page script can parse, with the image base normalised", () => {
    const data = inlineData(html);
    expect(data.imageBase).toBe("../screenshots");
    expect(data.series).toEqual(["sharp", "blind"]);
    expect(data.grid).toHaveLength(5);
    expect(data.pivot).toHaveLength(scores.bank.statements.length);
  });

  it("ships a page script that parses", () => {
    const scripts = [...html.matchAll(/<script>(.*?)<\/script>/gs)].map((m) => m[1]!);
    expect(scripts).toHaveLength(1);
    expect(() => new Script(scripts[0]!)).not.toThrow();
  });

  it("renders the leaderboard with tiers and the reference rows", () => {
    expect(html).toContain('<span class="tier">1</span>');
    expect(html).toContain("<b>sharp</b>");
    expect(html).toContain("<b>100% (100–100)</b>");
    expect(html).toContain("<i>ignores the defect</i>");
    expect(html).toContain("Answers every image as if it were the clean control.");
  });

  it("renders the defect grid grouped by image, shaded by outcome", () => {
    expect(html).toContain('<tr class="imghead"><td colspan="4">bug_a.png</td></tr>');
    expect(html).toContain(
      '<td class="cell c-all" data-grid="0" data-series="0">2/2</td><td class="cell c-none" data-grid="0" data-series="1">0/2</td>',
    );
    expect(html).toContain('<span class="badge b-fail">fail</span>');
    expect(html).toContain('<span class="badge b-pass">pass</span>');
  });

  it("marks a cell where the model disagreed with itself", () => {
    const flaky: Policy = (statement, filename, rep) =>
      statement.id === "logo" && filename === "bug_a.png" && rep === 2
        ? true
        : truthFor(statement, filename).expected;
    const flakyHtml = buildAssertionReportHtml(scoresFor([{ model: "m", policy: flaky }]));
    expect(flakyHtml).toContain('<td class="cell c-mixed" data-grid="0" data-series="0">1/2</td>');
  });

  it("explains the small-sample caveat up front", () => {
    expect(html).toContain("Read the tiers, not the order.");
    expect(html).toContain("rests on 2 independent observations");
  });

  it("renders the category, batching, confidence and audit tables", () => {
    for (const id of ["categories", "batching", "confidence", "pivot"]) {
      expect(html).toContain(`<table id="${id}"`);
    }
    expect(html).toContain("<td>element-displayed</td><td>2 of 2</td><td>0 of 2</td>");
  });

  it("shows links only when given", () => {
    expect(html).not.toContain("Defect discovery benchmark");
    const linked = buildAssertionReportHtml(scores, {
      links: [{ label: "Defect discovery benchmark", href: "../" }],
    });
    expect(linked).toContain('<a href="../">Defect discovery benchmark</a>');
  });

  it("defaults the image base to the page's own directory", () => {
    expect(inlineData(buildAssertionReportHtml(scores)).imageBase).toBe(".");
  });
});

describe("buildAssertionReportHtml escaping and notices", () => {
  it("escapes statement text in markup and keeps a script tag from closing the data block", () => {
    const bank = makeBank();
    bank.statements.find((s) => s.id === "logo")!.statement =
      'The <b>logo</b> & "tagline" </script><script>alert(1)</script>';
    const html = buildAssertionReportHtml(
      scoresFor([{ model: "blind", policy: ignoresDefect }], bank),
    );
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("The &lt;b&gt;logo&lt;/b&gt; &amp; &quot;tagline&quot;");
    expect(inlineData(html).grid[0]!.statement).toContain("</script><script>alert(1)</script>");
  });

  it("escapes the model name and dataset", () => {
    const html = buildAssertionReportHtml(scoresFor([{ model: "<img src=x>", policy: oracle }]));
    expect(html).not.toContain("<img src=x>");
    expect(html).toContain("&lt;img src=x&gt;");
    expect(escapeHtml('a<b>"c"&')).toBe("a&lt;b&gt;&quot;c&quot;&amp;");
  });

  it("warns about partial series and says when the single track has not run", () => {
    const html = buildAssertionReportHtml(
      scoresFor([{ model: "m", policy: oracle, options: { tracks: ["batched"] } }]),
    );
    expect(html).toContain("Partial series, shown but not ranked:");
    expect(html).toContain('<span class="tier t-none">partial</span>');
    expect(html).toContain("The single-statement track has not run.");
  });

  it("lists skipped cells, or says there are none", () => {
    const bank = makeBank();
    bank.statements.find((s) => s.id === "title")!.skip = [
      { file: "bug_a.png", reason: "half covered" },
    ];
    const withSkip = buildAssertionReportHtml(scoresFor([{ model: "m", policy: oracle }], bank));
    expect(withSkip).toContain(
      "<td>Statement title</td><td>bug_a.png</td><td>half covered</td><td>2/2 pass</td>",
    );
    const without = buildAssertionReportHtml(scoresFor([{ model: "m", policy: oracle }]));
    expect(without).toContain("The bank grades every statement on every image.");
  });

  it("renders an empty report without throwing", () => {
    const html = buildAssertionReportHtml(
      buildScores({
        dataset: "tmp",
        bank: makeBank(),
        library: LIBRARY,
        answers: [],
        calls: [],
        generatedAt: "now",
      }),
    );
    expect(html).toContain("No graded runs.");
    expect(html).not.toContain('<table id="leaderboard"');
  });
});
