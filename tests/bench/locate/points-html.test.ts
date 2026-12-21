import { describe, expect, it } from "vitest";
import { buildLocatePointsHtml } from "../../../bench/locate/src/points-html.js";
import { scoresFixture } from "./fixtures.js";

/** The markup of one row, from its opening tag to the next row's. */
function rowOf(html: string, description: string, filename: string): string {
  const rows = html.split('<div class="row" ').slice(1);
  const row = rows.find((r) => r.startsWith(`data-f="${filename}"`) && r.includes(description));
  if (!row) throw new Error(`no row for ${description} on ${filename}`);
  return row;
}

function cellsOf(row: string): string[] {
  return row.split('<div class="cell ').slice(1);
}

describe("buildLocatePointsHtml", () => {
  const html = buildLocatePointsHtml(scoresFixture(), {
    imageBase: "../screenshots/",
    links: [{ label: "Element location benchmark", href: "./" }],
  });

  it("is a titled page that links back to the report", () => {
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("<h1>Where each model pointed</h1>");
    expect(html).toContain('<a href="./">Element location benchmark</a>');
  });

  it("has a row per (target, image) pair and a column per series", () => {
    expect(html.split('<div class="row" ').length - 1).toBe(4);
    const head = html.slice(
      html.indexOf('<div class="row head">'),
      html.indexOf('<div class="row" '),
    );
    expect(head).toContain("sharp · normalized");
    expect(head).toContain("dull · normalized");
    expect(head).toContain("sharp · pixels");
    expect(head).toContain("hit 6/6 · median 0 px off centre");
  });

  it("draws the screenshot zoomed on the element, with its region outlined", () => {
    const [sharp] = cellsOf(rowOf(html, "The logo element", "clean.png"));
    expect(sharp).toContain('<image href="../screenshots/clean.png" width="100" height="200"/>');
    expect(sharp).toMatch(/<rect x="0" y="0" width="10" height="10" fill="none" stroke="#e6007a"/);
    // Zoomed: the view is a part of the 100x200 image, and the whole of it is kept for the lightbox.
    const view = /viewBox="(\d+) (\d+) (\d+) (\d+)"/.exec(sharp ?? "");
    expect(Number(view?.[4])).toBeLessThan(200);
    expect(sharp).toContain('data-full="0 0 100 200"');
  });

  it("marks a hit with a dot and a miss with a cross, each named for hover", () => {
    const [sharp, dull] = cellsOf(rowOf(html, "The logo element", "clean.png"));
    expect(sharp).toContain("<title>rep 1 · hit · (5, 5)</title><circle");
    expect(sharp).not.toContain("miss");
    expect(dull).toContain("<title>rep 1 · miss · (90, 90)</title><path");
    expect(dull).toContain("<title>rep 2 · hit · (5, 5)</title><circle");
  });

  it("draws later candidates as rings, under the first candidates", () => {
    const [sharp] = cellsOf(rowOf(html, "The links element", "clean.png"));
    const later = sharp?.indexOf("candidate 2 · (5, 45)") ?? -1;
    const first = sharp?.indexOf("rep 1 · hit · (5, 25)") ?? -1;
    expect(later).toBeGreaterThan(-1);
    expect(first).toBeGreaterThan(later);
  });

  it("captions each crop with its reps and how far off they were", () => {
    const [sharp, dull] = cellsOf(rowOf(html, "The logo element", "clean.png"));
    expect(sharp).toContain('<span class="st st-ok"></span>hit 2/2 · 0 px off centre');
    expect(dull).toContain(
      '<span class="st st-mixed"></span>hit 1/2 · 0 px off centre · missed by 115 px',
    );
    expect(dull).toContain("1 outside this view");
    expect(dull).toContain('data-ok="0"');
    expect(sharp).toContain('data-ok="1"');
  });

  it("shows the whole screenshot for an absent element and calls a point a false click", () => {
    const row = rowOf(html, "The cart element", "clean.png");
    expect(row).toContain("not on this screen");
    const [sharp, dull] = cellsOf(row);
    expect(sharp).toContain('viewBox="0 0 100 200"');
    expect(sharp).toContain("no click 2/2");
    expect(dull).toContain("false click 1/1");
    expect(dull).toContain("<title>rep 1 · false click · (70, 70)</title><path");
  });

  it("says so where a series did not run a pair", () => {
    const cells = cellsOf(rowOf(html, "The links element", "clean.png"));
    expect(cells[2]).toContain("not run");
  });

  it("carries each rep's points and reasoning for the lightbox, escaped", () => {
    const [, dull] = cellsOf(rowOf(html, "The logo element", "clean.png"));
    expect(dull).toContain('<span class="bad">miss</span> · (90, 90)');
    expect(dull).toContain("The logo is at the bottom &lt;right&gt;.");
    expect(html).not.toContain("<right>");
  });

  it("offers filters for image, kind, wrong answers and each series", () => {
    expect(html).toContain("<option>bug_a.png</option>");
    expect(html).toContain("<option>multi-match</option>");
    expect(html).not.toContain("<option>purpose</option>");
    expect(html).toContain('id="f-wrong"');
    expect(html.split('class="f-series"').length - 1).toBe(3);
    expect(html).toContain(".hide-s2 .s2{display:none}");
  });

  it("notes what changed on a defect image", () => {
    expect(rowOf(html, "The logo element", "bug_a.png")).toContain("logo moved down");
  });

  it("renders without any runs", () => {
    const empty = buildLocatePointsHtml({ ...scoresFixture(), series: [], cells: [] });
    expect(empty).toContain("No graded runs.");
    expect(empty).not.toContain('<div class="row head">');
  });
});
