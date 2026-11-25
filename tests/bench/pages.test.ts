import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ASSERTION_DIR, buildPages, writeAssertionPage } from "../../bench/pages.js";
import { selectDataset } from "../../bench/shared/dataset.js";
import { oracle, scoresFor } from "./assertion/fixtures.js";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "bench-pages-"));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("writeAssertionPage", () => {
  it("writes the report under assertion/, linking back and reusing the site's screenshots", async () => {
    const scores = scoresFor([{ model: "sharp", policy: oracle }]);
    const datasetDir = join(root, "data");
    const out = join(root, "site");
    await mkdir(datasetDir, { recursive: true });
    for (const file of scores.bank.images) await writeFile(join(datasetDir, file), `bytes ${file}`);
    // One screenshot is already there, as the discovery build would leave it.
    await mkdir(join(out, "screenshots"), { recursive: true });
    await writeFile(join(out, "screenshots", "clean.png"), "already published");

    await writeAssertionPage(out, scores, datasetDir);

    const html = await readFile(join(out, ASSERTION_DIR, "index.html"), "utf8");
    expect(html).toContain("<h1>Assertion accuracy benchmark</h1>");
    expect(html).toContain('<a href="../">Defect discovery benchmark</a>');
    expect(html).toContain('"imageBase":"../screenshots"');
    expect((await readdir(join(out, "screenshots"))).sort()).toEqual([
      "bug_a.png",
      "bug_b.png",
      "clean.png",
    ]);
    // Existing screenshots are left alone; only missing ones are copied.
    expect(await readFile(join(out, "screenshots", "clean.png"), "utf8")).toBe("already published");
    expect(await readFile(join(out, "screenshots", "bug_a.png"), "utf8")).toBe("bytes bug_a.png");
  });
});

describe("buildPages", () => {
  it("publishes both benchmarks for golden, cross-linked, from tracked scores alone", async () => {
    selectDataset("golden");
    const out = join(root, "site");
    const summary = await buildPages(out);

    expect(summary.assertion).toBe(true);
    expect(summary.discovery.screenshots).toBe(18);

    // The discovery report stays at the root and gains a link to the assertion report.
    const index = await readFile(join(out, "index.html"), "utf8");
    expect(index).toContain("<h1>Defect discovery benchmark</h1>");
    expect(index).toContain('<a href="assertion/">Assertion accuracy benchmark</a>');

    // The assertion page survives the discovery build, which clears the directory first.
    const assertion = await readFile(join(out, ASSERTION_DIR, "index.html"), "utf8");
    expect(assertion).toContain("<h1>Assertion accuracy benchmark</h1>");
    expect(assertion).toContain('<a href="../">Defect discovery benchmark</a>');
    expect(assertion).toContain('"imageBase":"../screenshots"');

    // Every screenshot the assertion report can open is on the site.
    const data = /<script id="data" type="application\/json">(.*?)<\/script>/s.exec(assertion);
    const grid = (JSON.parse(data![1]!) as { grid: { filename: string }[] }).grid;
    expect(grid.length).toBeGreaterThan(0);
    for (const row of grid) {
      expect(existsSync(join(out, "screenshots", row.filename))).toBe(true);
    }

    // Nothing but pages and screenshots: no scores, records or markdown.
    const files = await readdir(out);
    expect(files.some((f) => f.endsWith(".json") || f.endsWith(".md"))).toBe(false);
    expect(await readdir(join(out, ASSERTION_DIR))).toEqual(["index.html"]);
  });
});
