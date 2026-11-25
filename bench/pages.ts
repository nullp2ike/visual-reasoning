import { existsSync } from "node:fs";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { assertionResultsDir, ASSERTIONS_FILE } from "./assertion/src/ground-truth.js";
import { buildAssertionReportHtml } from "./assertion/src/html.js";
import { scoresPath } from "./assertion/src/report.js";
import { ScoresSchema, type Scores } from "./assertion/src/types.js";
import { assertPublishable, buildSite, type SiteSummary } from "./discovery/src/site.js";
import { activeDataset, selectDataset } from "./shared/dataset.js";
import { readJsonIfExists } from "./shared/util.js";

/** Where the assertion report lives on the published site, beside the discovery report. */
export const ASSERTION_DIR = "assertion";

const SCREENSHOTS_DIR = "screenshots";

export interface PagesSummary {
  discovery: SiteSummary;
  /** False when the dataset has no assertion scores yet; the site is then discovery only. */
  assertion: boolean;
}

/** The dataset's committed assertion scores, or undefined if that benchmark has not run on it. */
async function loadAssertionScores(): Promise<Scores | undefined> {
  const dataset = activeDataset();
  if (!existsSync(join(dataset.dir, ASSERTIONS_FILE))) return undefined;
  const raw = await readJsonIfExists(scoresPath(assertionResultsDir(dataset)));
  return raw === undefined ? undefined : ScoresSchema.parse(raw);
}

/**
 * Write the assertion report into a built discovery site. It reuses the
 * screenshots that site already holds, copying only ones it is missing.
 */
export async function writeAssertionPage(
  outDir: string,
  scores: Scores,
  datasetDir: string,
): Promise<void> {
  await mkdir(join(outDir, ASSERTION_DIR), { recursive: true });
  await mkdir(join(outDir, SCREENSHOTS_DIR), { recursive: true });
  for (const file of scores.bank.images) {
    const target = join(outDir, SCREENSHOTS_DIR, file);
    if (!existsSync(target)) await copyFile(join(datasetDir, file), target);
  }
  await writeFile(
    join(outDir, ASSERTION_DIR, "index.html"),
    buildAssertionReportHtml(scores, {
      imageBase: `../${SCREENSHOTS_DIR}`,
      links: [{ label: "Defect discovery benchmark", href: "../" }],
    }),
    "utf8",
  );
}

/**
 * Build the whole published site for the active dataset: the discovery report
 * at the root, and the assertion report under `assertion/` when it has scores.
 *
 * The order matters. `buildSite` clears the output directory, so the assertion
 * page is written after it. Both are built from committed scores alone; the
 * Pages checkout leaves run records out.
 */
export async function buildPages(outDir: string): Promise<PagesSummary> {
  const dataset = activeDataset();
  assertPublishable(dataset.id);
  const scores = await loadAssertionScores();
  const discovery = await buildSite(outDir, {
    benchLinks: scores
      ? [{ label: "Assertion accuracy benchmark", href: `${ASSERTION_DIR}/` }]
      : [],
  });
  if (scores) await writeAssertionPage(outDir, scores, dataset.dir);
  return { discovery, assertion: scores !== undefined };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      // Explicit default: BENCH_DATASET often names the private dataset, and
      // publishing must never follow it.
      dataset: { type: "string", default: "golden" },
      out: { type: "string", default: "_site" },
    },
  });
  assertPublishable(values.dataset);
  const dataset = selectDataset(values.dataset);
  console.log(`Dataset: ${dataset.id} (${dataset.dir})`);
  const summary = await buildPages(resolve(values.out));
  console.log(
    `Wrote ${summary.discovery.judges.length} discovery report(s), ` +
      `${summary.assertion ? "the assertion report" : "no assertion report (no scores yet)"} ` +
      `and ${summary.discovery.screenshots} screenshot(s) -> ${summary.discovery.outDir}`,
  );
}

// Compared by full path: this file imports modules that guard on their own file name.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
