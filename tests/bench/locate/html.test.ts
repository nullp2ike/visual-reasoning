import { describe, expect, it } from "vitest";
import { buildLocateReportHtml, escapeHtml } from "../../../bench/locate/src/html.js";
import { scoresFixture } from "./fixtures.js";

interface Payload {
  imageBase: string;
  series: string[];
  sizes: Record<string, { width: number; height: number }>;
  grid: {
    d: string;
    f: string;
    n: string | null;
    b: number[][];
    c: Record<
      string,
      { rep: number; correct: boolean; points: { x: number; y: number }[]; why?: string }[]
    >;
  }[];
}

function payloadOf(html: string): Payload {
  const match = /<script id="data" type="application\/json">(.*?)<\/script>/s.exec(html);
  if (!match?.[1]) throw new Error("no data block");
  return JSON.parse(match[1]) as Payload;
}

describe("escapeHtml", () => {
  it("escapes the characters that can break out of text or an attribute", () => {
    expect(escapeHtml(`<a href="x">&</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
  });
});

describe("buildLocateReportHtml", () => {
  const html = buildLocateReportHtml(scoresFixture(), {
    imageBase: "../screenshots/",
    links: [{ label: "Defect discovery benchmark", href: "../" }],
  });

  it("is a titled page that links to its sibling reports", () => {
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("<h1>Element location benchmark</h1>");
    expect(html).toContain('<a href="../">Defect discovery benchmark</a>');
  });

  it("ranks the default-convention series in the leaderboard", () => {
    const board = /<table id="leaderboard">(.*?)<\/table>/s.exec(html)?.[1] ?? "";
    expect(board.indexOf("sharp · normalized")).toBeLessThan(board.indexOf("dull · normalized"));
    expect(board).not.toContain("sharp · pixels");
    expect(board).toContain('<span class="rank">1</span>');
  });

  it("renders the kind, list and convention tables", () => {
    expect(html).toContain('<table id="kinds">');
    expect(html).toContain('<table id="lists">');
    expect(/<table id="conventions">(.*?)<\/table>/s.exec(html)?.[1]).toContain("-100 pts");
  });

  it("shades grid cells by agreement and marks absent targets", () => {
    const grid = /<table id="grid"[^>]*>(.*?)<\/table>/s.exec(html)?.[1] ?? "";
    expect(grid).toContain('class="cell c-all"');
    expect(grid).toContain('class="cell c-mixed"');
    expect(grid).toContain('class="cell c-none"');
    expect(grid).toContain('<span class="badge b-absent">absent</span>');
    expect(grid).toContain('<td class="c-na">–</td>');
    expect(grid).toContain('<tr class="imghead"><td colspan="6">bug_a.png</td></tr>');
  });

  it("embeds what the drill-down needs: regions, points and image sizes", () => {
    const data = payloadOf(html);
    expect(data.imageBase).toBe("../screenshots");
    expect(data.series).toEqual(["sharp · normalized", "dull · normalized", "sharp · pixels"]);
    expect(data.sizes["clean.png"]).toEqual({ width: 100, height: 200 });
    const logo = data.grid[0];
    expect(logo).toMatchObject({ d: "The logo element", f: "clean.png", b: [[0, 0, 10, 10]] });
    expect(logo?.c["1"]?.[0]).toMatchObject({ rep: 1, correct: false, points: [{ x: 90, y: 90 }] });
    expect(data.grid[3]?.n).toBe("logo moved down");
  });

  it("keeps model text from closing the data block", () => {
    expect(html).toContain("bottom \\u003cright>");
    expect(payloadOf(html).grid[0]?.c["1"]?.[0]?.why).toBe("The logo is at the bottom <right>.");
  });

  it("defaults the image base and omits the link row", () => {
    const plain = buildLocateReportHtml(scoresFixture());
    expect(payloadOf(plain).imageBase).toBe(".");
    expect(plain).not.toContain('<a href="../">');
  });

  it("shows notices for stale calls and partial series", () => {
    const scores = scoresFixture();
    scores.staleCalls = 3;
    const dull = scores.series.find((m) => m.series === "dull · normalized");
    if (dull) dull.coverage = 0.5;
    const warned = buildLocateReportHtml(scores);
    expect(warned).toContain("<b>3 stale call(s) ignored.</b>");
    expect(warned).toContain("dull · normalized (50% of pairs)");
    expect(warned).toContain('<span class="rank r-none">partial</span>');
  });

  it("renders without any runs", () => {
    const empty = buildLocateReportHtml({ ...scoresFixture(), series: [], cells: [] });
    expect(empty).toContain("No graded runs");
    expect(empty).toContain("No model has run under both conventions.");
  });
});
